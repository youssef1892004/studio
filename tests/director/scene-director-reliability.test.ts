import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  SceneDirectorService,
  buildDeterministicDirectorAssetKey,
  computeDirectorNarrationFingerprint,
  computeDirectorVisualPromptFingerprint,
  setSceneDirectorProvidersForTests,
  type GeneratedDirectorPlan,
  type SceneDirectorCheckpointState,
} from '@/server/ai/director/SceneDirectorService';
import { DeepSeekProvider } from '@/server/providers/llm/DeepSeekProvider';
import { ElevenLabsAdapter } from '@/server/adapters/ElevenLabsAdapter';
import { DeepInfraImageProvider } from '@/server/providers/image/DeepInfraImageProvider';
import { DirectorProjectBuilder } from '@/lib/director/director-project-builder';
import {
  WASABI_ENDPOINT,
  parseS3Reference,
  setS3ServerOverridesForTests,
} from '@/lib/s3-server';
import { setCreditsServiceOverridesForTests } from '@/server/credits/credits.service';
import { getPlanCreditsConfig } from '@/server/credits/credits.config';
import {
  calculateOperationCredits,
  calculateVoiceGenerationCredits,
} from '@/server/credits/credits.pricing';
import {
  computeVerifiedCreationJobCredits,
  extractJobBillingRecord,
  reconcileCreationJobBillingOnce,
} from '@/server/credits/background-job-billing';
import {
  MAX_AUTO_CRASH_RECOVERIES,
  getCreationJobById,
  setCreationJobsSqlRunnerForTests,
} from '@/server/creation-chat/creation-jobs-db';
import { setProjectPersistenceSqlRunnerForTests } from '@/server/project/project-blocks-persistence';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import { POST as postCreationChatJob } from '@/app/api/creation-chat/jobs/route';
import { POST as postDirectorGeneratePlan } from '@/app/api/ai/director/generate-plan/route';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const BUCKET = 'muejam-test-bucket';

// Minimal valid 1x1 PNG buffer so inspectImageBuffer reads 1x1 image/png cleanly
const VALID_PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const FAKE_MP3_BUFFER = Buffer.alloc(2048, 0x41);

// ============================================================================
// In-Memory Wasabi S3 Emulator
// ============================================================================
class MockWasabiS3 {
  public objects = new Map<
    string,
    { buffer: Buffer; contentType: string; metadata?: Record<string, string>; etag: string }
  >();
  public headCalls: string[] = [];
  public putCalls: string[] = [];

  public reset() {
    this.objects.clear();
    this.headCalls = [];
    this.putCalls = [];
  }

  public install() {
    setS3ServerOverridesForTests({
      isConfigured: () => true,
      getBucketName: () => BUCKET,
      headS3Object: async (key: string, _bucket?: string, signal?: AbortSignal) => {
        if (signal?.aborted) {
          const e = new Error('JOB_CANCELLED');
          e.name = 'AbortError';
          throw e;
        }
        const cleanKey = key.replace(/^\/+/, '');
        this.headCalls.push(cleanKey);
        const obj = this.objects.get(cleanKey);
        if (!obj) return { exists: false };
        return {
          exists: true,
          contentLength: obj.buffer.length,
          contentType: obj.contentType,
          etag: obj.etag,
          rawEtag: `"${obj.etag}"`,
          metadata: obj.metadata,
        };
      },
      uploadDeterministicToS3: async (params) => {
        if (params.signal?.aborted) {
          const e = new Error('JOB_CANCELLED');
          e.name = 'AbortError';
          throw e;
        }
        const cleanKey = params.key.replace(/^\/+/, '');
        this.headCalls.push(cleanKey);
        const existing = this.objects.get(cleanKey);
        if (existing && existing.buffer.length > 0) {
          return {
            url: `${WASABI_ENDPOINT}/${BUCKET}/${cleanKey}`,
            key: cleanKey,
            reused: true,
          };
        }
        this.putCalls.push(cleanKey);
        const etag = crypto.createHash('md5').update(params.buffer).digest('hex');
        this.objects.set(cleanKey, {
          buffer: Buffer.from(params.buffer),
          contentType: params.contentType,
          metadata: params.metadata,
          etag,
        });
        return {
          url: `${WASABI_ENDPOINT}/${BUCKET}/${cleanKey}`,
          key: cleanKey,
          reused: false,
        };
      },
      uploadToS3: async (buffer, contentType, projectId, ext = 'mp3', signal) => {
        if (signal?.aborted) {
          const e = new Error('JOB_CANCELLED');
          e.name = 'AbortError';
          throw e;
        }
        const cleanKey = `studio-uploads/${projectId}/${crypto.randomUUID()}.${ext}`;
        this.putCalls.push(cleanKey);
        const etag = crypto.createHash('md5').update(buffer).digest('hex');
        this.objects.set(cleanKey, { buffer: Buffer.from(buffer), contentType, etag });
        return `${WASABI_ENDPOINT}/${BUCKET}/${cleanKey}`;
      },
      downloadFromS3: async (key: string, _bucket?: string, signal?: AbortSignal) => {
        if (signal?.aborted) {
          const e = new Error('JOB_CANCELLED');
          e.name = 'AbortError';
          throw e;
        }
        const cleanKey = key.replace(/^\/+/, '');
        const obj = this.objects.get(cleanKey);
        if (!obj) throw new Error(`Missing S3 object: ${cleanKey}`);
        return { buffer: Buffer.from(obj.buffer), contentType: obj.contentType };
      },
    });
  }
}

// ============================================================================
// In-Memory Credits & Creation Jobs DB Emulator (matches PostgreSQL semantics)
// ============================================================================
const JOB_COLUMNS = [
  'id',
  'project_id',
  'user_id',
  'job_type',
  'status',
  'execution_mode',
  'idempotency_key',
  'current_step_key',
  'progress_percent',
  'steps_json',
  'input_payload',
  'checkpoint_json',
  'result_summary',
  'error_code',
  'error_message',
  'worker_id',
  'worker_lease',
  'retry_count',
  'created_at',
  'started_at',
  'updated_at',
  'completed_at',
];

class MockJobsAndBillingDb {
  public wallets = new Map<
    string,
    { monthlyCredits: number; usedCredits: number; reservedCredits: number }
  >();
  public reservations = new Map<
    string,
    {
      id: string;
      userId: string;
      operation: string;
      reservedCredits: number;
      status: 'reserved' | 'settled' | 'released';
      referenceId: string | null;
      createdAt: string;
      expiresAt: string;
      settledAt: string | null;
    }
  >();
  public ledger: Array<{
    type: 'reserve' | 'consume' | 'release';
    credits: number;
    reservationId: string;
    metadata?: any;
  }> = [];
  public jobs = new Map<string, any>();
  public projects = new Map<string, Record<string, any>>();
  private mutex: Promise<void> = Promise.resolve();

  public reset(monthlyCredits = 200) {
    this.wallets.clear();
    this.reservations.clear();
    this.ledger = [];
    this.jobs.clear();
    this.projects.clear();
    this.wallets.set(USER_ID, { monthlyCredits, usedCredits: 0, reservedCredits: 0 });
    this.projects.set(PROJECT_ID, { aiMetadata: {} });
  }

