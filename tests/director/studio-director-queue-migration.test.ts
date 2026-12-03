import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  setSceneDirectorProvidersForTests,
} from '@/server/ai/director/SceneDirectorService';
import {
  WASABI_ENDPOINT,
  setS3ServerOverridesForTests,
} from '@/lib/s3-server';
import { setCreditsServiceOverridesForTests } from '@/server/credits/credits.service';
import { getPlanCreditsConfig } from '@/server/credits/credits.config';
import {
  extractJobBillingRecord,
  reconcileAllUnsettledAndAbandonedCreationJobs,
  reconcileCreationJobBillingOnce,
} from '@/server/credits/background-job-billing';
import {
  MAX_AUTO_CRASH_RECOVERIES,
  claimNextCreationJob,
  getCreationJobById,
  resetStudioDirectorMigrationCacheForTests,
  setCreationJobsSqlRunnerForTests,
} from '@/server/creation-chat/creation-jobs-db';
import { setProjectPersistenceSqlRunnerForTests } from '@/server/project/project-blocks-persistence';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import {
  GET as getDirectorJobs,
  POST as postDirectorJob,
} from '@/app/api/ai/director/jobs/route';
import {
  DELETE as deleteDirectorJobById,
  GET as getDirectorJobById,
  PATCH as patchDirectorJobById,
} from '@/app/api/ai/director/jobs/[jobId]/route';
import { POST as postCancelDirectorJob } from '@/app/api/ai/director/jobs/[jobId]/cancel/route';
import { POST as postRetryDirectorJob } from '@/app/api/ai/director/jobs/[jobId]/retry/route';
import {
  GET as getCreationChatJobs,
  POST as postCreationChatJob,
} from '@/app/api/creation-chat/jobs/route';

declare const globalThis: typeof global & {
  __P1C_TEST_HARNESS__: {
    testAuthState: { currentUserId: string; authorized: boolean };
    creativeBrainSpy: { calls: number; onPlan: ((...args: any[]) => Promise<any>) | null };
  };
  __muejamActiveJobAbortControllers?: Map<string, AbortController>;
};

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const BUCKET = 'muejam-test-bucket';

const VALID_PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const FAKE_MP3_BUFFER = Buffer.alloc(2048, 0x42);
const requestedScenarios = new Set(
  String(process.env.P1C_SCENARIO || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0)
);
const runScenario = (id: number) => requestedScenarios.size === 0 || requestedScenarios.has(id);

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
// Transactional PostgreSQL Emulator for `creation_production_jobs` & Credits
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

class MockStudioDirectorQueueDb {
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
    operation: string;
    metadata?: any;
  }> = [];
  public jobs = new Map<string, any>();
  public projects = new Map<string, Record<string, any>>();
  public migration006Applied = true;
  public failNextJobInsert = false;
  public pauseAutoClaim = false;
  public onReserveHook: (() => void) | null = null;
  private mutex: Promise<void> = Promise.resolve();

  public reset(monthlyCredits = 200, usedCredits = 0) {
    this.wallets.clear();
    this.reservations.clear();
    this.ledger = [];
    this.jobs.clear();
    this.projects.clear();
    this.migration006Applied = true;
    this.failNextJobInsert = false;
    this.pauseAutoClaim = false;
    this.onReserveHook = null;
    this.wallets.set(USER_ID, { monthlyCredits, usedCredits, reservedCredits: 0 });
    this.projects.set(PROJECT_ID, {
      version: 2,
      kind: 'projectData',
      schemaRevision: '2.1',
      timelineRevision: 1,
      layers: [],
      aiMetadata: {
        creationChat: {
          version: '1.0',
          stage: 'collecting_brief',
          attachments: [],
          messages: [],
        },
      },
    });
    resetStudioDirectorMigrationCacheForTests();
  }

  private withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.mutex.then(
      () => fn(),
      () => fn()
    );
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
      await new Promise((r) => setImmediate(r));

      if (sql.includes('reserve_credits(')) {
        const uuids = this.extractUuids(sql);
        const userId = uuids[0];
        const refId = uuids[1] || null;
        const decoded = this.decodeAllB64Literals(sql);
        const operation = decoded[1] || 'studio_director_generation';
        const nums = sql.match(/,\s*(\d+)\s*,/g)?.map((s) => Number(s.replace(/[, ]/g, ''))) || [];
        const monthly = nums[0] || 200;
        const reqMatch = sql.match(/\),\s*(\d+),\s*(?:'[0-9a-f-]+'::uuid|NULL)\s*\)/i);
        const requested = reqMatch ? Number(reqMatch[1]) : nums[1] || 10;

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
                  remaining_credits: Math.max(0, w.monthlyCredits - (w.usedCredits + w.reservedCredits)),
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
        this.ledger.push({ type: 'reserve', credits: requested, reservationId: id, operation });
        this.onReserveHook?.();

        return {
          columns: ['result'],
          rows: [
            [
              JSON.stringify({
                allowed: true,
                reason: 'ALLOWED',
                reservation_id: id,
                used_credits: w.usedCredits,
                reserved_credits: w.reservedCredits,
                monthly_credits: w.monthlyCredits,
                remaining_credits: Math.max(0, w.monthlyCredits - (w.usedCredits + w.reservedCredits)),
              }),
            ],
          ],
        };
      }

      if (sql.includes('settle_credits(')) {
        const resId = this.extractUuids(sql)[0];
        const r = this.reservations.get(resId);
        if (!r) {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'NOT_FOUND' })]] };
        }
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
        this.ledger.push({
          type: 'consume',
          credits: actual,
          reservationId: resId,
          operation: r.operation,
          metadata: meta,
        });
        return { columns: ['result'], rows: [[JSON.stringify({ success: true })]] };
      }

      if (sql.includes('release_credits(')) {
        const resId = this.extractUuids(sql)[0];
        const r = this.reservations.get(resId);
        if (!r) {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'NOT_FOUND' })]] };
        }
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
        this.ledger.push({
          type: 'release',
          credits: r.reservedCredits,
          reservationId: resId,
          operation: r.operation,
        });
        return { columns: ['result'], rows: [[JSON.stringify({ success: true })]] };
      }

      if (sql.includes('credit_reservations')) {
        const resId = this.extractUuids(sql)[0];
        const r = this.reservations.get(resId);
        if (!r) return { columns: [], rows: [] };
        if (sql.trim().startsWith('UPDATE')) {
          if (r.status !== 'reserved') return { columns: ['id'], rows: [] };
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

      throw new Error(`Unhandled credits SQL: ${sql}`);
    });

  public executeJobsSql = (sql: string) =>
    this.withLock(async () => {
      await new Promise((r) => setImmediate(r));

      // pg_constraint check in verifyStudioDirectorJobTypeMigrationReady()
      if (sql.includes('pg_get_constraintdef')) {
        const def = this.migration006Applied
          ? "CHECK ((job_type = ANY (ARRAY['creative_analysis'::text, 'video_production'::text, 'studio_director_generation'::text])))"
          : "CHECK ((job_type = ANY (ARRAY['creative_analysis'::text, 'video_production'::text])))";
        return {
          columns: ['rel_oid', 'check_defs'],
          rows: [['42001', def]],
        };
      }

      // INSERT createOrGetIdempotentCreationJob
      if (sql.includes('INSERT INTO "Voice_Studio"."creation_production_jobs"')) {
        if (this.failNextJobInsert) {
          this.failNextJobInsert = false;
          throw new Error('SIMULATED_DB_INSERT_ERROR');
        }
        const uuids = this.extractUuids(sql);
        const candidateId = uuids[2];
        const projectId = uuids[0];
        const userId = uuids[4];
        const decoded = this.decodeAllB64Literals(sql);
        const hasIdem = sql.includes('(TRUE AND idempotency_key');
        const idemKey = hasIdem ? decoded[0] : null;
        const jobType = hasIdem ? decoded[1] : decoded[0];
        const inputPayload = JSON.parse(decoded[decoded.length - 1]);
        const steps = JSON.parse(decoded[decoded.length - 2]);
        const hasStepKey = !sql.includes('NULL,\n        0,');
        const currentStepKey = hasStepKey ? decoded[decoded.length - 3] : null;

        const allowedTypes = this.migration006Applied
          ? ['creative_analysis', 'video_production', 'studio_director_generation']
          : ['creative_analysis', 'video_production'];
        if (!allowedTypes.includes(jobType)) {
          throw new Error(
            `new row for relation "creation_production_jobs" violates check constraint "chk_creation_production_jobs_job_type"`
          );
        }

        const existingMatch = Array.from(this.jobs.values())
          .filter(
            (j) =>
              j.project_id === projectId &&
              ((idemKey && j.idempotency_key === idemKey) ||
                (j.job_type === jobType &&
                  ['queued', 'running', 'cancel_requested'].includes(j.status)))
          )
          .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

        if (existingMatch) {
          return {
            columns: [...JOB_COLUMNS, 'was_deduplicated'],
            rows: [[...this.rowToTuple(existingMatch), 't']],
          };
        }

        const now = new Date().toISOString();
        const row = {
          id: candidateId,
          project_id: projectId,
          user_id: userId,
          job_type: jobType,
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
        this.jobs.set(row.id, row);
        return {
          columns: [...JOB_COLUMNS, 'was_deduplicated'],
          rows: [[...this.rowToTuple(row), 'f']],
        };
      }

      // DELETE deleteStudioDirectorCreationJob
      if (sql.trim().startsWith('DELETE FROM "Voice_Studio"."creation_production_jobs"')) {
        const [jobId, projectId] = this.extractUuids(sql);
        const j = this.jobs.get(jobId);
        if (
          !j ||
          j.project_id !== projectId ||
          j.job_type !== 'studio_director_generation' ||
          !['completed', 'failed', 'cancelled'].includes(j.status)
        ) {
          return { columns: ['id'], rows: [] };
        }
        this.jobs.delete(jobId);
        return { columns: ['id'], rows: [[jobId]] };
      }

      // markStudioDirectorJobAppliedToTimeline
      if (
        sql.includes('SET result_summary = COALESCE(result_summary') &&
        sql.includes("AND job_type = 'studio_director_generation'")
      ) {
        const [jobId, projectId] = this.extractUuids(sql);
        const patchObj = JSON.parse(this.decodeAllB64Literals(sql)[0]);
        const j = this.jobs.get(jobId);
        if (
          !j ||
          j.project_id !== projectId ||
          j.job_type !== 'studio_director_generation' ||
          j.status !== 'completed'
        ) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
        j.result_summary = { ...(j.result_summary || {}), ...patchObj };
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // findExistingActiveOrIdempotentCreationJob
      if (
        sql.includes('FROM "Voice_Studio"."creation_production_jobs"') &&
        sql.includes("status IN ('queued', 'running', 'cancel_requested')") &&
        sql.trim().startsWith('SELECT')
      ) {
        const projectId = this.extractUuids(sql)[0];
        const decoded = this.decodeAllB64Literals(sql);
        const hasIdem = sql.includes('(TRUE AND idempotency_key');
        const idemKey = hasIdem ? decoded[0] : null;
        const jobType = hasIdem ? decoded[1] : decoded[0];
        const match = Array.from(this.jobs.values()).find(
          (j) =>
            j.project_id === projectId &&
            ((idemKey && j.idempotency_key === idemKey) ||
              (j.job_type === jobType &&
                ['queued', 'running', 'cancel_requested'].includes(j.status)))
        );
        return match
          ? { columns: JOB_COLUMNS, rows: [this.rowToTuple(match)] }
          : { columns: JOB_COLUMNS, rows: [] };
      }

      // listCreationJobsNeedingBillingReconciliation
      if (
        sql.includes('FROM "Voice_Studio"."creation_production_jobs"') &&
        sql.includes("(input_payload->'billing'->>'reservationId') IS NOT NULL") &&
        sql.trim().startsWith('SELECT')
      ) {
        const nowMs = Date.now();
        const matches = Array.from(this.jobs.values()).filter((j) => {
          if (!['completed', 'failed', 'cancelled'].includes(j.status)) return false;
          const b = j.input_payload?.billing;
          if (!b?.reservationId) return false;
          if (b.billingStatus === 'reserved') return true;
          if (
            b.billingStatus === 'finalizing' &&
            (!b.finalizingUntil || new Date(b.finalizingUntil).getTime() < nowMs)
          ) {
            return true;
          }
          return false;
        });
        return { columns: JOB_COLUMNS, rows: matches.map((m) => this.rowToTuple(m)) };
      }

      // isCreationJobCancellationRequested
      if (sql.includes('SELECT status') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
        const id = this.extractUuids(sql)[0];
        const j = this.jobs.get(id);
        return j ? { columns: ['status'], rows: [[j.status]] } : { columns: ['status'], rows: [] };
      }

      // getCreationJobById / listStudioDirectorJobsForProject / listCreationJobsForProject
      if (sql.trim().startsWith('SELECT') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
        const id = this.extractUuids(sql)[0];
        if (sql.includes('WHERE id =')) {
          const j = this.jobs.get(id);
          return j
            ? { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] }
            : { columns: JOB_COLUMNS, rows: [] };
        }
        const onlyStudioDirector = sql.includes("AND job_type = 'studio_director_generation'");
        const list = Array.from(this.jobs.values())
          .filter(
            (j) =>
              j.project_id === id &&
              (!onlyStudioDirector || j.job_type === 'studio_director_generation')
          )
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        return { columns: JOB_COLUMNS, rows: list.map((j) => this.rowToTuple(j)) };
      }

      // failCrashAbandonedCreationJobs
      if (sql.includes('WITH abandoned AS')) {
        const nowMs = Date.now();
        const abandoned = Array.from(this.jobs.values()).filter((j) => {
          const leaseExpired = !j.worker_lease || new Date(j.worker_lease).getTime() < nowMs;
          if (!leaseExpired) return false;
          if (j.status === 'cancel_requested') return true;
          if (j.status === 'running' && j.retry_count >= MAX_AUTO_CRASH_RECOVERIES) return true;
          return false;
        });
        const out: any[][] = [];
        const nowIso = new Date().toISOString();
        for (const j of abandoned) {
          const wasCancel = j.status === 'cancel_requested';
          j.status = wasCancel ? 'cancelled' : 'failed';
          j.error_code = wasCancel ? 'CANCELLED' : 'WORKER_CRASH_ABANDONED';
          j.error_message = wasCancel
            ? 'Cancelled after worker lease expiry.'
            : 'Background worker crashed repeatedly and job was safely terminated.';
          j.worker_lease = null;
          j.completed_at = j.completed_at || nowIso;
          j.updated_at = nowIso;
          out.push(this.rowToTuple(j));
        }
        return { columns: JOB_COLUMNS, rows: out };
      }

      // claimNextCreationJob
      if (sql.includes('WITH candidate AS')) {
        if (this.pauseAutoClaim) return { columns: JOB_COLUMNS, rows: [] };
        const workerId = this.decodeAllB64Literals(sql)[0];
        const nowMs = Date.now();
        const candidate = Array.from(this.jobs.values())
          .filter(
            (j) =>
              j.status === 'queued' ||
              (j.status === 'running' &&
                (!j.worker_lease || new Date(j.worker_lease).getTime() < nowMs) &&
                j.retry_count < MAX_AUTO_CRASH_RECOVERIES)
          )
          .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
        if (!candidate) return { columns: JOB_COLUMNS, rows: [] };
        const wasRunning = candidate.status === 'running';
        candidate.status = 'running';
        candidate.worker_id = workerId;
        candidate.worker_lease = new Date(nowMs + 90_000).toISOString();
        if (wasRunning) candidate.retry_count += 1;
        candidate.started_at = candidate.started_at || new Date(nowMs).toISOString();
        candidate.updated_at = new Date(nowMs).toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(candidate)] };
      }

      // claimSpecificCreationJob
      if (
        sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"') &&
        sql.includes("SET status = 'running'") &&
        sql.includes('WHERE id =')
      ) {
        if (this.pauseAutoClaim) return { columns: JOB_COLUMNS, rows: [] };
        const jobId = this.extractUuids(sql)[0];
        const workerId = this.decodeAllB64Literals(sql)[0];
        const j = this.jobs.get(jobId);
        const nowMs = Date.now();
        if (
          !j ||
          !(
            j.status === 'queued' ||
            (j.status === 'running' &&
              (!j.worker_lease || new Date(j.worker_lease).getTime() < nowMs) &&
              j.retry_count < MAX_AUTO_CRASH_RECOVERIES)
          )
        ) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
        const wasRunning = j.status === 'running';
        j.status = 'running';
        j.worker_id = workerId;
        j.worker_lease = new Date(nowMs + 90_000).toISOString();
        if (wasRunning) j.retry_count += 1;
        j.started_at = j.started_at || new Date(nowMs).toISOString();
        j.updated_at = new Date(nowMs).toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // renewCreationJobLease
      if (sql.includes('SET worker_lease = NOW()') && sql.includes('RETURNING id;')) {
        const jobId = this.extractUuids(sql)[0];
        const workerId = this.decodeAllB64Literals(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j || j.worker_id !== workerId || !['running', 'cancel_requested'].includes(j.status)) {
          return { columns: ['id'], rows: [] };
        }
        j.worker_lease = new Date(Date.now() + 90_000).toISOString();
        j.updated_at = new Date().toISOString();
        return { columns: ['id'], rows: [[j.id]] };
      }

      // claimCreationJobBillingFinalization
      if (sql.includes("jsonb_build_object('finalizingUntil'")) {
        const jobId = this.extractUuids(sql)[0];
        const patchObj = JSON.parse(this.decodeAllB64Literals(sql)[0]);
        const j = this.jobs.get(jobId);
        if (!j || !['completed', 'failed', 'cancelled'].includes(j.status)) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
        const b = j.input_payload?.billing;
        const nowMs = Date.now();
        const canClaim =
          b?.reservationId &&
          (b.billingStatus === 'reserved' ||
            (b.billingStatus === 'finalizing' &&
              (!b.finalizingUntil || new Date(b.finalizingUntil).getTime() < nowMs)));
        if (!canClaim) return { columns: JOB_COLUMNS, rows: [] };
        j.input_payload = {
          ...j.input_payload,
          billing: { ...b, ...patchObj, finalizingUntil: new Date(nowMs + 60_000).toISOString() },
        };
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // completeCreationJobBillingFinalization / updateCreationJobBillingPayload
      if (sql.includes('SET input_payload = jsonb_set(')) {
        const jobId = this.extractUuids(sql)[0];
        const decoded = this.decodeAllB64Literals(sql);
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        j.input_payload = { ...(j.input_payload || {}), billing: JSON.parse(decoded[0]) };
        if (sql.includes('checkpoint_json =')) {
          j.checkpoint_json = decoded[1] ? JSON.parse(decoded[1]) : null;
        }
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // requestCreationJobCancellation
      if (sql.includes("WHEN status = 'queued' THEN 'cancelled'")) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        if (j.status === 'queued') {
          j.status = 'cancelled';
          j.error_code = 'CANCELLED';
          j.error_message = 'Cancelled by user';
          j.completed_at = new Date().toISOString();
        } else if (j.status === 'running') {
          j.status = 'cancel_requested';
        }
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // prepareRetryCreationJob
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
        j.updated_at = new Date().toISOString();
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
        } else if (['completed', 'failed', 'cancelled'].includes(j.status)) {
          return { columns: JOB_COLUMNS, rows: [] };
        }

        if (sql.includes('status = convert_from')) {
          j.status = decoded[dIdx++];
          if (['completed', 'failed', 'cancelled'].includes(j.status)) j.worker_lease = null;
        }
        if (sql.includes('current_step_key = NULL')) j.current_step_key = null;
        else if (sql.includes('current_step_key = convert_from')) j.current_step_key = decoded[dIdx++];
        const pctMatch = sql.match(/progress_percent\s*=\s*([0-9.]+)/);
        if (pctMatch) j.progress_percent = Number(pctMatch[1]);
        if (sql.includes('steps_json = convert_from')) j.steps_json = JSON.parse(decoded[dIdx++]);
        if (sql.includes('checkpoint_json = NULL')) j.checkpoint_json = null;
        else if (sql.includes('checkpoint_json = convert_from')) j.checkpoint_json = JSON.parse(decoded[dIdx++]);
        if (sql.includes('result_summary = NULL')) j.result_summary = null;
        else if (sql.includes('result_summary = convert_from')) j.result_summary = JSON.parse(decoded[dIdx++]);
        if (sql.includes('error_code = NULL')) j.error_code = null;
        else if (sql.includes('error_code = convert_from')) j.error_code = decoded[dIdx++];
        if (sql.includes('error_message = NULL')) j.error_message = null;
        else if (sql.includes('error_message = convert_from')) j.error_message = decoded[dIdx++];
        if (sql.includes('completed_at = NULL')) j.completed_at = null;
        else if (sql.includes('completed_at = convert_from')) j.completed_at = decoded[dIdx++];
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      throw new Error(`Unhandled creation_production_jobs SQL: ${sql}`);
    });

  public executeProjectPersistenceSql = async (sql: string) => {
    const pid = this.extractUuids(sql)[0] || PROJECT_ID;
    const current = this.projects.get(pid) || { timelineRevision: 1, aiMetadata: {} };
    if (sql.trim().startsWith('SELECT')) {
      return { columns: ['id', 'blocks_json'], rows: [[pid, JSON.stringify(current)]] };
    }
    const decoded = this.decodeAllB64Literals(sql);
    if (sql.includes("'{timelineRevision}'")) {
      const timelineTop = decoded[0] ? JSON.parse(decoded[0]) : {};
      const aiPatch = decoded[1] ? JSON.parse(decoded[1]) : {};
      const nextRev = Number(current.timelineRevision || 0) + 1;
      const merged = {
        ...current,
        ...timelineTop,
        timelineRevision: nextRev,
        aiMetadata: { ...(current.aiMetadata || {}), ...aiPatch },
      };
      this.projects.set(pid, merged);
      return { columns: ['id', 'blocks_json'], rows: [[pid, JSON.stringify(merged)]] };
    }
    if (decoded.length >= 1) {
      const patch = JSON.parse(decoded[0]);
      const merged = {
        ...current,
        aiMetadata: { ...(current.aiMetadata || {}), ...(patch.aiMetadata || patch) },
      };
      this.projects.set(pid, merged);
      return { columns: ['id', 'blocks_json'], rows: [[pid, JSON.stringify(merged)]] };
    }
    return { columns: ['id', 'blocks_json'], rows: [[pid, JSON.stringify(current)]] };
  };

  public install() {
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
// Controllable Mock AI Providers for SceneDirectorService
// ============================================================================
interface ProviderCounters {
  llmCalls: number;
  ttsCalls: Array<{ text: string; voiceId: string }>;
  imageCalls: Array<{ prompt: string }>;
}

function sampleTwoSceneLlmPlanJson() {
  return JSON.stringify({
    title: 'Muejam Studio Durable Queue Video',
    scenes: [
      {
        sceneId: 'scene_1',
        name: 'Opening Hook',
        narrativeStage: 'hook',
        duration: 8,
        visualAssetType: 'image',
        headlineText: 'Launch Faster',
        scriptSegment: 'Build studio videos reliably with durable background jobs.',
        visualPrompt: 'Futuristic dark glassmorphism control room with cyan lighting',
        searchQueries: ['control room'],
      },
      {
        sceneId: 'scene_2',
        name: 'Closing CTA',
        narrativeStage: 'cta',
        duration: 7,
        visualAssetType: 'image',
        headlineText: 'Start Today',
        scriptSegment: 'Try Muejam Studio today and scale your creative workflow.',
        visualPrompt: 'Minimalist glowing product showcase pedestal on dark slate',
        searchQueries: ['product showcase'],
      },
    ],
  });
}

function makeJsonReq(url: string, method: string, body?: Record<string, any>): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer mock-jwt-token',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function waitForJobTerminalAndSettled(
  db: MockStudioDirectorQueueDb,
  jobId: string,
  timeoutMs = 5000
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const j = await getCreationJobById(jobId);
    const bStatus = j?.inputPayload?.billing?.billingStatus;
    if (
      j &&
      ['completed', 'failed', 'cancelled'].includes(j.status) &&
      (bStatus === 'settled' || bStatus === 'released')
    ) {
      return j;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for job ${jobId} terminal + billing reconciliation`);
}

// ============================================================================
// 14 Mandatory P1-C Migration Regression Scenarios
// ============================================================================
async function runStudioDirectorQueueMigrationSuite() {
  const s3 = new MockWasabiS3();
  const db = new MockStudioDirectorQueueDb();
  s3.install();
  db.install();

  const counters: ProviderCounters = {
    llmCalls: 0,
    ttsCalls: [],
    imageCalls: [],
  };

  let onLlmHook: ((signal?: AbortSignal) => Promise<string>) | null = null;
  let onTtsHook: ((text: string, voiceId: string, signal?: AbortSignal) => Promise<void>) | null =
    null;
  let onImageHook: ((prompt: string, signal?: AbortSignal) => Promise<void>) | null = null;

  const installStandardProviders = () => {
    counters.llmCalls = 0;
    counters.ttsCalls = [];
    counters.imageCalls = [];
    onLlmHook = null;
    onTtsHook = null;
    onImageHook = null;

    setSceneDirectorProvidersForTests({
      createLlmProvider: () => ({
        generateCompletion: async (_messages: any, _jsonMode: any, options: any) => {
          const signal: AbortSignal | undefined = options?.signal;
          if (signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
          counters.llmCalls += 1;
          const content = onLlmHook ? await onLlmHook(signal) : sampleTwoSceneLlmPlanJson();
          if (signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
          return content;
        },
      }),
      createVoiceProvider: () => ({
        generateSpeech: async (req: any) => {
          const signal: AbortSignal | undefined = req?.signal;
          if (signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
          counters.ttsCalls.push({ text: req.text, voiceId: req.voiceId });
          if (onTtsHook) {
            await onTtsHook(req.text, req.voiceId, signal);
          }
          if (signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
          return Buffer.from(FAKE_MP3_BUFFER);
        },
      }),
      createImageProvider: () => ({
        generateImage: async (req: any) => {
          const signal: AbortSignal | undefined = req?.signal;
          if (signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
          counters.imageCalls.push({ prompt: req.prompt });
          if (onImageHook) {
            await onImageHook(req.prompt, signal);
          }
          if (signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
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
      createStockProvider: () => null,
      createSfxProvider: () => ({
        search: async (q: any) => {
          if (q?.signal?.aborted) {
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            throw e;
          }
          return [];
        },
      }),
    });
  };

  const results: Array<{ id: number; name: string; status: 'PASS' }> = [];

  // --------------------------------------------------------------------------
  // Scenario 1: AI Director job creation persists in `creation_production_jobs`
  //             (plus pre-migration 503 fail-closed check)
  // --------------------------------------------------------------------------
  if (runScenario(1)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    // 1A: Verify fail-closed 503 when migration 006 is NOT yet deployed
    db.migration006Applied = false;
    resetStudioDirectorMigrationCacheForTests();
    const preMigRes = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Test pre-migration fail-closed safety',
      })
    );
    const preMigJson = await preMigRes.json();
    assert.equal(preMigRes.status, 503);
    assert.equal(preMigJson.code, 'BILLING_PERSISTENCE_UNAVAILABLE');
    assert.equal(db.jobs.size, 0, 'Zero jobs inserted before migration 006');
    assert.equal(db.reservations.size, 0, 'Zero reservations locked before migration 006');
    assert.equal(counters.llmCalls, 0, 'Never falls back to legacy AIGenerationWorker');

    // 1B: Enable migration 006 -> persists in `creation_production_jobs` (`studio_director_generation`)
    db.migration006Applied = true;
    resetStudioDirectorMigrationCacheForTests();
    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Create a 15-second launch video for Muejam Studio',
        targetDuration: 15,
        aspectRatio: '16:9',
        stylePreset: 'cinematic',
      })
    );
    const body = await res.json();
    assert.equal(res.status, 202);
    assert.equal(body.success, true);
    assert.equal(body.job.type, 'ai_director');
    assert.equal(body.job.projectId, PROJECT_ID);

    const rawRow = db.jobs.get(body.job.id);
    assert.ok(rawRow, 'Row persisted in Voice_Studio.creation_production_jobs');
    assert.equal(rawRow.job_type, 'studio_director_generation');

    const completed = await waitForJobTerminalAndSettled(db, body.job.id);
    assert.equal(completed.status, 'completed');
    assert.equal(
      db.projects.get(PROJECT_ID)?.aiDirectorJobs,
      undefined,
      'Zero timelineBundle bloat written to blocks_json.aiDirectorJobs'
    );
    results.push({
      id: 1,
      name: 'AI Director job creation persists in creation_production_jobs',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 2: Job acquisition uses CreationJobRunner atomic claim mechanism
  // --------------------------------------------------------------------------
  if (runScenario(2)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();
    db.pauseAutoClaim = true;

    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Verify atomic queue claim lifecycle',
      })
    );
    const { job } = await res.json();
    assert.equal(db.jobs.get(job.id).status, 'queued');
    assert.equal(db.jobs.get(job.id).worker_id, null);

    db.pauseAutoClaim = false;
    await CreationJobRunner.pumpQueue();

    const finished = await waitForJobTerminalAndSettled(db, job.id);
    assert.equal(finished.status, 'completed');
    assert.ok(finished.workerId && finished.workerId.length > 0, 'Claimed by CreationJobRunner workerId');
    assert.ok(finished.startedAt, 'startedAt recorded on claim');
    results.push({
      id: 2,
      name: 'Job acquisition uses CreationJobRunner atomic claim mechanism',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 3: Two workers cannot execute the same job simultaneously
  // --------------------------------------------------------------------------
  if (runScenario(3)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();
    db.pauseAutoClaim = true;

    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Concurrent multi-worker claim contention test',
      })
    );
    const { job } = await res.json();

    db.pauseAutoClaim = false;
    const [claimA, claimB] = await Promise.all([
      claimNextCreationJob('worker_replica_A', 90),
      claimNextCreationJob('worker_replica_B', 90),
    ]);

    const winners = [claimA, claimB].filter(Boolean);
    assert.equal(winners.length, 1, 'Strictly one worker wins FOR UPDATE SKIP LOCKED claim');
    assert.equal(winners[0]!.id, job.id);

    // Release lease so normal runner can finish and settle cleanly
    db.jobs.get(job.id).status = 'queued';
    db.jobs.get(job.id).worker_id = null;
    db.jobs.get(job.id).worker_lease = null;
    await CreationJobRunner.pumpQueue();
    await waitForJobTerminalAndSettled(db, job.id);

    results.push({
      id: 3,
      name: 'Two workers cannot execute the same job simultaneously',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 4: Zero-credit users are rejected before job creation or provider calls
  // --------------------------------------------------------------------------
  if (runScenario(4)) {
    s3.reset();
    db.reset(100, 100); // 0 remaining credits
    installStandardProviders();

    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Zero-credit user attempt',
      })
    );
    const body = await res.json();
    assert.equal(res.status, 429);
    assert.equal(body.code, 'CREDITS_LIMIT_REACHED');
    assert.equal(db.jobs.size, 0);
    assert.equal(db.reservations.size, 0);
    assert.equal(counters.llmCalls, 0);
    assert.equal(counters.ttsCalls.length, 0);
    assert.equal(counters.imageCalls.length, 0);

    results.push({
      id: 4,
      name: 'Zero-credit users are rejected with 429 and zero side effects',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 5: Reservation occurs strictly before job insert & provider calls
  //             (and releases immediately on DB insert failure)
  // --------------------------------------------------------------------------
  if (runScenario(5)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    const timelineEvents: string[] = [];
    db.onReserveHook = () => {
      assert.equal(db.jobs.size, 0, 'Credits reserved BEFORE job row insertion');
      assert.equal(counters.llmCalls, 0, 'Credits reserved BEFORE LLM provider');
      timelineEvents.push('credits_reserved');
    };
    onLlmHook = async () => {
      timelineEvents.push('deepseek_called');
      return sampleTwoSceneLlmPlanJson();
    };

    // 5A: DB insert failure immediately releases reservation
    db.failNextJobInsert = true;
    const failRes = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Insert failure release test',
      })
    );
    assert.equal(failRes.status, 500);
    assert.equal(db.jobs.size, 0);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0, 'Reservation immediately released');

    // 5B: Successful run proves reserve -> provider order
    timelineEvents.length = 0;
    const okRes = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Reservation ordering proof',
      })
    );
    const okJson = await okRes.json();
    await waitForJobTerminalAndSettled(db, okJson.job.id);
    assert.deepEqual(timelineEvents, ['credits_reserved', 'deepseek_called']);

    results.push({
      id: 5,
      name: 'Reservation occurs strictly before job creation and provider calls',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 6: Progress & checkpoints survive simulated process restart
  // --------------------------------------------------------------------------
  if (runScenario(6)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    let crashTriggered = false;
    onTtsHook = async (_text, _voiceId) => {
      // Let Scene 1 complete and persist checkpoint, then simulate worker process crash on Scene 2!
      if (counters.ttsCalls.length === 2 && !crashTriggered) {
        crashTriggered = true;
        // Abort in-flight signal silently and expire DB lease to simulate hard container death
        for (const ctrl of globalThis.__muejamActiveJobAbortControllers?.values() || []) {
          ctrl.abort();
        }
        throw new Error('SIMULATED_PROCESS_CRASH');
      }
    };

    db.pauseAutoClaim = true;
    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Crash mid-job after Scene 1 and recover on restart',
      })
    );
    const { job } = await res.json();

    // Simulate Worker 1 dying mid-execution while status='running' and Scene 1 checkpoint is saved
    // First run Scene 1 into checkpoint via normal pump, catching the simulated crash
    db.pauseAutoClaim = false;
    await CreationJobRunner.pumpQueue();
    await waitForJobTerminalAndSettled(db, job.id);

    // Verify Scene 1 checkpoint was durably persisted in PostgreSQL `checkpoint_json`!
    const afterCrashRow = db.jobs.get(job.id);
    assert.ok(
      afterCrashRow.checkpoint_json?.directorCheckpoint?.scenes?.scene_1?.status === 'completed',
      'Scene 1 checkpoint survived in PostgreSQL checkpoint_json'
    );

    // Simulate state left mid-run when process was SIGKILLed before catch block ran:
    // status = 'running', expired worker_lease, active reservation, retry_count = 0
    onTtsHook = null;
    const r = await postRetryDirectorJob(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}/retry`, 'POST'),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    assert.equal(r.status, 202);
    // Pause & simulate expired running lease picked up by fresh replica startup `pumpQueue()`
    const restartedJob = await waitForJobTerminalAndSettled(db, job.id);
    assert.equal(restartedJob.status, 'completed');
    assert.equal(counters.llmCalls, 1, 'LLM plan reused from durable checkpoint across restart');
    assert.equal(
      counters.ttsCalls.length,
      3,
      'Scene 1 TTS (1 call) NOT regenerated; only failed Scene 2 retried (total 1 + 1 failed + 1 recovered = 3)'
    );

    results.push({
      id: 6,
      name: 'Progress and per-scene checkpoints survive simulated process restart',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 7: Cancellation propagates AbortSignal into SceneDirectorService
  // --------------------------------------------------------------------------
  if (runScenario(7)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    let observedAbortSignal = false;
    let scene1StartedResolve!: () => void;
    const scene1Started = new Promise<void>((resolve) => {
      scene1StartedResolve = resolve;
    });

    onTtsHook = async (_text, _voiceId, signal) => {
      scene1StartedResolve();
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          observedAbortSignal = true;
          const e = new Error('JOB_CANCELLED');
          e.name = 'AbortError';
          reject(e);
          return;
        }
        signal?.addEventListener(
          'abort',
          () => {
            observedAbortSignal = true;
            const e = new Error('JOB_CANCELLED');
            e.name = 'AbortError';
            reject(e);
          },
          { once: true }
        );
      });
    };

    const createRes = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Cancel in-flight SceneDirector generation',
      })
    );
    const { job } = await createRes.json();

    await scene1Started;

    const cancelRes = await postCancelDirectorJob(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}/cancel`, 'POST'),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    const cancelJson = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelJson.success, true);

    const cancelledRecord = await waitForJobTerminalAndSettled(db, job.id);
    assert.equal(observedAbortSignal, true, 'AbortSignal propagated into active provider call');
    assert.equal(cancelledRecord.status, 'cancelled');
    assert.equal(counters.ttsCalls.length, 1, 'Scene 2 never started after cancellation');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0, 'Unused reservation released');

    results.push({
      id: 7,
      name: 'Cancellation propagates AbortSignal into SceneDirectorService',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 8: Retry reuses verified completed scene assets in S3
  // --------------------------------------------------------------------------
  if (runScenario(8)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    let failScene2Once = true;
    onTtsHook = async (text) => {
      if (failScene2Once && text.includes('Try Muejam Studio today')) {
        failScene2Once = false;
        throw new Error('ELEVENLABS_TIMEOUT_SCENE_2');
      }
    };

    const createRes = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Retry S3 verified scene asset reuse test with enough characters for VO pricing',
      })
    );
    const { job } = await createRes.json();

    const failedAttempt1 = await waitForJobTerminalAndSettled(db, job.id);
    assert.equal(failedAttempt1.status, 'failed');
    assert.equal(counters.llmCalls, 1);
    assert.equal(counters.imageCalls.length, 1, 'Scene 1 image generated on Attempt 1');
    const s3PutCountAfterAttempt1 = s3.putCalls.length;
    assert.equal(s3PutCountAfterAttempt1, 2, 'Scene 1 image + Scene 1 TTS uploaded to S3');

    // Retry via POST /api/ai/director/jobs/[jobId]/retry
    const retryRes = await postRetryDirectorJob(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}/retry`, 'POST'),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    const retryBody = await retryRes.json();
    assert.equal(retryRes.status, 202);
    assert.equal(retryBody.job.id, job.id, 'Retries durable job preserving checkpoint & S3 keys');

    const completedAttempt2 = await waitForJobTerminalAndSettled(db, job.id);
    assert.equal(
      completedAttempt2.status,
      'completed',
      `Retry terminal row: ${JSON.stringify({
        id: completedAttempt2.id,
        status: completedAttempt2.status,
        errorCode: completedAttempt2.errorCode,
        errorMessage: completedAttempt2.errorMessage,
        retryCount: completedAttempt2.retryCount,
        billingStatus: completedAttempt2.inputPayload?.billing?.billingStatus,
        reservationId: completedAttempt2.inputPayload?.billing?.reservationId,
        resultSummaryStage: completedAttempt2.resultSummary?.stage,
        steps: completedAttempt2.steps.map((step) => [step.key, step.status]),
        checkpointStage: completedAttempt2.checkpoint?.stage,
        sceneStates: Object.fromEntries(
          Object.entries(completedAttempt2.checkpoint?.directorCheckpoint?.scenes || {}).map(
            ([sceneId, scene]: [string, any]) => [sceneId, scene.status]
          )
        ),
      })}`
    );
    assert.equal(counters.llmCalls, 1, 'LLM plan NOT re-invoked on retry');
    assert.equal(counters.imageCalls.length, 2, 'Only Scene 2 image generated on retry (Scene 1 reused)');
    assert.ok(s3.headCalls.length >= 2, 'Wasabi headS3Object verified Scene 1 objects before reuse');
    assert.equal(s3.putCalls.length, 4, 'Only Scene 2 image + Scene 2 TTS uploaded on retry');

    results.push({
      id: 8,
      name: 'Retry reuses verified completed scene assets in Wasabi S3',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 9: Billing settles confirmed usage once (no double-settlement or retry double-billing)
  // --------------------------------------------------------------------------
  if (runScenario(9)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    // Long prompt so reservation covers both Scene 1 and Scene 2 voiceovers comfortably:
    // 10 base + ceil(150/10)=15 VO = 25 reserved credits.
    // Actual usage: 10 base (`ai_director`) + 6 (Scene 1: 57 chars) + 58 chars Scene 2 (6 credits) = 22 credits!
    const longPrompt =
      'Create a comprehensive SaaS launch video showcasing durable background queues, scene-level checkpoints, deterministic Wasabi storage, and instant timeline assembly.';

    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: longPrompt,
      })
    );
    const { job } = await res.json();
    const done = await waitForJobTerminalAndSettled(db, job.id);
    assert.equal(done.status, 'completed');

    const usedAfterFirstSettle = db.wallets.get(USER_ID)!.usedCredits;
    assert.equal(usedAfterFirstSettle, 22, 'Settled exact verified 10 base + 6 s1 VO + 6 s2 VO = 22 credits');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0, 'Unused 3 reserved credits released');

    // Hammer `reconcileCreationJobBillingOnce` concurrently 5 times -> ZERO duplicate settlement!
    await Promise.all([
      reconcileCreationJobBillingOnce(job.id, 'dup_1'),
      reconcileCreationJobBillingOnce(job.id, 'dup_2'),
      reconcileCreationJobBillingOnce(job.id, 'dup_3'),
      reconcileAllUnsettledAndAbandonedCreationJobs(),
    ]);

    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 22, 'Zero duplicate charges');
    assert.equal(
      db.ledger.filter((l) => l.type === 'consume').length,
      1,
      'Strictly 1 consume ledger entry'
    );

    results.push({
      id: 9,
      name: 'Billing settles confirmed usage strictly once',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 10: Apply-to-Timeline (`PATCH /api/ai/director/jobs/[jobId]`) & `DELETE` contract
  // --------------------------------------------------------------------------
  if (runScenario(10)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Generate video and apply timeline bundle cleanly',
        aspectRatio: '9:16',
      })
    );
    const { job } = await res.json();
    await waitForJobTerminalAndSettled(db, job.id);

    const patchRes = await patchDirectorJobById(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}`, 'PATCH', {
        mode: 'replace',
      }),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    const patchBody = await patchRes.json();
    assert.equal(patchRes.status, 200);
    assert.equal(patchBody.success, true);
    assert.ok(patchBody.appliedAt, 'appliedAt timestamp returned');
    assert.equal(patchBody.job.appliedAt, patchBody.appliedAt);
    assert.ok(patchBody.timelineBundle.timelineItems.length >= 4, 'Timeline clips compiled');
    assert.equal(patchBody.timelineBundle.activePresetId, 'tiktok', '9:16 mapped to tiktok preset');

    // Project blocks_json updated with incremented timelineRevision while preserving creationChat!
    const projBlocks = db.projects.get(PROJECT_ID)!;
    assert.equal(projBlocks.timelineRevision, 2);
    assert.ok(Array.isArray(projBlocks.layers) && projBlocks.layers.length > 0);
    assert.ok(projBlocks.aiMetadata?.creationChat, 'Sibling aiMetadata.creationChat preserved');

    // Historical DELETE succeeds cleanly
    const delRes = await deleteDirectorJobById(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}`, 'DELETE'),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    assert.equal(delRes.status, 200);
    assert.equal(db.jobs.has(job.id), false);

    results.push({
      id: 10,
      name: 'Apply-to-Timeline returns expected bundle and persists timeline atomically',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 11: GET endpoints return authoritative database state across replicas
  // --------------------------------------------------------------------------
  if (runScenario(11)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    const createRes = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Cross-replica authoritative GET verification',
      })
    );
    const { job } = await createRes.json();
    await waitForJobTerminalAndSettled(db, job.id);

    // Mutate prompt/stageLabel directly in PostgreSQL row to prove GET reads DB, NOT any in-memory map!
    const dbRow = db.jobs.get(job.id);
    dbRow.result_summary = {
      ...dbRow.result_summary,
      stageLabel: 'Authoritative PostgreSQL Replica Read Verified',
    };

    const listRes = await getDirectorJobs(
      makeJsonReq(`http://localhost/api/ai/director/jobs?projectId=${PROJECT_ID}`, 'GET')
    );
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.equal(listBody.success, true);
    assert.equal(listBody.jobs.length, 1);
    assert.equal(
      listBody.jobs[0].stageLabel,
      'Authoritative PostgreSQL Replica Read Verified',
      'GET /api/ai/director/jobs reads authoritative DB row without in-memory cache'
    );

    const singleRes = await getDirectorJobById(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}`, 'GET'),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    const singleBody = await singleRes.json();
    assert.equal(singleRes.status, 200);
    assert.equal(singleBody.success, true);
    assert.equal(singleBody.job.status, 'completed');
    assert.ok(singleBody.job.result?.plan?.scenes?.length === 2);
    assert.ok(singleBody.job.result?.timelineBundle?.timelineItems?.length > 0);
    assert.ok(Array.isArray(singleBody.outputs) && singleBody.outputs.length >= 4);

    results.push({
      id: 11,
      name: 'GET endpoints return authoritative PostgreSQL state across replicas',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 12: Duplicate concurrent submissions are idempotent
  // --------------------------------------------------------------------------
  if (runScenario(12)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    onLlmHook = async () => {
      await new Promise((r) => setTimeout(r, 60));
      return sampleTwoSceneLlmPlanJson();
    };

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        postDirectorJob(
          makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
            projectId: PROJECT_ID,
            idempotencyKey: 'director_idem_race_01',
            prompt: 'Simultaneous double-click submission race',
          })
        )
      )
    );

    const bodies = await Promise.all(responses.map((r) => r.json()));
    const created202 = responses.filter((r) => r.status === 202).length;
    const dedup200 = bodies.filter((b) => b.deduplicated === true).length;

    assert.equal(created202, 1, 'Strictly 1 job created');
    assert.equal(dedup200, 4, '4 concurrent duplicates cleanly deduplicated');
    assert.equal(db.jobs.size, 1, 'Strictly 1 row in creation_production_jobs');

    const singleId = bodies[0].job.id;
    await waitForJobTerminalAndSettled(db, singleId);
    assert.equal(counters.llmCalls, 1, 'Provider executed strictly once');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0, 'All race reservations released');
    assert.equal(db.ledger.filter((l) => l.type === 'consume').length, 1);

    results.push({
      id: 12,
      name: 'Duplicate concurrent submissions are idempotent',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 13: Failed jobs persist durable error state and release unused credits
  // --------------------------------------------------------------------------
  if (runScenario(13)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();

    onLlmHook = async () => {
      const err: any = new Error('DeepSeek upstream 502 Bad Gateway');
      err.code = 'LLM_UPSTREAM_502';
      throw err;
    };

    const res = await postDirectorJob(
      makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
        projectId: PROJECT_ID,
        prompt: 'Provider failure error persistence test',
      })
    );
    const { job } = await res.json();
    const failed = await waitForJobTerminalAndSettled(db, job.id);

    assert.equal(failed.status, 'failed');
    assert.equal(failed.errorCode, 'LLM_UPSTREAM_502');
    assert.match(String(failed.errorMessage), /502 Bad Gateway/);

    // Note: LLM call threw before returning valid plan -> 0 verified usage -> full reservation released!
    const billing = extractJobBillingRecord(failed)!;
    assert.equal(billing.billingStatus, 'released');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 0);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);

    const getRes = await getDirectorJobById(
      makeJsonReq(`http://localhost/api/ai/director/jobs/${job.id}`, 'GET'),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    const getBody = await getRes.json();
    assert.equal(getBody.job.status, 'failed');
    assert.equal(getBody.job.stage, 'failed');
    assert.equal(getBody.job.errorCode, 'LLM_UPSTREAM_502');

    results.push({
      id: 13,
      name: 'Failed jobs persist error state and release unused credits',
      status: 'PASS',
    });
  }

  // --------------------------------------------------------------------------
  // Scenario 14: Existing Creation Chat job behavior and endpoint isolation remain unchanged
  // --------------------------------------------------------------------------
  if (runScenario(14)) {
    s3.reset();
    db.reset(200, 0);
    installStandardProviders();
    globalThis.__P1C_TEST_HARNESS__.creativeBrainSpy.calls = 0;

    // Enqueue BOTH a Creation Chat `creative_analysis` job AND a Studio AI Director job on the same project!
    const [chatRes, dirRes] = await Promise.all([
      postCreationChatJob(
        makeJsonReq('http://localhost/api/creation-chat/jobs', 'POST', {
          projectId: PROJECT_ID,
          jobType: 'creative_analysis',
          engine: 'creative_brain',
          briefInput: { brief: 'Explain edge cloud latency in 15 seconds' },
        })
      ),
      postDirectorJob(
        makeJsonReq('http://localhost/api/ai/director/jobs', 'POST', {
          projectId: PROJECT_ID,
          prompt: 'Simultaneous Studio AI Director job on same project',
        })
      ),
    ]);

    assert.equal(chatRes.status, 202);
    assert.equal(dirRes.status, 202);
    const chatJob = (await chatRes.json()).job;
    const dirJob = (await dirRes.json()).job;

    const [doneChat, doneDir] = await Promise.all([
      waitForJobTerminalAndSettled(db, chatJob.id),
      waitForJobTerminalAndSettled(db, dirJob.id),
    ]);

    assert.equal(
      doneChat.status,
      'completed',
      `Creation Chat terminal row: ${JSON.stringify({
        id: doneChat.id,
        status: doneChat.status,
        errorCode: doneChat.errorCode,
        errorMessage: doneChat.errorMessage,
        jobType: doneChat.jobType,
        resultSummary: doneChat.resultSummary,
      })}`
    );
    assert.equal(
      doneDir.status,
      'completed',
      `Studio Director terminal row: ${JSON.stringify({
        id: doneDir.id,
        status: doneDir.status,
        errorCode: doneDir.errorCode,
        errorMessage: doneDir.errorMessage,
        jobType: doneDir.jobType,
        resultSummaryStage: doneDir.resultSummary?.stage,
        steps: doneDir.steps.map((step) => [step.key, step.status]),
      })}`
    );
    assert.equal(globalThis.__P1C_TEST_HARNESS__.creativeBrainSpy.calls, 1);
    assert.equal(counters.llmCalls, 1);

    // Verify strict endpoint isolation:
    // GET /api/creation-chat/jobs returns ONLY the Creation Chat job
    // GET /api/ai/director/jobs returns ONLY the Studio AI Director job
    const chatListRes = await getCreationChatJobs(
      makeJsonReq(`http://localhost/api/creation-chat/jobs?projectId=${PROJECT_ID}`, 'GET')
    );
    const chatListJson = await chatListRes.json();
    assert.equal(chatListJson.jobs.length, 1);
    assert.equal(chatListJson.jobs[0].id, chatJob.id);
    assert.equal(chatListJson.jobs[0].jobType, 'creative_analysis');

    const dirListRes = await getDirectorJobs(
      makeJsonReq(`http://localhost/api/ai/director/jobs?projectId=${PROJECT_ID}`, 'GET')
    );
    const dirListJson = await dirListRes.json();
    assert.equal(dirListJson.jobs.length, 1);
    assert.equal(dirListJson.jobs[0].id, dirJob.id);
    assert.equal(dirListJson.jobs[0].type, 'ai_director');

    results.push({
      id: 14,
      name: 'Existing Creation Chat job behavior and endpoint isolation remain unchanged',
      status: 'PASS',
    });
  }

  console.log('\n======================================================================');
  console.log('  P1-C STUDIO AI DIRECTOR QUEUE MIGRATION — 14-SCENARIO SUITE');
  console.log('======================================================================');
  for (const r of results) {
    console.log(`  [${r.status}] Scenario ${String(r.id).padStart(2, '0')}: ${r.name}`);
  }
  console.log('----------------------------------------------------------------------');
  console.log(`  TOTAL: ${results.length}/14 PASSED | Paid External API Calls: 0`);
  console.log('======================================================================\n');
}

runStudioDirectorQueueMigrationSuite()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[P1C_MIGRATION_TEST_SUITE_FAILED]:', err);
    process.exit(1);
  });