  private withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.mutex.then(() => fn());
    this.mutex = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private decodeAllB64Literals(sql: string): string[] {
    const out: string[] = [];
    const re = /convert_from\(decode\('([^']*)',\s*'base64'\),\s*'UTF8'\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql)) !== null) {
      out.push(Buffer.from(m[1], 'base64').toString('utf8'));
    }
    return out;
  }

  private extractUuids(sql: string): string[] {
    const out: string[] = [];
    const re = /'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'::uuid/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql)) !== null) {
      out.push(m[1]);
    }
    return out;
  }

  private rowToTuple(r: any): any[] {
    return JOB_COLUMNS.map((c) => {
      const v = r[c];
      if (v === null || v === undefined) return null;
      if (typeof v === 'object') return JSON.stringify(v);
      return v;
    });
  }

  public executeCreditsSql = (sql: string) =>
    this.withLock(async () => {
      if (sql.includes('reserve_credits(')) {
        const uuids = this.extractUuids(sql);
        const userId = uuids[0];
        const refId = uuids[1] || null;
        const decoded = this.decodeAllB64Literals(sql);
        const operation = decoded[1] || 'video_production';
        const nums = sql.match(/,\s*(\d+)\s*,/g)?.map((s) => Number(s.replace(/[, ]/g, ''))) || [];
        const monthly = nums[0] || 200;
        const requested = nums[1] || 10;
        const w = this.wallets.get(userId) || {
          monthlyCredits: monthly,
          usedCredits: 0,
          reservedCredits: 0,
        };
        this.wallets.set(userId, w);
        if (w.usedCredits + w.reservedCredits + requested > w.monthlyCredits) {
          return {
            columns: ['result'],
            rows: [
              [
                JSON.stringify({
                  allowed: false,
                  reason: 'CREDITS_LIMIT_REACHED',
                  used_credits: w.usedCredits,
                  reserved_credits: w.reservedCredits,
                  monthly_credits: w.monthlyCredits,
                }),
              ],
            ],
          };
        }
        const id = crypto.randomUUID();
        const now = new Date();
        this.reservations.set(id, {
          id,
          userId,
          operation,
          reservedCredits: requested,
          status: 'reserved',
          referenceId: refId,
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
          settledAt: null,
        });
        w.reservedCredits += requested;
        this.ledger.push({ type: 'reserve', credits: requested, reservationId: id });
        return {
          columns: ['result'],
          rows: [
            [
              JSON.stringify({
                allowed: true,
                reservation_id: id,
                used_credits: w.usedCredits,
                reserved_credits: w.reservedCredits,
                monthly_credits: w.monthlyCredits,
              }),
            ],
          ],
        };
      }

      if (sql.includes('settle_credits(')) {
        const resId = this.extractUuids(sql)[0];
        const r = this.reservations.get(resId);
        if (!r) return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'NOT_FOUND' })]] };
        if (r.status === 'settled') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: true, idempotent: true })]] };
        }
        if (r.status === 'released') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'RESERVATION_RELEASED' })]] };
        }
        const actualMatch = sql.match(/::uuid,\s*(\d+)/);
        const actual = Math.min(r.reservedCredits, Math.max(0, Number(actualMatch?.[1] ?? 0)));
        const decoded = this.decodeAllB64Literals(sql);
        const meta = decoded[0] ? JSON.parse(decoded[0]) : null;
        const w = this.wallets.get(r.userId)!;
        w.reservedCredits = Math.max(0, w.reservedCredits - r.reservedCredits);
        w.usedCredits += actual;
        r.status = 'settled';
        r.settledAt = new Date().toISOString();
        this.ledger.push({ type: 'consume', credits: actual, reservationId: resId, metadata: meta });
        if (r.reservedCredits - actual > 0) {
          this.ledger.push({
            type: 'release',
            credits: r.reservedCredits - actual,
            reservationId: resId,
          });
        }
        return { columns: ['result'], rows: [[JSON.stringify({ success: true })]] };
      }

      if (sql.includes('release_credits(')) {
        const resId = this.extractUuids(sql)[0];
        const r = this.reservations.get(resId);
        if (!r) return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'NOT_FOUND' })]] };
        if (r.status === 'released') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: true, idempotent: true })]] };
        }
        if (r.status === 'settled') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'RESERVATION_SETTLED' })]] };
        }
        const w = this.wallets.get(r.userId)!;
        w.reservedCredits = Math.max(0, w.reservedCredits - r.reservedCredits);
        r.status = 'released';
        r.settledAt = new Date().toISOString();
        this.ledger.push({ type: 'release', credits: r.reservedCredits, reservationId: resId });
        return { columns: ['result'], rows: [[JSON.stringify({ success: true })]] };
      }

      if (sql.includes('credit_reservations')) {
        const resId = this.extractUuids(sql)[0];
        const r = this.reservations.get(resId);
        if (!r) return { columns: [], rows: [] };
        if (sql.trim().startsWith('UPDATE')) {
          r.expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
          return { columns: ['id'], rows: [[r.id]] };
        }
        return {
          columns: [
            'id',
            'user_id',
            'operation',
            'reserved_credits',
            'status',
            'reference_id',
            'created_at',
            'expires_at',
            'settled_at',
          ],
          rows: [
            [
              r.id,
              r.userId,
              r.operation,
              r.reservedCredits,
              r.status,
              r.referenceId,
              r.createdAt,
              r.expiresAt,
              r.settledAt,
            ],
          ],
        };
      }

      return { columns: [], rows: [] };
    });

  public executeJobsSql = (sql: string) =>
    this.withLock(async () => {
      if (sql.includes('INSERT INTO "Voice_Studio"."creation_production_jobs"')) {
        const uuids = this.extractUuids(sql);
        const id = uuids[2] || crypto.randomUUID();
        const projectId = uuids[0];
        const userId = uuids[4] || uuids[1];
        const decoded = this.decodeAllB64Literals(sql);
        const hasIdem = sql.includes('(TRUE AND idempotency_key');
        const idemKey = hasIdem ? decoded[0] : null;
        const jobTypeActual = hasIdem ? decoded[1] : decoded[0];
        const inputPayload = JSON.parse(decoded[decoded.length - 1]);
        const steps = JSON.parse(decoded[decoded.length - 2]);
        const hasStepKey = !sql.includes('NULL,\n        0,');
        const currentStepKey = hasStepKey ? decoded[decoded.length - 3] : null;
        const now = new Date().toISOString();
        const row = {
          id,
          project_id: projectId,
          user_id: userId,
          job_type: jobTypeActual,
          status: 'queued',
          execution_mode: 'server_worker',
          idempotency_key: idemKey,
          current_step_key: currentStepKey,
          progress_percent: 0,
          steps_json: steps,
          input_payload: inputPayload,
          checkpoint_json: null,
          result_summary: null,
          error_code: null,
          error_message: null,
          worker_id: null,
          worker_lease: null,
          retry_count: 0,
          created_at: now,
          started_at: null,
          updated_at: now,
          completed_at: null,
        };
        this.jobs.set(id, row);
        return {
          columns: [...JOB_COLUMNS, 'was_deduplicated'],
          rows: [[...this.rowToTuple(row), 'f']],
        };
      }

      if (
        sql.includes('FROM "Voice_Studio"."creation_production_jobs"') &&
        sql.includes("status IN ('queued', 'running', 'cancel_requested')") &&
        sql.trim().startsWith('SELECT')
      ) {
        return { columns: JOB_COLUMNS, rows: [] };
      }

      if (
        sql.includes('FROM "Voice_Studio"."creation_production_jobs"') &&
        sql.includes("(input_payload->'billing'->>'reservationId') IS NOT NULL") &&
        sql.trim().startsWith('SELECT')
      ) {
        const matches = Array.from(this.jobs.values()).filter((j) => {
          if (!['completed', 'failed', 'cancelled'].includes(j.status)) return false;
          return j.input_payload?.billing?.billingStatus === 'reserved';
        });
        return { columns: JOB_COLUMNS, rows: matches.map((m) => this.rowToTuple(m)) };
      }

      if (sql.includes('SELECT status') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
        const id = this.extractUuids(sql)[0];
        const j = this.jobs.get(id);
        return j ? { columns: ['status'], rows: [[j.status]] } : { columns: ['status'], rows: [] };
      }

      if (sql.trim().startsWith('SELECT') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
        const id = this.extractUuids(sql)[0];
        if (sql.includes('WHERE id =')) {
          const j = this.jobs.get(id);
          return j ? { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] } : { columns: JOB_COLUMNS, rows: [] };
        }
        const list = Array.from(this.jobs.values()).filter((j) => j.project_id === id);
        return { columns: JOB_COLUMNS, rows: list.map((j) => this.rowToTuple(j)) };
      }

      if (sql.includes('WITH abandoned AS')) {
        return { columns: JOB_COLUMNS, rows: [] };
      }

      if (sql.includes('WITH candidate AS')) {
        const workerId = this.decodeAllB64Literals(sql)[0];
        const candidate = Array.from(this.jobs.values()).find((j) => j.status === 'queued');
        if (!candidate) return { columns: JOB_COLUMNS, rows: [] };
        candidate.status = 'running';
        candidate.worker_id = workerId;
        candidate.worker_lease = new Date(Date.now() + 90_000).toISOString();
        candidate.started_at = candidate.started_at || new Date().toISOString();
        candidate.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(candidate)] };
      }

      if (
        sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"') &&
        sql.includes("SET status = 'running'") &&
        sql.includes('WHERE id =')
      ) {
        const jobId = this.extractUuids(sql)[0];
        const workerId = this.decodeAllB64Literals(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j || j.status !== 'queued') return { columns: JOB_COLUMNS, rows: [] };
        j.status = 'running';
        j.worker_id = workerId;
        j.worker_lease = new Date(Date.now() + 90_000).toISOString();
        j.started_at = j.started_at || new Date().toISOString();
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      if (sql.includes('SET worker_lease = NOW()') && sql.includes('RETURNING id;')) {
        const jobId = this.extractUuids(sql)[0];
        const workerId = this.decodeAllB64Literals(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j || j.worker_id !== workerId || !['running', 'cancel_requested'].includes(j.status)) {
          return { columns: ['id'], rows: [] };
        }
        j.worker_lease = new Date(Date.now() + 90_000).toISOString();
        return { columns: ['id'], rows: [[j.id]] };
      }

      if (sql.includes("jsonb_build_object('finalizingUntil'")) {
        const jobId = this.extractUuids(sql)[0];
        const patchObj = JSON.parse(this.decodeAllB64Literals(sql)[0]);
        const j = this.jobs.get(jobId);
        if (!j || !['completed', 'failed', 'cancelled'].includes(j.status)) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
        const b = j.input_payload?.billing;
        if (!b || b.billingStatus !== 'reserved') return { columns: JOB_COLUMNS, rows: [] };
        j.input_payload = {
          ...j.input_payload,
          billing: { ...b, ...patchObj, finalizingUntil: new Date(Date.now() + 60_000).toISOString() },
        };
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      if (sql.includes('SET input_payload = jsonb_set(')) {
        const jobId = this.extractUuids(sql)[0];
        const decoded = this.decodeAllB64Literals(sql);
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        j.input_payload = { ...(j.input_payload || {}), billing: JSON.parse(decoded[0]) };
        if (sql.includes('checkpoint_json =')) {
          j.checkpoint_json = decoded[1] ? JSON.parse(decoded[1]) : null;
        }
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      if (sql.includes("WHEN status = 'queued' THEN 'cancelled'")) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        if (j.status === 'queued') {
          j.status = 'cancelled';
          j.completed_at = new Date().toISOString();
        } else if (j.status === 'running') {
          j.status = 'cancel_requested';
        }
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      if (sql.includes('retry_count = retry_count + 1')) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j || !['failed', 'cancelled'].includes(j.status)) return { columns: JOB_COLUMNS, rows: [] };
        const decoded = this.decodeAllB64Literals(sql);
        if (sql.includes('input_payload =')) {
          j.input_payload = JSON.parse(decoded[0]);
          j.steps_json = JSON.parse(decoded[1]);
        } else {
          j.steps_json = JSON.parse(decoded[0]);
        }
        j.status = 'queued';
        j.worker_id = null;
        j.worker_lease = null;
        j.error_code = null;
        j.error_message = null;
        j.completed_at = null;
        j.retry_count += 1;
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // updateCreationJobProgress
      if (sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"')) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        const decoded = this.decodeAllB64Literals(sql);
        let dIdx = 0;
        const hasWorkerFence = sql.includes('AND worker_id =');
        const expectedWorker = hasWorkerFence ? decoded[decoded.length - 1] : null;
        const requiresRunningOnly = sql.includes("AND status = 'running'");
        if (hasWorkerFence) {
          if (j.worker_id !== expectedWorker) return { columns: JOB_COLUMNS, rows: [] };
          if (requiresRunningOnly && j.status !== 'running') return { columns: JOB_COLUMNS, rows: [] };
          if (!requiresRunningOnly && !['running', 'cancel_requested'].includes(j.status)) {
            return { columns: JOB_COLUMNS, rows: [] };
          }
        }
        if (sql.includes('status = convert_from')) {
          j.status = decoded[dIdx++];
          if (['completed', 'failed', 'cancelled'].includes(j.status)) j.worker_lease = null;
        }
        if (sql.includes('current_step_key = convert_from')) j.current_step_key = decoded[dIdx++];
        const pctMatch = sql.match(/progress_percent\s*=\s*([0-9.]+)/);
        if (pctMatch) j.progress_percent = Number(pctMatch[1]);
        if (sql.includes('steps_json = convert_from')) j.steps_json = JSON.parse(decoded[dIdx++]);
        if (sql.includes('checkpoint_json = NULL')) j.checkpoint_json = null;
        else if (sql.includes('checkpoint_json = convert_from')) j.checkpoint_json = JSON.parse(decoded[dIdx++]);
        if (sql.includes('result_summary = convert_from')) j.result_summary = JSON.parse(decoded[dIdx++]);
        if (sql.includes('error_code = convert_from')) j.error_code = decoded[dIdx++];
        if (sql.includes('error_message = convert_from')) j.error_message = decoded[dIdx++];
        if (sql.includes('completed_at = convert_from')) j.completed_at = decoded[dIdx++];
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      return { columns: [], rows: [] };
    });

  public executeProjectPersistenceSql = async (sql: string) => {
    const pid = this.extractUuids(sql)[0] || PROJECT_ID;
    const current = this.projects.get(pid) || { aiMetadata: {} };
    if (sql.trim().startsWith('SELECT')) {
      return { columns: ['blocks_json'], rows: [[JSON.stringify(current)]] };
    }
    const decoded = this.decodeAllB64Literals(sql);
    if (decoded.length >= 2) {
      const timelineTop = JSON.parse(decoded[0]);
      const aiPatch = JSON.parse(decoded[1]);
      const merged = {
        ...current,
        ...timelineTop,
        aiMetadata: { ...(current.aiMetadata || {}), ...aiPatch },
      };
      this.projects.set(pid, merged);
      return { columns: ['blocks_json'], rows: [[JSON.stringify(merged)]] };
    }
    if (decoded.length === 1) {
      const patch = JSON.parse(decoded[0]);
      const merged = {
        ...current,
        aiMetadata: { ...(current.aiMetadata || {}), ...(patch.aiMetadata || patch) },
      };
      this.projects.set(pid, merged);
      return { columns: ['blocks_json'], rows: [[JSON.stringify(merged)]] };
    }
    return { columns: ['blocks_json'], rows: [[JSON.stringify(current)]] };
  };

  public install() {
    void MAX_AUTO_CRASH_RECOVERIES;
    setCreationJobsSqlRunnerForTests(this.executeJobsSql as any);
    setProjectPersistenceSqlRunnerForTests(this.executeProjectPersistenceSql as any);
    setCreditsServiceOverridesForTests({
      sqlRunner: this.executeCreditsSql as any,
      getPlanConfig: async () => getPlanCreditsConfig('starter'),
      getWalletStatus: async (userId: string) => {
        const w = this.wallets.get(userId) || {
          monthlyCredits: 200,
          usedCredits: 0,
          reservedCredits: 0,
        };
        const eff = w.usedCredits + w.reservedCredits;
        const rem = Math.max(0, w.monthlyCredits - eff);
        return {
          allowed: rem > 0 && eff < w.monthlyCredits,
          warning: eff / Math.max(1, w.monthlyCredits) >= 0.8,
          plan: { name: 'starter', displayName: 'Starter', monthlyCredits: w.monthlyCredits },
          wallet: {
            monthlyCredits: w.monthlyCredits,
            usedCredits: w.usedCredits,
            reservedCredits: w.reservedCredits,
            remainingCredits: rem,
            percentageUsed: Math.min(100, Math.round((eff / Math.max(1, w.monthlyCredits)) * 100)),
          },
          period: {
            start: '2026-12-01T00:00:00.000Z',
            end: '2026-12-31T23:59:59.999Z',
            resetAt: '2027-01-01T00:00:00.000Z',
          },
        };
      },
    });
  }
}

// ============================================================================
// Sample Draft Plan Builder
// ============================================================================
function buildDraftPlan(sceneCount = 2): GeneratedDirectorPlan {
  const scenes = Array.from({ length: sceneCount }, (_, idx) => {
    const sceneId = `scene_${idx + 1}_stable0${idx + 1}`;
    const script =
      idx === 0
        ? 'مرحباً بكم في المشهد الأول من منصة غيمة كلاود السحابية المتطورة.'
        : idx === 1
          ? 'انطلق بمشروعك بسرعة فائقة وأمان متكامل مع خوادم غيمة الحديثة.'
          : 'ابدأ رحلتك السحابية اليوم عبر موقع غيمة الرسمي بكل ثقة.';
    return {
      sceneId,
      name: `المشهد ${idx + 1}`,
      order: idx,
      duration: 6,
      narrativeStage: (idx === 0 ? 'hook' : idx === sceneCount - 1 ? 'cta' : 'core_explanation') as any,
      scriptSegment: script,
      voiceoverText: script,
      headlineText: `عنوان المشهد ${idx + 1}`,
      visualPrompt: `Sleek cloud datacenter architecture view ${idx + 1}`,
      visualAssetType: 'image' as const,
      searchKeywords: [`cloud server ${idx + 1}`],
      audioIntent: {
        narration: {
          text: script,
          voiceId: 'voice_eg_test',
          targetDuration: 6,
          status: 'pending' as const,
        },
        soundEffects: [
          {
            id: `sfx_${sceneId}_1`,
            description: 'Subtle whoosh',
            searchKeywords: ['whoosh'],
            startOffsetSec: 0,
            durationSec: 1.2,
            volume: 0.22,
            status: 'pending' as const,
          },
        ],
        music: {
          mood: 'cinematic',
          genre: 'ambient',
          tempo: 'medium',
          prompt: 'Ambient bed',
          coverage: 'full_project' as const,
          volume: 0.16,
          ducking: true,
          status: 'pending' as const,
        },
      },
      assetSlot: {
        slotId: `slot_${sceneId}_visual`,
        label: `المشهد ${idx + 1}`,
        description: `Visual ${idx + 1}`,
        mediaType: 'image' as const,
        fit: 'cover' as const,
        sourceType: 'unresolved' as const,
        status: 'pending' as const,
      },
    };
  });

  return {
    planId: 'classic_plan_test_001',
    title: 'إعلان غيمة كلاود',
    targetDuration: sceneCount * 6,
    totalDuration: sceneCount * 6,
    aspectRatio: '16:9',
    stylePreset: 'cinematic',
    language: 'ar',
    styleTokens: {
      palette: { primary: '#0062A8', accent: '#0084D6', background: '#0B0F19' },
      typography: { headlineFont: 'Cairo', bodyFont: 'Almarai', fontWeight: 800 },
      motion: { defaultEasing: 'easeOut', defaultTransitionDuration: 0.5 },
    },
    aiMetadata: {
      generationPrompt: 'إعلان لمنصة غيمة كلاود السحابية',
      creativeDirection: 'cinematic',
      generatedAt: '2026-12-02T18:00:00.000Z',
    },
    scenes,
  };
}

async function waitForTerminalJob(jobId: string, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const j = await getCreationJobById(jobId);
    if (j && ['completed', 'failed', 'cancelled'].includes(j.status)) {
      const b = extractJobBillingRecord(j);
      if (!b || b.billingStatus === 'settled' || b.billingStatus === 'released') {
        return j;
      }
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for job ${jobId} to reach terminal + reconciled state`);
}

// ============================================================================
// Execute All 10 Mandatory P1-B Scenarios
// ============================================================================
(async () => {
  const s3 = new MockWasabiS3();
  const db = new MockJobsAndBillingDb();
  s3.install();
  db.install();

  const spy = {
    llmCalls: 0,
    ttsCalls: [] as Array<{ text: string; voiceId: string }>,
    fluxCalls: [] as Array<{ prompt: string }>,
    stockCalls: 0,
    sfxCalls: 0,
    onTts: null as ((opts: any) => Promise<Buffer>) | null,
    onFlux: null as ((opts: any) => Promise<any>) | null,
    onLlm: null as ((messages: any[], jsonMode?: boolean, options?: any) => Promise<string>) | null,
  };

  function resetSpies() {
    spy.llmCalls = 0;
    spy.ttsCalls = [];
    spy.fluxCalls = [];
    spy.stockCalls = 0;
    spy.sfxCalls = 0;
    spy.onTts = null;
    spy.onFlux = null;
    spy.onLlm = null;
  }

  function installDirectorMockProviders() {
    setSceneDirectorProvidersForTests({
      createLlmProvider: () => ({
        generateCompletion: async (messages, jsonMode, options) => {
          if (options?.signal?.aborted) {
            const err = new Error('JOB_CANCELLED');
            err.name = 'AbortError';
            throw err;
          }
          spy.llmCalls += 1;
          if (spy.onLlm) return spy.onLlm(messages, jsonMode, options);
          return JSON.stringify({
            title: 'إعلان غيمة كلاود',
            creativeDirection: 'cinematic',
            scenes: [
              {
                name: 'المشهد 1',
                narrativeStage: 'hook',
                duration: 15,
                scriptSegment: 'مرحباً بكم في المشهد الأول من منصة غيمة كلاود السحابية المتطورة.',
                headlineText: 'انطلق مع غيمة كلاود',
                visualPrompt: 'Modern cloud server room aesthetic',
                visualAssetType: 'image',
                searchKeywords: ['cloud datacenter'],
              },
              {
                name: 'المشهد 2',
                narrativeStage: 'cta',
                duration: 15,
                scriptSegment: 'ابدأ مشروعك الآن عبر موقع غيمة كلاود الرسمي بكل سهولة.',
                headlineText: 'ابدأ مع غيمة | ghaymah.systems',
                visualPrompt: 'Clean dark obsidian closing brand backdrop',
                visualAssetType: 'image',
                searchKeywords: ['brand backdrop'],
              },
            ],
          });
        },
      }),
      createVoiceProvider: () => ({
        generateSpeech: async (opts) => {
          if (opts.signal?.aborted) {
            const err = new Error('JOB_CANCELLED');
            err.name = 'AbortError';
            throw err;
          }
          spy.ttsCalls.push({ text: opts.text, voiceId: opts.voiceId });
          if (spy.onTts) return spy.onTts(opts);
          return Buffer.from(FAKE_MP3_BUFFER);
        },
      }),
      createImageProvider: () => ({
        generateImage: async (opts) => {
          if (opts.signal?.aborted) {
            const err = new Error('JOB_CANCELLED');
            err.name = 'AbortError';
            throw err;
          }
          spy.fluxCalls.push({ prompt: opts.prompt });
          if (spy.onFlux) return spy.onFlux(opts);
          return {
            provider: 'deepinfra' as const,
            model: 'black-forest-labs/FLUX-2-klein-4b',
            imageBuffer: Buffer.from(VALID_PNG_1X1),
            mimeType: 'image/png',
            width: 1344,
            height: 768,
            aspectRatio: '16:9',
            costUsd: 0.014,
            sourceType: 'b64_json' as const,
          };
        },
      }),
      createStockProvider: () => null, // exercise deterministic FLUX + S3 path directly
      createSfxProvider: () => ({
        search: async (q) => {
          if (q.signal?.aborted) {
            const err = new Error('JOB_CANCELLED');
            err.name = 'AbortError';
            throw err;
          }
          spy.sfxCalls += 1;
          return [
            {
              id: 'sfx_whoosh_1',
              provider: 'sfxmint' as const,
              providerAssetId: 'whoosh-1',
              title: 'Whoosh 1',
              tags: ['whoosh'],
              duration: 1.1,
              format: 'mp3' as const,
              previewUrl: 'https://sfxmint.com/dl/whoosh-1.mp3',
              downloadUrl: 'https://sfxmint.com/dl/whoosh-1.mp3',
              license: 'CC0-1.0' as const,
              matchReasons: [],
            },
          ];
        },
      }),
    });
  }

  const results: Array<{ id: number; name: string; ok: boolean; err?: string }> = [];
  async function runScenario(id: number, name: string, fn: () => Promise<void>) {
    s3.reset();
    db.reset(200);
    resetSpies();
    installDirectorMockProviders();
    try {
      await fn();
      results.push({ id, name, ok: true });
      console.log(`  [PASS] Scenario ${id}: ${name}`);
    } catch (err: any) {
      results.push({ id, name, ok: false, err: err?.stack || String(err) });
      console.error(`  [FAIL] Scenario ${id}: ${name}\n${err?.stack || err}`);
    }
  }

  console.log('================================================================');
  console.log('  P1-B SceneDirector Reliability & Cost-Safe Recovery Suite');
  console.log('================================================================');

  // --------------------------------------------------------------------------
  // Scenario 1: Cancellation before a provider call triggers zero calls
  // --------------------------------------------------------------------------
  await runScenario(1, 'Cancellation before a provider call triggers zero calls', async () => {
    const preAborted = new AbortController();
    preAborted.abort();

    // Test real provider adapter pre-flight signal guards directly (zero HTTP / SDK calls)
    const realLlm = new DeepSeekProvider();
    await assert.rejects(
      () => realLlm.generateCompletion([{ role: 'user', content: 'hi' }], true, { signal: preAborted.signal }),
      /JOB_CANCELLED/
    );

    const realTts = new ElevenLabsAdapter();
    await assert.rejects(
      () => realTts.generateSpeech({ text: 'مرحباً', voiceId: 'v1', signal: preAborted.signal }),
      /JOB_CANCELLED/
    );

    const realFlux = new DeepInfraImageProvider();
    await assert.rejects(
      () => realFlux.generateImage({ prompt: 'cloud server', signal: preAborted.signal }),
      /JOB_CANCELLED/
    );

    // Test all SceneDirectorService entrypoints with pre-aborted signal
    await assert.rejects(
      () => SceneDirectorService.generateStoryboardDraft({ prompt: 'إعلان غيمة' }, { signal: preAborted.signal }),
      /JOB_CANCELLED/
    );
    await assert.rejects(
      () => SceneDirectorService.generateScenePlan({ prompt: 'إعلان غيمة', generateNarrationAudio: true }, { signal: preAborted.signal }),
      /JOB_CANCELLED/
    );
    await assert.rejects(
      () =>
        SceneDirectorService.produceMediaForPlan({
          draftPlan: buildDraftPlan(2),
          request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
          signal: preAborted.signal,
        }),
      /JOB_CANCELLED/
    );

    assert.equal(spy.llmCalls, 0);
    assert.equal(spy.ttsCalls.length, 0);
    assert.equal(spy.fluxCalls.length, 0);
    assert.equal(spy.sfxCalls, 0);
    assert.equal(s3.putCalls.length, 0);
  });

  // --------------------------------------------------------------------------
  // Scenario 2: Cancellation during generation prevents the next scene from starting
  // --------------------------------------------------------------------------
  await runScenario(2, 'Cancellation during generation prevents the next scene from starting', async () => {
    const ctrl = new AbortController();
    const draft3 = buildDraftPlan(3);

    // Abort right during Scene 1's FLUX image generation
    spy.onFlux = async () => {
      ctrl.abort();
      const err = new Error('JOB_CANCELLED');
      err.name = 'AbortError';
      throw err;
    };

    await assert.rejects(
      () =>
        SceneDirectorService.produceMediaForPlan({
          draftPlan: draft3,
          request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
          jobId: 'job_cancel_mid_s1',
          signal: ctrl.signal,
        }),
      /JOB_CANCELLED/
    );

    assert.equal(spy.ttsCalls.length, 1, 'Only Scene 1 TTS started');
    assert.equal(spy.fluxCalls.length, 1, 'Only Scene 1 FLUX started before abort');
    assert.equal(spy.sfxCalls, 0, 'Scene 1 SFX and Scenes 2-3 never started');
  });

  // --------------------------------------------------------------------------
  // Scenario 3: Cancellation does not overwrite completed scenes (incl. late race)
  // --------------------------------------------------------------------------
  await runScenario(3, 'Cancellation does not overwrite completed scenes', async () => {
    const draft2 = buildDraftPlan(2);
    const s1Id = draft2.scenes[0].sceneId;
    const s2Id = draft2.scenes[1].sceneId;

    let resolveLateScene2Tts: ((buf: Buffer) => void) | null = null;
    spy.onTts = async (opts) => {
      if (spy.ttsCalls.length === 1) {
        return Buffer.from(FAKE_MP3_BUFFER); // Scene 1 finishes cleanly
      }
      // Scene 2 hangs until cancelled, then resolves late to test race protection!
      return new Promise<Buffer>((resolve) => {
        resolveLateScene2Tts = resolve;
        opts.signal?.addEventListener(
          'abort',
          () => {
            setTimeout(() => resolve(Buffer.from(FAKE_MP3_BUFFER)), 15);
          },
          { once: true }
        );
      });
    };

    const enqueueRes = await postCreationChatJob(
      new NextRequest('http://localhost/api/creation-chat/jobs', {
        method: 'POST',
        body: JSON.stringify({
          projectId: PROJECT_ID,
          jobType: 'video_production',
          engine: 'classic_director',
          classicPlan: draft2,
        }),
        headers: { 'content-type': 'application/json' },
      })
    );
    assert.equal(enqueueRes.status, 202);
    const { job } = await enqueueRes.json();

    // Wait until Scene 2 TTS is in-flight (meaning Scene 1 is 100% completed & checkpointed)
    const waitStart = Date.now();
    while (!resolveLateScene2Tts) {
      if (Date.now() - waitStart > 3000) {
        const snap = await getCreationJobById(job.id);
        throw new Error(`Timed out waiting for Scene 2 TTS in-flight; job status=${snap?.status} err=${snap?.errorCode}:${snap?.errorMessage}`);
      }
      await new Promise((r) => setTimeout(r, 10));
    }

    await CreationJobRunner.cancelJob(job.id);
    const cancelledJob = await waitForTerminalJob(job.id);
    // Allow any detached timers to settle and verify terminal state stayed cancelled
    await new Promise((r) => setTimeout(r, 40));
    const rechecked = await getCreationJobById(job.id);

    assert.equal(cancelledJob.status, 'cancelled');
    assert.equal(rechecked?.status, 'cancelled', 'Late async completion never overwrote cancelled state');

    const cp: SceneDirectorCheckpointState = rechecked?.checkpoint?.classicDirectorCheckpoint;
    assert.ok(cp, 'SceneDirector checkpoint persisted');
    assert.equal(cp.scenes[s1Id]?.status, 'completed', 'Scene 1 checkpoint preserved as completed');
    assert.equal(cp.scenes[s1Id]?.tts.status, 'completed');
    assert.equal(cp.scenes[s1Id]?.tts.verifiedInS3, true);
    assert.equal(cp.scenes[s1Id]?.image.status, 'completed');
    assert.equal(cp.scenes[s1Id]?.image.verifiedInS3, true);
    assert.equal(cp.scenes[s2Id], undefined, 'Aborted Scene 2 late completion did not corrupt checkpoint');

    // Billing charged strictly Scene 1 VO + 10 op credits, releasing Scene 2's VO credits
    const bill = extractJobBillingRecord(rechecked)!;
    const expectedS1Credits =
      calculateOperationCredits('video_production') +
      calculateVoiceGenerationCredits(draft2.scenes[0].scriptSegment);
    assert.equal(bill.billingStatus, 'settled');
    assert.equal(bill.settledCredits, expectedS1Credits);
    assert.ok((bill.unusedReleasedCredits ?? 0) > 0, 'Scene 2 unused VO credits released');
  });

  // --------------------------------------------------------------------------
  // Scenario 4: Retry reuses completed Scene 1 assets (zero duplicate calls or billing)
  // --------------------------------------------------------------------------
  await runScenario(4, 'Retry reuses completed Scene 1 assets', async () => {
    const draft2 = buildDraftPlan(2);
    const s1Id = draft2.scenes[0].sceneId;
    const s2Id = draft2.scenes[1].sceneId;

    // Attempt 0: Scene 1 completes, Scene 2 TTS fails
    let failS2 = true;
    spy.onTts = async () => {
      if (failS2 && spy.ttsCalls.length >= 2) {
        throw new Error('ELEVENLABS_503_ON_SCENE_2');
      }
      return Buffer.from(FAKE_MP3_BUFFER);
    };

    const enqueueRes = await postCreationChatJob(
      new NextRequest('http://localhost/api/creation-chat/jobs', {
        method: 'POST',
        body: JSON.stringify({
          projectId: PROJECT_ID,
          jobType: 'video_production',
          engine: 'classic_director',
          classicPlan: draft2,
        }),
        headers: { 'content-type': 'application/json' },
      })
    );
    const { job } = await enqueueRes.json();
    const failedJob = await waitForTerminalJob(job.id);
    assert.equal(failedJob.status, 'failed');

    const walletAfterAttempt0 = db.wallets.get(USER_ID)!.usedCredits;
    const expectedAttempt0 =
      calculateOperationCredits('video_production') +
      calculateVoiceGenerationCredits(draft2.scenes[0].scriptSegment);
    assert.equal(walletAfterAttempt0, expectedAttempt0);

    // Reset provider call counters before Retry (keep S3 & DB intact!)
    spy.ttsCalls = [];
    spy.fluxCalls = [];
    spy.sfxCalls = 0;
    s3.headCalls = [];
    failS2 = false;

    const retried = await CreationJobRunner.retryJob(job.id);
    assert.ok(retried);
    const completedJob = await waitForTerminalJob(job.id);
    assert.equal(
      completedJob.status,
      'completed',
      `Retry job failed with ${completedJob.errorCode}: ${completedJob.errorMessage}`
    );

    // Scene 1 TTS & FLUX were verified in S3 via headS3Object and NOT regenerated
    const s1Cp = completedJob.checkpoint?.classicDirectorCheckpoint?.scenes?.[s1Id];
    assert.ok(s3.headCalls.includes(s1Cp.tts.assetKey), 'Verified Scene 1 TTS in Wasabi before reuse');
    assert.ok(s3.headCalls.includes(s1Cp.image.assetKey), 'Verified Scene 1 image in Wasabi before reuse');
    assert.equal(spy.ttsCalls.length, 1, 'Only Scene 2 TTS called on retry');
    assert.equal(spy.ttsCalls[0].text, draft2.scenes[1].scriptSegment);
    assert.equal(spy.fluxCalls.length, 1, 'Only Scene 2 FLUX called on retry');
    assert.equal(
      completedJob.checkpoint?.classicDirectorCheckpoint?.scenes?.[s2Id]?.status,
      'completed'
    );

    // Scene 1 VO was NOT billed a second time on retry!
    const retryBill = extractJobBillingRecord(completedJob)!;
    const expectedAttempt1 =
      calculateOperationCredits('video_production') +
      calculateVoiceGenerationCredits(draft2.scenes[1].scriptSegment);
    assert.equal(retryBill.settledCredits, expectedAttempt1);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
  });

  // --------------------------------------------------------------------------
  // Scenario 5: Failed Scene 2 resumes without regenerating Scene 1 (direct service)
  // --------------------------------------------------------------------------
  await runScenario(5, 'Failed Scene 2 resumes without regenerating Scene 1', async () => {
    const draft2 = buildDraftPlan(2);
    let savedCheckpoint: SceneDirectorCheckpointState | null = null;

    spy.onTts = async () => {
      if (spy.ttsCalls.length === 2) {
        throw new Error('SCENE_2_TTS_TRANSIENT_FAILURE');
      }
      return Buffer.from(FAKE_MP3_BUFFER);
    };

    await assert.rejects(
      () =>
        SceneDirectorService.produceMediaForPlan({
          draftPlan: draft2,
          request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
          jobId: 'job_resume_s2',
          resumeCheckpoint: null,
          onSceneCheckpoint: (cp) => {
            savedCheckpoint = cp;
          },
        }),
      /SCENE_2_TTS_TRANSIENT_FAILURE/
    );

    assert.ok(savedCheckpoint);
    const cpAfterFail = savedCheckpoint as SceneDirectorCheckpointState;
    assert.equal(cpAfterFail.scenes[draft2.scenes[0].sceneId]?.status, 'completed');
    assert.equal(cpAfterFail.scenes[draft2.scenes[1].sceneId]?.status, 'failed');
    const s1TtsUrl = cpAfterFail.scenes[draft2.scenes[0].sceneId]?.tts.audioUrl;
    const s1ImgUrl = cpAfterFail.scenes[draft2.scenes[0].sceneId]?.image.imageUrl;

    // Resume with healthy Scene 2
    spy.ttsCalls = [];
    spy.fluxCalls = [];
    spy.sfxCalls = 0;
    spy.onTts = null;

    const resumedPlan = await SceneDirectorService.produceMediaForPlan({
      draftPlan: draft2,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_resume_s2',
      resumeCheckpoint: cpAfterFail,
      onSceneCheckpoint: (cp) => {
        savedCheckpoint = cp;
      },
    });

    assert.equal(spy.ttsCalls.length, 1, 'Scene 1 skipped; only Scene 2 TTS ran');
    assert.equal(spy.fluxCalls.length, 1, 'Scene 1 skipped; only Scene 2 FLUX ran');
    assert.equal(resumedPlan.scenes.length, 2);
    assert.equal(resumedPlan.scenes[0].audioIntent.narration.audioUrl, s1TtsUrl);
    assert.equal(resumedPlan.scenes[0].assetSlot.defaultAssetUrl, s1ImgUrl);
    assert.ok(resumedPlan.scenes[1].audioIntent.narration.audioUrl);
  });

  // --------------------------------------------------------------------------
  // Scenario 6: Changed narration creates a different TTS fingerprint & key
  // --------------------------------------------------------------------------
  await runScenario(6, 'Changed narration creates a different TTS fingerprint', async () => {
    const draft1 = buildDraftPlan(1);
    const sceneId = draft1.scenes[0].sceneId;
    let cp: SceneDirectorCheckpointState | null = null;

    const firstRun = await SceneDirectorService.produceMediaForPlan({
      draftPlan: draft1,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_fp_tts',
      onSceneCheckpoint: (next) => {
        cp = next;
      },
    });
    const fpA = computeDirectorNarrationFingerprint({
      text: draft1.scenes[0].scriptSegment,
      voiceId: 'voice_eg_test',
    });
    const keyA = buildDeterministicDirectorAssetKey({
      projectId: PROJECT_ID,
      jobId: 'job_fp_tts',
      sceneId,
      operation: 'tts',
      contentFingerprint: fpA,
      extension: 'mp3',
    });
    assert.equal(cp!.scenes[sceneId].tts.narrationFingerprint, fpA);
    assert.equal(cp!.scenes[sceneId].tts.assetKey, keyA);

    // Change narration text while keeping visualPrompt identical
    const editedScript = 'نص تعليق صوتي جديد ومختلف تماماً للمشهد الأول في غيمة كلاود.';
    const fpB = computeDirectorNarrationFingerprint({
      text: editedScript,
      voiceId: 'voice_eg_test',
    });
    assert.notEqual(fpB, fpA, 'Narration fingerprint must change when text changes');

    const editedDraft: GeneratedDirectorPlan = {
      ...draft1,
      scenes: [{ ...draft1.scenes[0], scriptSegment: editedScript, voiceoverText: editedScript }],
    };

    spy.ttsCalls = [];
    spy.fluxCalls = [];

    const secondRun = await SceneDirectorService.produceMediaForPlan({
      draftPlan: editedDraft,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_fp_tts',
      resumeCheckpoint: cp,
      onSceneCheckpoint: (next) => {
        cp = next;
      },
    });

    assert.equal(spy.ttsCalls.length, 1, 'New TTS synthesized for changed narration');
    assert.equal(spy.fluxCalls.length, 0, 'Unchanged visualPrompt FLUX image reused from S3');
    assert.notEqual(
      secondRun.scenes[0].audioIntent.narration.audioUrl,
      firstRun.scenes[0].audioIntent.narration.audioUrl,
      'Stale TTS URL was NOT reused'
    );
    assert.equal(
      secondRun.scenes[0].assetSlot.defaultAssetUrl,
      firstRun.scenes[0].assetSlot.defaultAssetUrl,
      'Verified unchanged image URL WAS reused'
    );
    assert.equal(cp!.scenes[sceneId].tts.narrationFingerprint, fpB);
  });

  // --------------------------------------------------------------------------
  // Scenario 7: Changed visual prompt creates a different image fingerprint & key
  // --------------------------------------------------------------------------
  await runScenario(7, 'Changed visual prompt creates a different image fingerprint', async () => {
    const draft1 = buildDraftPlan(1);
    const sceneId = draft1.scenes[0].sceneId;
    let cp: SceneDirectorCheckpointState | null = null;

    const firstRun = await SceneDirectorService.produceMediaForPlan({
      draftPlan: draft1,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_fp_img',
      onSceneCheckpoint: (next) => {
        cp = next;
      },
    });
    const imgFpA = computeDirectorVisualPromptFingerprint({
      visualPrompt: draft1.scenes[0].visualPrompt,
      sceneName: draft1.scenes[0].name,
      aspectRatio: '16:9',
    });
    assert.equal(cp!.scenes[sceneId].image.promptFingerprint, imgFpA);

    // Change visualPrompt while keeping scriptSegment identical
    const editedVisualPrompt = 'Futuristic emerald glass server rack under volumetric lighting';
    const imgFpB = computeDirectorVisualPromptFingerprint({
      visualPrompt: editedVisualPrompt,
      sceneName: draft1.scenes[0].name,
      aspectRatio: '16:9',
    });
    assert.notEqual(imgFpB, imgFpA, 'Image prompt fingerprint must change when visualPrompt changes');

    const editedDraft: GeneratedDirectorPlan = {
      ...draft1,
      scenes: [{ ...draft1.scenes[0], visualPrompt: editedVisualPrompt }],
    };

    spy.ttsCalls = [];
    spy.fluxCalls = [];

    const secondRun = await SceneDirectorService.produceMediaForPlan({
      draftPlan: editedDraft,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_fp_img',
      resumeCheckpoint: cp,
      onSceneCheckpoint: (next) => {
        cp = next;
      },
    });

    assert.equal(spy.ttsCalls.length, 0, 'Unchanged narration TTS reused from S3');
    assert.equal(spy.fluxCalls.length, 1, 'New FLUX image generated for changed visualPrompt');
    assert.notEqual(
      secondRun.scenes[0].assetSlot.defaultAssetUrl,
      firstRun.scenes[0].assetSlot.defaultAssetUrl,
      'Stale image URL was NOT reused'
    );
    assert.equal(
      secondRun.scenes[0].audioIntent.narration.audioUrl,
      firstRun.scenes[0].audioIntent.narration.audioUrl,
      'Verified unchanged TTS URL WAS reused'
    );
    assert.equal(cp!.scenes[sceneId].image.promptFingerprint, imgFpB);
  });

  // --------------------------------------------------------------------------
  // Scenario 8: Missing S3 object is regenerated rather than reused
  // --------------------------------------------------------------------------
  await runScenario(8, 'Missing S3 object is regenerated rather than reused', async () => {
    const draft1 = buildDraftPlan(1);
    const sceneId = draft1.scenes[0].sceneId;
    let cp: SceneDirectorCheckpointState | null = null;

    await SceneDirectorService.produceMediaForPlan({
      draftPlan: draft1,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_missing_s3',
      onSceneCheckpoint: (next) => {
        cp = next;
      },
    });

    const ttsKey = cp!.scenes[sceneId].tts.assetKey!;
    const imgKey = cp!.scenes[sceneId].image.assetKey!;
    assert.ok(s3.objects.has(ttsKey));
    assert.ok(s3.objects.has(imgKey));

    // Delete the TTS object from Wasabi S3 while leaving its URL in `cp`!
    s3.objects.delete(ttsKey);
    spy.ttsCalls = [];
    spy.fluxCalls = [];

    await SceneDirectorService.produceMediaForPlan({
      draftPlan: draft1,
      request: { prompt: 'إعلان غيمة', projectId: PROJECT_ID },
      jobId: 'job_missing_s3',
      resumeCheckpoint: cp,
      onSceneCheckpoint: (next) => {
        cp = next;
      },
    });

    assert.equal(spy.ttsCalls.length, 1, 'Missing S3 TTS object was regenerated instead of trusting stored URL');
    assert.equal(spy.fluxCalls.length, 0, 'Existing S3 image object was still verified and reused');
    assert.ok(s3.objects.has(ttsKey), 'Regenerated TTS object re-uploaded to S3');
    assert.equal(cp!.scenes[sceneId].assetVerificationStatus, 'missing_regenerated');
  });

  // --------------------------------------------------------------------------
  // Scenario 9: Duplicate provider completion does not double-charge
  // --------------------------------------------------------------------------
  await runScenario(9, 'Duplicate provider completion does not double-charge', async () => {
    // 9A: Duplicate usage events in background job checkpoint + concurrent billing reconciliation
    const draft1 = buildDraftPlan(1);
    const s1Text = draft1.scenes[0].scriptSegment;
    const expectedVo = calculateVoiceGenerationCredits(s1Text);
    const expectedTotal = calculateOperationCredits('video_production') + expectedVo;

    const dupJobRecord: any = {
      id: crypto.randomUUID(),
      projectId: PROJECT_ID,
      userId: USER_ID,
      jobType: 'video_production',
      status: 'completed',
      retryCount: 0,
      inputPayload: {
        engine: 'classic_director',
        classicPlan: draft1,
        billing: {
          version: '1.0',
          operation: 'video_production',
          reservationId: crypto.randomUUID(),
          reservedCredits: 50,
          billingStatus: 'reserved',
          attemptNumber: 0,
          reservedAt: new Date().toISOString(),
          breakdown: {
            operation: 'video_production',
            baseOperationCredits: 10,
            estimatedVoiceoverCredits: expectedVo,
            estimatedVoiceoverChars: s1Text.length,
            sceneCount: 1,
            totalRequiredCredits: 50,
          },
          history: [],
        },
      },
      checkpoint: {
        classicUsageEvents: [
          {
            operationId: '0:job1:scene_1:elevenlabs_tts:fp1',
            attemptNumber: 0,
            kind: 'elevenlabs_tts',
            sceneId: 'scene_1',
            sceneIndex: 0,
            text: s1Text,
          },
          // Exact duplicate provider completion event
          {
            operationId: '0:job1:scene_1:elevenlabs_tts:fp1',
            attemptNumber: 0,
            kind: 'elevenlabs_tts',
            sceneId: 'scene_1',
            sceneIndex: 0,
            text: s1Text,
          },
          {
            operationId: '0:job1:scene_1:flux_image:imgfp1',
            attemptNumber: 0,
            kind: 'flux_image',
            sceneId: 'scene_1',
            sceneIndex: 0,
          },
          {
            operationId: '0:job1:scene_1:flux_image:imgfp1',
            attemptNumber: 0,
            kind: 'flux_image',
            sceneId: 'scene_1',
            sceneIndex: 0,
          },
        ],
      },
      resultSummary: {},
    };

    const verified = computeVerifiedCreationJobCredits(dupJobRecord);
    assert.equal(verified.freshVoiceoverIncurredCredits, expectedVo, 'Duplicate TTS opId counted once');
    assert.equal(verified.freshGeneratedImagesCount, 1, 'Duplicate FLUX opId counted once');
    assert.equal(verified.totalVerifiedCredits, expectedTotal);

    // 9B: Synchronous POST /api/ai/director/generate-plan + concurrent settlement idempotency
    const res = await postDirectorGeneratePlan(
      new NextRequest('http://localhost/api/ai/director/generate-plan', {
        method: 'POST',
        body: JSON.stringify({
          projectId: PROJECT_ID,
          prompt: 'إعلان احترافي لمنصة غيمة كلاود السحابية',
          targetDuration: 30,
          generateNarrationAudio: true,
        }),
        headers: { 'content-type': 'application/json' },
      })
    );
    assert.equal(res.status, 200);
    const consumeEntries = db.ledger.filter((l) => l.type === 'consume');
    assert.equal(consumeEntries.length, 1, 'Settled strictly once in credit ledger');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);

    // Also hammer concurrent reconcileCreationJobBillingOnce on a real completed Classic job
    const jobRes = await postCreationChatJob(
      new NextRequest('http://localhost/api/creation-chat/jobs', {
        method: 'POST',
        body: JSON.stringify({
          projectId: PROJECT_ID,
          jobType: 'video_production',
          engine: 'classic_director',
          classicPlan: draft1,
        }),
        headers: { 'content-type': 'application/json' },
      })
    );
    const { job } = await jobRes.json();
    await waitForTerminalJob(job.id);
    const usedBeforeDupReconcile = db.wallets.get(USER_ID)!.usedCredits;

    await Promise.all([
      reconcileCreationJobBillingOnce(job.id, 'dup_a'),
      reconcileCreationJobBillingOnce(job.id, 'dup_b'),
      reconcileCreationJobBillingOnce(job.id, 'dup_c'),
    ]);
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, usedBeforeDupReconcile);
  });

  // --------------------------------------------------------------------------
  // Scenario 10: Full successful production preserves existing timeline output
  // --------------------------------------------------------------------------
  await runScenario(10, 'Full successful production preserves existing timeline output', async () => {
    const draft2 = buildDraftPlan(2);
    const producedPlan = await SceneDirectorService.produceMediaForPlan({
      draftPlan: draft2,
      request: {
        prompt: 'إعلان لمنصة غيمة كلاود السحابية',
        projectId: PROJECT_ID,
        aspectRatio: '16:9',
        generateNarrationAudio: true,
        generateVisualFallbacks: true,
      },
      jobId: 'job_timeline_contract',
    });

    assert.equal(producedPlan.scenes.length, 2);
    assert.equal(producedPlan.creativePlanContract?.contract.source, 'scene_director');
    assert.equal(producedPlan.creativePlanContract?.contract.scenes.length, producedPlan.scenes.length);
    for (const sc of producedPlan.scenes) {
      const voUrl = sc.audioIntent.narration.audioUrl!;
      const imgUrl = sc.assetSlot.defaultAssetUrl!;
      assert.ok(voUrl.startsWith(`${WASABI_ENDPOINT}/${BUCKET}/studio-uploads/${PROJECT_ID}/`));
      assert.ok(imgUrl.startsWith(`${WASABI_ENDPOINT}/${BUCKET}/studio-uploads/${PROJECT_ID}/`));
      assert.ok(parseS3Reference(voUrl)?.key.includes('/scene-director/job_timeline_contract/'));
      assert.ok(parseS3Reference(imgUrl)?.key.includes('/scene-director/job_timeline_contract/'));
    }

    const built = DirectorProjectBuilder.buildProject({
      plan: producedPlan,
      projectId: PROJECT_ID,
      mode: 'replace',
    });

    assert.equal(built.activePresetId, 'youtube');
    assert.equal(built.scenes.length, 2);
    assert.equal(built.scenes[0].start, 0);
    assert.equal(built.scenes[1].start, built.scenes[0].duration);
    assert.ok(built.layers.length >= 4, 'Visual, Text, Voiceover, and SFX layers present');

    const visualClips = built.timelineItems.filter((i) => i.type === 'image' || i.type === 'video' || i.type === 'scene');
    const voiceClips = built.timelineItems.filter((i) => i.type === 'voice');
    const sfxClips = built.timelineItems.filter((i) => i.type === 'sfx');
    assert.equal(visualClips.length, 2);
    assert.equal(voiceClips.length, 2);
    assert.equal(sfxClips.length, 2);
    assert.equal(Object.keys(built.assetSlots).length, 2);
  });

  // Scenario 11: Same-duration briefs retain story-driven structure through timeline compilation
  await runScenario(11, 'Dynamic narrative plans produce variable editable timelines', async () => {
    const briefs = [
      { prompt: 'Rapid technical tutorial', count: 6, arc: 'Problem, steps, working result', purposes: ['show symptom', 'explain cause', 'demonstrate step one', 'demonstrate step two', 'verify output', 'summarize'] },
      { prompt: 'Emotional cinematic story', count: 2, arc: 'Loss to reconciliation', purposes: ['hold the moment of separation', 'allow a sustained reconciliation'] },
      { prompt: 'Product showcase', count: 4, arc: 'Craft, benefits, proof, invitation', purposes: ['reveal the object', 'show benefit one', 'show benefit two', 'close with proof'] },
      { prompt: 'Documentary style explanation', count: 3, arc: 'Context, evidence, consequence', purposes: ['establish context', 'examine evidence', 'show consequence'] },
      { prompt: 'Simple single-subject announcement', count: 1, arc: 'One clear announcement', purposes: ['deliver the announcement without an artificial cut'] },
    ];
    let responseIndex = 0;
    spy.onLlm = async () => {
      const brief = briefs[responseIndex++];
      return JSON.stringify({
        title: brief.prompt,
        creativeDirection: brief.arc,
        narrativeArc: brief.arc,
        creativeIntent: `Communicate ${brief.prompt.toLowerCase()} clearly`,
        sceneCountRationale: `${brief.count} scenes match the required narrative beats`,
        pacingStrategy: 'Use duration and continuity appropriate to each beat',
        emotionalProgression: [brief.arc],
        narrativeBeats: brief.purposes.map((purpose, idx) => ({ purpose, sceneIndexes: [idx] })),
        visualDiversityStrategy: 'Change visual treatment only when the beat changes',
        scenes: brief.purposes.map((purpose, idx) => ({
          name: `${brief.prompt} ${idx + 1}`,
          narrativeStage: idx === 0 ? 'hook' : 'core_explanation',
          duration: 30 / brief.count,
          narrativePurpose: purpose,
          relationshipToPrevious: idx === 0 ? 'opening beat' : 'continues the argument',
          relationshipToNext: idx === brief.count - 1 ? 'resolves the story' : 'sets up the next beat',
          uniqueVisualConcept: `${brief.prompt} visual ${idx + 1}`,
          durationRationale: `Beat ${idx + 1} needs ${30 / brief.count} seconds`,
          shotContinuity: idx === 0 ? 'new_visual' : 'continuous',
          scriptSegment: `This scene explains ${purpose} with enough detail for the viewer.`,
          headlineText: purpose,
          visualPrompt: `${brief.prompt} visual ${idx + 1}`,
          visualAssetType: 'image',
          searchKeywords: ['story visual'],
        })),
      });
    };

    const plans = [];
    for (const brief of briefs) {
      plans.push(await SceneDirectorService.generateStoryboardDraft({
        prompt: brief.prompt,
        targetDuration: 30,
        language: 'en',
        generateNarrationAudio: false,
      }));
    }

    assert.deepEqual(plans.map((plan) => plan.scenes.length), briefs.map((brief) => brief.count));
    assert.equal(new Set(plans.map((plan) => plan.scenes.length)).size, 5, 'equal-duration briefs yield different scene counts');
    plans.forEach((plan, idx) => {
      assert.equal(plan.creativePlanContract?.contract.scenes.length, plan.scenes.length);
      assert.ok(Math.abs(plan.totalDuration - 30) <= 0.1, `${briefs[idx].prompt} duration is normalized`);
      assert.ok(plan.narrativeArc);
      assert.ok(plan.sceneCountRationale);
      assert.ok(plan.scenes.every((scene) => scene.narrativePurpose && scene.durationRationale && scene.uniqueVisualConcept));
      const timeline = DirectorProjectBuilder.buildProject({ plan, projectId: PROJECT_ID, mode: 'replace' });
      assert.equal(timeline.scenes.length, plan.scenes.length, `${briefs[idx].prompt} compiles to editable timeline scenes`);
      assert.equal(timeline.scenes[0].start, 0);
      const sharedContract = timeline.aiMetadata.creativePlanContract!;
      assert.equal(sharedContract.contract.source, 'scene_director');
      assert.equal(sharedContract.contract.scenes.length, plan.scenes.length);
      assert.equal(sharedContract.validation.valid, true);
      sharedContract.contract.scenes.forEach((scene) => {
        assert.ok(scene.timelineMapping?.items.length, `${scene.sceneId} maps to Native Timeline items`);
        assert.ok(scene.timelineMapping!.items.every((item) => timeline.timelineItems.some((clip) => clip.id === item.timelineItemId)));
        assert.ok(scene.assetDecisionIds.every((id) => sharedContract.contract.assetDecisions.some((asset) => asset.decisionId === id && asset.sceneId === scene.sceneId)));
      });
    });
    spy.onLlm = null;
  });

  setSceneDirectorProvidersForTests(null);
  setS3ServerOverridesForTests(null);
  setCreditsServiceOverridesForTests(null);

  const passed = results.filter((r) => r.ok).length;
  console.log('----------------------------------------------------------------');
  console.log(`  TOTAL: ${passed}/${results.length} PASSED | Paid External API Calls: 0`);
  console.log('================================================================');
  process.exit(passed === results.length ? 0 : 1);
})();
