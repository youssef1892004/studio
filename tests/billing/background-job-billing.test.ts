import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  setCreditsServiceOverridesForTests,
  settleCreditsStrict,
} from '@/server/credits/credits.service';
import { getPlanCreditsConfig } from '@/server/credits/credits.config';
import {
  calculateCreationJobRequiredCredits,
  extractJobBillingRecord,
  reconcileAllUnsettledAndAbandonedCreationJobs,
  reconcileCreationJobBillingOnce,
} from '@/server/credits/background-job-billing';
import {
  getCreationJobById,
  MAX_AUTO_CRASH_RECOVERIES,
  setCreationJobsSqlRunnerForTests,
} from '@/server/creation-chat/creation-jobs-db';
import { setProjectPersistenceSqlRunnerForTests } from '@/server/project/project-blocks-persistence';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import { AIGenerationWorker } from '@/server/ai/director/AIGenerationWorker';
import { createGenerationJob, getGenerationJobById } from '@/lib/director/ai-generation-jobs-db';
import { POST as postCreationChatJob } from '@/app/api/creation-chat/jobs/route';
import { POST as postRetryCreationChatJob } from '@/app/api/creation-chat/jobs/[jobId]/retry/route';
import { POST as postCancelCreationChatJob } from '@/app/api/creation-chat/jobs/[jobId]/cancel/route';
import { POST as postDirectorJob } from '@/app/api/ai/director/jobs/route';

declare const globalThis: typeof global & {
  __BILLING_TEST_HARNESS__: {
    testAuthState: { currentUserId: string; authorized: boolean };
    providerSpy: {
      creativeBrainPlanCalls: number;
      assetIntelligenceCalls: number;
      sceneDirectorCalls: number;
      onCreativeBrainPlan: ((...args: any[]) => Promise<any>) | null;
      onAssetIntelligence: ((...args: any[]) => Promise<any>) | null;
      onSceneDirector: ((...args: any[]) => Promise<any>) | null;
    };
  };
};

// ============================================================================
// Serialized In-Memory Transactional PostgreSQL Emulator for Billing & Jobs
// ============================================================================

interface WalletRow {
  userId: string;
  period: string;
  plan: string;
  monthlyCredits: number;
  usedCredits: number;
  reservedCredits: number;
}

interface ReservationRow {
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

interface LedgerRow {
  id: string;
  userId: string;
  operation: string;
  entryType: 'reserve' | 'consume' | 'release';
  credits: number;
  referenceId: string;
  metadata: any;
  createdAt: string;
}

interface JobDbRow {
  id: string;
  project_id: string;
  user_id: string;
  job_type: string;
  status: string;
  execution_mode: string;
  idempotency_key: string | null;
  current_step_key: string | null;
  progress_percent: number;
  steps_json: any;
  input_payload: any;
  checkpoint_json: any;
  result_summary: any;
  error_code: string | null;
  error_message: string | null;
  worker_id: string | null;
  worker_lease: string | null;
  retry_count: number;
  created_at: string;
  started_at: string | null;
  updated_at: string;
  completed_at: string | null;
}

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

class MockBillingAndJobsDb {
  public wallets = new Map<string, WalletRow>();
  public reservations = new Map<string, ReservationRow>();
  public ledger: LedgerRow[] = [];
  public jobs = new Map<string, JobDbRow>();
  public projects = new Map<string, Record<string, any>>();
  public failNextJobInsert = false;
  public onReserveHook: (() => void) | null = null;
  public hasAiGenerationJobsTable = false;

  private mutex: Promise<void> = Promise.resolve();

  public reset() {
    this.wallets.clear();
    this.reservations.clear();
    this.ledger = [];
    this.jobs.clear();
    this.projects.clear();
    this.failNextJobInsert = false;
    this.onReserveHook = null;
    this.hasAiGenerationJobsTable = false;
  }

  public seedUserWallet(userId: string, monthlyCredits: number, usedCredits = 0, reservedCredits = 0) {
    this.wallets.set(userId, {
      userId,
      period: '2026-12-01',
      plan: 'starter',
      monthlyCredits,
      usedCredits,
      reservedCredits,
    });
  }

  public seedProject(projectId: string, blocksJson: Record<string, any> = {}) {
    this.projects.set(projectId, JSON.parse(JSON.stringify(blocksJson)));
  }

  private runExclusive<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.mutex.then(fn, fn);
    this.mutex = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private decodeAllB64Literals(sql: string): string[] {
    const matches = [...sql.matchAll(/convert_from\(decode\('([^']*)',\s*'base64'\),\s*'UTF8'\)/g)];
    return matches.map((m) => Buffer.from(m[1], 'base64').toString('utf8'));
  }

  private extractUuids(sql: string): string[] {
    const matches = [...sql.matchAll(/'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'::uuid/gi)];
    return matches.map((m) => m[1]);
  }

  private rowToTuple(row: JobDbRow): any[] {
    return JOB_COLUMNS.map((c) => {
      const val = (row as any)[c];
      if (val !== null && typeof val === 'object') {
        return JSON.stringify(val);
      }
      return val;
    });
  }

  public executeCreditsSql = (sql: string): Promise<{ columns: string[]; rows: any[][] }> => {
    return this.runExclusive(async () => {
      // Simulate micro-yield inside DB lock to test true concurrency serialization
      await new Promise((r) => setImmediate(r));

      if (sql.includes('"Voice_Studio".reserve_credits')) {
        const uuids = this.extractUuids(sql);
        const userId = uuids[0];
        const refId = uuids.length > 1 ? uuids[1] : null;
        const decoded = this.decodeAllB64Literals(sql);
        const planName = decoded[0] || 'starter';
        const operation = decoded[1] || 'unknown';
        const numMatch = sql.match(/\),\s*(\d+),\s*convert_from/);
        const defaultMonthly = numMatch ? Number(numMatch[1]) : 100;
        const reqMatch = sql.match(/\),\s*(\d+),\s*(?:'[0-9a-f-]+'::uuid|NULL)\s*\)/i);
        const requestedCredits = reqMatch ? Number(reqMatch[1]) : 10;

        if (!this.wallets.has(userId)) {
          this.wallets.set(userId, {
            userId,
            period: '2026-12-01',
            plan: planName,
            monthlyCredits: defaultMonthly,
            usedCredits: 0,
            reservedCredits: 0,
          });
        }
        const wallet = this.wallets.get(userId)!;
        const effectiveTotal = wallet.usedCredits + wallet.reservedCredits;
        if (effectiveTotal + requestedCredits > wallet.monthlyCredits) {
          return {
            columns: ['result'],
            rows: [
              [
                JSON.stringify({
                  allowed: false,
                  reason: 'CREDITS_LIMIT_REACHED',
                  monthly_credits: wallet.monthlyCredits,
                  used_credits: wallet.usedCredits,
                  reserved_credits: wallet.reservedCredits,
                  remaining_credits: Math.max(0, wallet.monthlyCredits - effectiveTotal),
                }),
              ],
            ],
          };
        }

        wallet.reservedCredits += requestedCredits;
        const resId = crypto.randomUUID();
        const now = new Date();
        const expires = new Date(now.getTime() + 5 * 60_000);
        this.reservations.set(resId, {
          id: resId,
          userId,
          operation,
          reservedCredits: requestedCredits,
          status: 'reserved',
          referenceId: refId,
          createdAt: now.toISOString(),
          expiresAt: expires.toISOString(),
          settledAt: null,
        });
        this.ledger.push({
          id: crypto.randomUUID(),
          userId,
          operation,
          entryType: 'reserve',
          credits: requestedCredits,
          referenceId: resId,
          metadata: null,
          createdAt: now.toISOString(),
        });
        this.onReserveHook?.();

        return {
          columns: ['result'],
          rows: [
            [
              JSON.stringify({
                allowed: true,
                reason: 'ALLOWED',
                reservation_id: resId,
                monthly_credits: wallet.monthlyCredits,
                used_credits: wallet.usedCredits,
                reserved_credits: wallet.reservedCredits,
                remaining_credits: Math.max(0, wallet.monthlyCredits - (wallet.usedCredits + wallet.reservedCredits)),
                warning: (wallet.usedCredits + wallet.reservedCredits) / Math.max(1, wallet.monthlyCredits) >= 0.8,
              }),
            ],
          ],
        };
      }

      if (sql.includes('"Voice_Studio".settle_credits')) {
        const resId = this.extractUuids(sql)[0];
        const actualMatch = sql.match(/::uuid,\s*(\d+),/);
        const actualCredits = actualMatch ? Number(actualMatch[1]) : 0;
        const decoded = this.decodeAllB64Literals(sql);
        const metadata = decoded[0] ? JSON.parse(decoded[0]) : null;

        const res = this.reservations.get(resId);
        if (!res) {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'RESERVATION_NOT_FOUND' })]] };
        }
        if (res.status === 'settled') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: true, idempotent: true })]] };
        }
        if (res.status === 'released') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'RESERVATION_RELEASED' })]] };
        }

        res.status = 'settled';
        res.settledAt = new Date().toISOString();
        const wallet = this.wallets.get(res.userId);
        if (wallet) {
          wallet.reservedCredits = Math.max(0, wallet.reservedCredits - res.reservedCredits);
          wallet.usedCredits += actualCredits;
        }
        this.ledger.push({
          id: crypto.randomUUID(),
          userId: res.userId,
          operation: res.operation,
          entryType: 'consume',
          credits: actualCredits,
          referenceId: res.id,
          metadata,
          createdAt: new Date().toISOString(),
        });
        return { columns: ['result'], rows: [[JSON.stringify({ success: true })]] };
      }

      if (sql.includes('"Voice_Studio".release_credits')) {
        const resId = this.extractUuids(sql)[0];
        const decoded = this.decodeAllB64Literals(sql);
        const reason = decoded[0] || 'failed';

        const res = this.reservations.get(resId);
        if (!res) {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'RESERVATION_NOT_FOUND' })]] };
        }
        if (res.status === 'released') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: true, idempotent: true })]] };
        }
        if (res.status === 'settled') {
          return { columns: ['result'], rows: [[JSON.stringify({ success: false, reason: 'RESERVATION_SETTLED' })]] };
        }

        res.status = 'released';
        res.settledAt = new Date().toISOString();
        const wallet = this.wallets.get(res.userId);
        if (wallet) {
          wallet.reservedCredits = Math.max(0, wallet.reservedCredits - res.reservedCredits);
        }
        this.ledger.push({
          id: crypto.randomUUID(),
          userId: res.userId,
          operation: res.operation,
          entryType: 'release',
          credits: res.reservedCredits,
          referenceId: res.id,
          metadata: { reason },
          createdAt: new Date().toISOString(),
        });
        return { columns: ['result'], rows: [[JSON.stringify({ success: true })]] };
      }

      if (sql.includes('FROM "Voice_Studio"."credit_reservations"')) {
        const resId = this.extractUuids(sql)[0];
        const res = this.reservations.get(resId);
        if (!res) return { columns: [], rows: [] };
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
              res.id,
              res.userId,
              res.operation,
              String(res.reservedCredits),
              res.status,
              res.referenceId,
              res.createdAt,
              res.expiresAt,
              res.settledAt,
            ],
          ],
        };
      }

      if (sql.includes('UPDATE "Voice_Studio"."credit_reservations"')) {
        const resId = this.extractUuids(sql)[0];
        const minsMatch = sql.match(/\((\d+)\s*\|\|\s*' minutes'\)/);
        const mins = minsMatch ? Number(minsMatch[1]) : 15;
        const res = this.reservations.get(resId);
        if (!res || res.status !== 'reserved') return { columns: ['id'], rows: [] };
        const candidateExp = Date.now() + mins * 60_000;
        if (candidateExp > new Date(res.expiresAt).getTime()) {
          res.expiresAt = new Date(candidateExp).toISOString();
        }
        return { columns: ['id'], rows: [[res.id]] };
      }

      if (sql.includes('recover_stale_credit_reservations')) {
        let count = 0;
        const nowMs = Date.now();
        for (const res of this.reservations.values()) {
          if (res.status === 'reserved' && new Date(res.expiresAt).getTime() < nowMs) {
            res.status = 'released';
            res.settledAt = new Date().toISOString();
            const wallet = this.wallets.get(res.userId);
            if (wallet) {
              wallet.reservedCredits = Math.max(0, wallet.reservedCredits - res.reservedCredits);
            }
            this.ledger.push({
              id: crypto.randomUUID(),
              userId: res.userId,
              operation: res.operation,
              entryType: 'release',
              credits: res.reservedCredits,
              referenceId: res.id,
              metadata: { reason: 'stale_timeout' },
              createdAt: new Date().toISOString(),
            });
            count += 1;
          }
        }
        return { columns: ['recovered_count'], rows: [[String(count)]] };
      }

      throw new Error(`Unhandled credits SQL in mock: ${sql}`);
    });
  };

  public executeCreationJobsSql = (sql: string): Promise<{ columns: string[]; rows: any[][] }> => {
    return this.runExclusive(async () => {
      await new Promise((r) => setImmediate(r));

      if (sql.includes('to_regclass')) {
        return {
          columns: ['rel'],
          rows: [[this.hasAiGenerationJobsTable ? '"Voice_Studio".ai_generation_jobs' : null]],
        };
      }

      // 1. Advisory-locked INSERT createOrGetIdempotentCreationJob
      if (sql.includes('INSERT INTO "Voice_Studio"."creation_production_jobs"')) {
        if (this.failNextJobInsert) {
          this.failNextJobInsert = false;
          throw new Error('SIMULATED_POSTGRES_INSERT_FAILURE');
        }

        const uuids = this.extractUuids(sql);
        // uuids: [projUuid, projUuid, candidateJobId, projUuid, userUuid]
        const candidateId = uuids[2];
        const projectId = uuids[0];
        const userId = uuids[4];
        const decoded = this.decodeAllB64Literals(sql);
        // Order of sqlTextExpr / sqlJsonbExpr in createOrGetIdempotentCreationJob:
        // When idempotencyKey is provided:
        // [0] idem, [1] jobType, [2] idem, [3] jobType, [4] idem, [5] currentStepKey (if non-null), ...steps, inputPayload
        const hasIdem = sql.includes('(TRUE AND idempotency_key');
        const idemKey = hasIdem ? decoded[0] : null;
        const jobType = hasIdem ? decoded[1] : decoded[0];
        const inputPayload = JSON.parse(decoded[decoded.length - 1]);
        const steps = JSON.parse(decoded[decoded.length - 2]);
        const hasStepKey = !sql.includes('NULL,\n        0,');
        const currentStepKey = hasStepKey ? decoded[decoded.length - 3] : null;

        const existingMatch = Array.from(this.jobs.values())
          .filter(
            (j) =>
              j.project_id === projectId &&
              ((idemKey && j.idempotency_key === idemKey) ||
                (j.job_type === jobType && ['queued', 'running', 'cancel_requested'].includes(j.status)))
          )
          .sort((a, b) => {
            const aIdem = idemKey && a.idempotency_key === idemKey ? 0 : 1;
            const bIdem = idemKey && b.idempotency_key === idemKey ? 0 : 1;
            if (aIdem !== bIdem) return aIdem - bIdem;
            return b.created_at.localeCompare(a.created_at);
          })[0];

        if (existingMatch) {
          return {
            columns: [...JOB_COLUMNS, 'was_deduplicated'],
            rows: [[...this.rowToTuple(existingMatch), 't']],
          };
        }

        const now = new Date().toISOString();
        const newRow: JobDbRow = {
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
        this.jobs.set(newRow.id, newRow);
        return {
          columns: [...JOB_COLUMNS, 'was_deduplicated'],
          rows: [[...this.rowToTuple(newRow), 'f']],
        };
      }

      // 2. findExistingActiveOrIdempotentCreationJob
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

        const match = Array.from(this.jobs.values())
          .filter(
            (j) =>
              j.project_id === projectId &&
              ((idemKey && j.idempotency_key === idemKey) ||
                (j.job_type === jobType && ['queued', 'running', 'cancel_requested'].includes(j.status)))
          )[0];
        if (!match) return { columns: JOB_COLUMNS, rows: [] };
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(match)] };
      }

      // 3. listCreationJobsNeedingBillingReconciliation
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
        return {
          columns: JOB_COLUMNS,
          rows: matches.map((m) => this.rowToTuple(m)),
        };
      }

      // 4. isCreationJobCancellationRequested
      if (sql.includes('SELECT status') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
        const id = this.extractUuids(sql)[0];
        const j = this.jobs.get(id);
        if (!j) return { columns: ['status'], rows: [] };
        return { columns: ['status'], rows: [[j.status]] };
      }

      // 5. getCreationJobById / listCreationJobsForProject
      if (sql.trim().startsWith('SELECT') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
        const id = this.extractUuids(sql)[0];
        if (sql.includes('WHERE id =')) {
          const j = this.jobs.get(id);
          if (!j) return { columns: JOB_COLUMNS, rows: [] };
          return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
        }
        if (sql.includes('WHERE project_id =')) {
          const list = Array.from(this.jobs.values())
            .filter((j) => j.project_id === id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at));
          return { columns: JOB_COLUMNS, rows: list.map((j) => this.rowToTuple(j)) };
        }
      }

      // 6. failCrashAbandonedCreationJobs
      if (sql.includes('WITH abandoned AS')) {
        const nowMs = Date.now();
        const abandoned = Array.from(this.jobs.values()).filter((j) => {
          const leaseExpired = !j.worker_lease || new Date(j.worker_lease).getTime() < nowMs;
          if (!leaseExpired) return false;
          if (j.status === 'cancel_requested') return true;
          if (j.status === 'running' && j.retry_count >= MAX_AUTO_CRASH_RECOVERIES) return true;
          return false;
        });
        const updatedRows: any[][] = [];
        const nowIso = new Date().toISOString();
        for (const j of abandoned) {
          const wasCancelReq = j.status === 'cancel_requested';
          j.status = wasCancelReq ? 'cancelled' : 'failed';
          j.error_code = wasCancelReq ? 'CANCELLED' : 'WORKER_CRASH_ABANDONED';
          j.error_message = wasCancelReq
            ? 'Cancelled after worker lease expiry.'
            : 'Background worker crashed repeatedly and job was safely terminated.';
          j.worker_lease = null;
          j.completed_at = j.completed_at || nowIso;
          j.updated_at = nowIso;
          updatedRows.push(this.rowToTuple(j));
        }
        return { columns: JOB_COLUMNS, rows: updatedRows };
      }

      // 7. claimNextCreationJob
      if (sql.includes('WITH candidate AS')) {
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

      // 8. claimSpecificCreationJob
      if (
        sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"') &&
        sql.includes('SET status = \'running\'') &&
        sql.includes('WHERE id =')
      ) {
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
        j.status = 'running';
        j.worker_id = workerId;
        j.worker_lease = new Date(nowMs + 90_000).toISOString();
        j.started_at = j.started_at || new Date(nowMs).toISOString();
        j.updated_at = new Date(nowMs).toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // 9. renewCreationJobLease
      if (
        sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"') &&
        sql.includes('SET worker_lease = NOW()') &&
        sql.includes('RETURNING id;')
      ) {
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

      // 10. claimCreationJobBillingFinalization
      if (sql.includes("jsonb_build_object('finalizingUntil'")) {
        const jobId = this.extractUuids(sql)[0];
        const patchObj = JSON.parse(this.decodeAllB64Literals(sql)[0]);
        const j = this.jobs.get(jobId);
        if (!j || !['completed', 'failed', 'cancelled'].includes(j.status)) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
        const b = j.input_payload?.billing;
        if (!b?.reservationId) return { columns: JOB_COLUMNS, rows: [] };
        const nowMs = Date.now();
        const canClaim =
          b.billingStatus === 'reserved' ||
          (b.billingStatus === 'finalizing' &&
            (!b.finalizingUntil || new Date(b.finalizingUntil).getTime() < nowMs));
        if (!canClaim) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
        j.input_payload = {
          ...(j.input_payload || {}),
          billing: {
            ...b,
            ...patchObj,
            finalizingUntil: new Date(nowMs + 60_000).toISOString(),
          },
        };
        j.updated_at = new Date(nowMs).toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // 11. completeCreationJobBillingFinalization / updateCreationJobBillingPayload
      if (sql.includes("SET input_payload = jsonb_set(")) {
        const jobId = this.extractUuids(sql)[0];
        const decoded = this.decodeAllB64Literals(sql);
        const billingObj = JSON.parse(decoded[0]);
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        j.input_payload = {
          ...(j.input_payload || {}),
          billing: billingObj,
        };
        if (sql.includes('checkpoint_json =')) {
          j.checkpoint_json = decoded[1] ? JSON.parse(decoded[1]) : null;
        }
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // 12. requestCreationJobCancellation
      if (sql.includes("WHEN status = 'queued' THEN 'cancelled'")) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };
        const nowIso = new Date().toISOString();
        if (j.status === 'queued') {
          j.status = 'cancelled';
          j.completed_at = nowIso;
        } else if (j.status === 'running') {
          j.status = 'cancel_requested';
        }
        j.updated_at = nowIso;
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      // 13. prepareRetryCreationJob
      if (sql.includes('retry_count = retry_count + 1')) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j || !['failed', 'cancelled'].includes(j.status)) {
          return { columns: JOB_COLUMNS, rows: [] };
        }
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

      // 14. updateCreationJobProgress
      if (sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"')) {
        const jobId = this.extractUuids(sql)[0];
        const j = this.jobs.get(jobId);
        if (!j) return { columns: JOB_COLUMNS, rows: [] };

        const decoded = this.decodeAllB64Literals(sql);
        let dIdx = 0;

        const hasWorkerFence = sql.includes('AND worker_id =');
        const expectedWorker = hasWorkerFence ? decoded[decoded.length - 1] : null;
        if (hasWorkerFence) {
          if (j.worker_id !== expectedWorker || !['running', 'cancel_requested'].includes(j.status)) {
            return { columns: JOB_COLUMNS, rows: [] };
          }
        } else if (['completed', 'failed', 'cancelled'].includes(j.status)) {
          return { columns: JOB_COLUMNS, rows: [] };
        }

        if (sql.includes('status = convert_from')) {
          j.status = decoded[dIdx++];
          if (['completed', 'failed', 'cancelled'].includes(j.status)) {
            j.worker_lease = null;
          }
        }
        if (sql.includes('current_step_key = NULL')) {
          j.current_step_key = null;
        } else if (sql.includes('current_step_key = convert_from')) {
          j.current_step_key = decoded[dIdx++];
        }
        const pctMatch = sql.match(/progress_percent\s*=\s*([0-9.]+)/);
        if (pctMatch) {
          j.progress_percent = Number(pctMatch[1]);
        }
        if (sql.includes('steps_json = convert_from')) {
          j.steps_json = JSON.parse(decoded[dIdx++]);
        }
        if (sql.includes('checkpoint_json = NULL')) {
          j.checkpoint_json = null;
        } else if (sql.includes('checkpoint_json = convert_from')) {
          j.checkpoint_json = JSON.parse(decoded[dIdx++]);
        }
        if (sql.includes('result_summary = NULL')) {
          j.result_summary = null;
        } else if (sql.includes('result_summary = convert_from')) {
          j.result_summary = JSON.parse(decoded[dIdx++]);
        }
        if (sql.includes('error_code = NULL')) {
          j.error_code = null;
        } else if (sql.includes('error_code = convert_from')) {
          j.error_code = decoded[dIdx++];
        }
        if (sql.includes('error_message = NULL')) {
          j.error_message = null;
        } else if (sql.includes('error_message = convert_from')) {
          j.error_message = decoded[dIdx++];
        }
        if (sql.includes('completed_at = NULL')) {
          j.completed_at = null;
        } else if (sql.includes('completed_at = convert_from')) {
          j.completed_at = decoded[dIdx++];
        }
        j.updated_at = new Date().toISOString();
        return { columns: JOB_COLUMNS, rows: [this.rowToTuple(j)] };
      }

      throw new Error(`Unhandled creation_jobs SQL in mock: ${sql}`);
    });
  };

  public executeProjectBlocksSql = (sql: string): Promise<{ columns: string[]; rows: (string | null)[][] }> => {
    return this.runExclusive(async () => {
      const projId = this.extractUuids(sql)[0];
      if (!this.projects.has(projId)) {
        this.projects.set(projId, {});
      }
      const cur = this.projects.get(projId)!;

      if (sql.trim().startsWith('SELECT') && sql.includes('FROM "Voice_Studio"."projects"')) {
        const rev = Number(cur.timelineRevision ?? 0);
        return {
          columns: ['id', 'blocks_json', 'revision'],
          rows: [[projId, JSON.stringify(cur), String(rev)]],
        };
      }

      if (sql.includes('UPDATE "Voice_Studio"."projects"')) {
        const decoded = this.decodeAllB64Literals(sql);
        for (const raw of decoded) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              if ('creativeProductionPlan' in parsed || 'creationChat' in parsed || 'activeCreationEngine' in parsed) {
                cur.aiMetadata = { ...(cur.aiMetadata || {}), ...parsed };
              }
            } else if (Array.isArray(parsed)) {
              cur.aiDirectorJobs = parsed;
            }
          } catch {
            // ignore non-json literals
          }
        }
        return {
          columns: ['id', 'blocks_json', 'revision'],
          rows: [[projId, JSON.stringify(cur), String(cur.timelineRevision ?? 0)]],
        };
      }

      return { columns: [], rows: [] };
    });
  };
}

// ============================================================================
// Helpers
// ============================================================================

const db = new MockBillingAndJobsDb();
const { testAuthState, providerSpy } = globalThis.__BILLING_TEST_HARNESS__;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';

function installMocks() {
  setCreditsServiceOverridesForTests({
    sqlRunner: db.executeCreditsSql,
    getPlanConfig: async () => getPlanCreditsConfig('starter'),
    getWalletStatus: async (userId: string) => {
      const w = db.wallets.get(userId) || {
        userId,
        period: '2026-12-01',
        plan: 'starter',
        monthlyCredits: 100,
        usedCredits: 0,
        reservedCredits: 0,
      };
      const effective = w.usedCredits + w.reservedCredits;
      const remaining = Math.max(0, w.monthlyCredits - effective);
      return {
        allowed: remaining > 0 && effective < w.monthlyCredits,
        warning: effective / Math.max(1, w.monthlyCredits) >= 0.8,
        plan: { name: 'starter', displayName: 'Starter', monthlyCredits: w.monthlyCredits },
        wallet: {
          monthlyCredits: w.monthlyCredits,
          usedCredits: w.usedCredits,
          reservedCredits: w.reservedCredits,
          remainingCredits: remaining,
          percentageUsed: Math.min(100, Math.round((effective / Math.max(1, w.monthlyCredits)) * 100)),
        },
        period: {
          start: '2026-12-01T00:00:00.000Z',
          end: '2026-12-31T23:59:59.999Z',
          resetAt: '2027-01-01T00:00:00.000Z',
        },
      };
    },
  });
  setCreationJobsSqlRunnerForTests(db.executeCreationJobsSql);
  setProjectPersistenceSqlRunnerForTests(db.executeProjectBlocksSql);
}

function resetHarness(monthlyCredits = 100, usedCredits = 0) {
  db.reset();
  db.seedUserWallet(USER_ID, monthlyCredits, usedCredits, 0);
  db.seedProject(PROJECT_ID, {});
  testAuthState.currentUserId = USER_ID;
  testAuthState.authorized = true;
  providerSpy.creativeBrainPlanCalls = 0;
  providerSpy.assetIntelligenceCalls = 0;
  providerSpy.sceneDirectorCalls = 0;
  providerSpy.onCreativeBrainPlan = null;
  providerSpy.onAssetIntelligence = null;
  providerSpy.onSceneDirector = null;
}

function makeJsonRequest(url: string, body: Record<string, any>): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function waitForJobTerminal(jobId: string, timeoutMs = 4000): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await getCreationJobById(jobId);
    const b = extractJobBillingRecord(job);
    if (
      job &&
      ['completed', 'failed', 'cancelled'].includes(job.status) &&
      (!b || b.billingStatus === 'settled' || b.billingStatus === 'released')
    ) {
      return job;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for job ${jobId} to reach terminal + reconciled billing state`);
}

function sampleProductionPlan() {
  return {
    schemaVersion: '1.0.0',
    planId: 'plan_prod_test',
    title: 'Production Test Plan',
    logline: 'Clean enterprise architecture test',
    createdAt: new Date().toISOString(),
    language: 'ar',
    aspectRatio: '16:9',
    totalDurationSec: 20,
    requestedDurationSec: 20,
    creativeDirection: {
      overallCreativeConcept: 'Concept',
      colorStrategy: {
        contrastMode: 'dark',
        palette: {
          primary: '#0062A8',
          secondary: '#0EA5E9',
          accent: '#10B981',
          background: '#0B0F19',
        },
      },
      editingRhythm: {
        pacingProfile: 'measured_cinematic',
      },
    },
    scenes: [
      {
        sceneId: 's1',
        sceneNumber: 1,
        title: 'Scene 1',
        narrativeRole: 'hook',
        objective: 'Hook audience',
        visualConcept: 'Visual 1',
        durationSec: 10,
        // 30 chars -> 3 voiceover credits
        audioInstructions: {
          narration: { hasVoiceover: true, spokenScript: '123456789012345678901234567890' },
        },
      },
      {
        sceneId: 's2',
        sceneNumber: 2,
        title: 'Scene 2',
        narrativeRole: 'cta',
        objective: 'Closing CTA',
        visualConcept: 'Visual 2',
        durationSec: 10,
        // 40 chars -> 4 voiceover credits
        audioInstructions: {
          narration: { hasVoiceover: true, spokenScript: '1234567890123456789012345678901234567890' },
        },
      },
    ],
  };
}

// ============================================================================
// 12 Mandatory Phase 6 Regression Tests
// ============================================================================

async function runAllBillingRegressionTests() {
  installMocks();
  const results: Array<{ id: number; name: string; status: 'PASS' }> = [];

  // --------------------------------------------------------------------------
  // Test 1: Zero-credit user cannot enqueue a paid background job
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 100); // 0 remaining credits

    const resChat = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'creative_analysis',
        briefInput: { brief: 'Create a cloud launch promo video' },
      })
    );
    const chatJson = await resChat.json();
    assert.equal(resChat.status, 429);
    assert.equal(chatJson.error, 'CREDITS_LIMIT_REACHED');

    const resDirector = await postDirectorJob(
      makeJsonRequest('http://localhost/api/ai/director/jobs', {
        projectId: PROJECT_ID,
        prompt: 'Create a product promo video',
      })
    );
    const dirJson = await resDirector.json();
    assert.equal(resDirector.status, 429);
    assert.equal(dirJson.error, 'CREDITS_LIMIT_REACHED');

    assert.equal(db.jobs.size, 0, 'No creation job created for zero-credit user');
    assert.equal(db.reservations.size, 0, 'No reservation created for zero-credit user');
    assert.equal(providerSpy.creativeBrainPlanCalls, 0);
    assert.equal(providerSpy.sceneDirectorCalls, 0);
    results.push({ id: 1, name: 'Zero-credit user cannot enqueue a paid background job', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 2: Insufficient credits create no job and trigger no provider calls
  // --------------------------------------------------------------------------
  {
    // Plan requires 10 base + (3 + 4) voiceover = 17 credits; give user only 12 credits
    resetHarness(100, 88);
    const plan = sampleProductionPlan();
    const calc = calculateCreationJobRequiredCredits({
      jobType: 'video_production',
      engine: 'creative_brain',
      plan,
      generateVoiceover: true,
    });
    assert.equal(calc.totalRequiredCredits, 17);

    const res = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'video_production',
        engine: 'creative_brain',
        plan,
      })
    );
    const data = await res.json();
    assert.equal(res.status, 429);
    assert.equal(data.error, 'CREDITS_LIMIT_REACHED');
    assert.equal(data.requiredCredits, 17);
    assert.equal(db.jobs.size, 0);
    assert.equal(db.reservations.size, 0);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
    assert.equal(providerSpy.assetIntelligenceCalls, 0);
    results.push({ id: 2, name: 'Insufficient credits create no job and trigger no provider calls', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 3: Reservation succeeds before dispatch
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 0);
    const eventsOrder: string[] = [];
    db.onReserveHook = () => {
      assert.equal(db.jobs.size, 0, 'Reservation must occur before job row is inserted/dispatched');
      eventsOrder.push('reserved');
    };
    providerSpy.onCreativeBrainPlan = async () => {
      eventsOrder.push('provider_invoked');
      return {
        attempts: 1,
        validation: { valid: true, errors: [], warnings: [] },
        telemetry: { promptTokens: 200, completionTokens: 200, totalTokens: 400, providerCalls: 1 },
        plan: sampleProductionPlan(),
      };
    };

    const res = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'creative_analysis',
        briefInput: { brief: 'Explain quantum networking simply' },
      })
    );
    assert.equal(res.status, 202);
    const body = await res.json();
    const finished = await waitForJobTerminal(body.job.id);
    assert.equal(finished.status, 'completed');
    assert.deepEqual(eventsOrder, ['reserved', 'provider_invoked']);
    results.push({ id: 3, name: 'Reservation succeeds before dispatch', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 4: Job creation failure releases the reservation immediately
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 0);
    db.failNextJobInsert = true;

    const res = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'creative_analysis',
        briefInput: { brief: 'Simulate database insert failure after reserve' },
      })
    );
    assert.equal(res.status, 500);
    assert.equal(db.jobs.size, 0);
    assert.equal(db.reservations.size, 1);
    const onlyRes = Array.from(db.reservations.values())[0];
    assert.equal(onlyRes.status, 'released');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 0);
    assert.equal(providerSpy.creativeBrainPlanCalls, 0);
    results.push({ id: 4, name: 'Job creation failure releases the reservation', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 5: Successful completion settles exactly once using verified usage
  //         (and does NOT double-charge S3-cached voiceovers!)
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 0);
    const plan = sampleProductionPlan(); // Reserves 10 base + 3 (s1) + 4 (s2) = 17 credits

    providerSpy.onAssetIntelligence = async (inPlan: any) => ({
      compiledProject: {
        sourcePlanId: inPlan.planId,
        scenes: inPlan.scenes,
        totalDurationSec: 20,
        qualityGate: { passed: true, readyForDelivery: true, score: 98, failingSceneIds: [], unresolvedCriticalDefects: [] },
        audioAudit: { passed: true, voiceoverCoveragePercent: 100 },
      },
      resolutionReport: {
        planId: inPlan.planId,
        visualDecisions: [
          // 1 fresh FLUX image -> triggers 10 AI op credits
          { sceneNumber: 1, sceneId: 's1', requirementId: 'r1', decision: 'generated_image_to_s3', reusedFromS3: false },
        ],
        voiceoverResolutions: [
          // s1 fresh ElevenLabs (30 chars = 3 credits)
          { sceneNumber: 1, sceneId: 's1', hasVoiceover: true, status: 'resolved', spokenScript: inPlan.scenes[0].audioInstructions.narration.spokenScript, reusedFromS3: false },
          // s2 S3 cache hit -> 0 credits!
          { sceneNumber: 2, sceneId: 's2', hasVoiceover: true, status: 'resolved', spokenScript: inPlan.scenes[1].audioInstructions.narration.spokenScript, reusedFromS3: true },
        ],
        sfxResolutions: [],
        summary: { realVisualsBound: 1, voiceoversGenerated: 2, sfxBound: 0, warnings: [] },
        costAccounting: { vision: { calls: 1 } },
      },
      assetState: { resolvedVoiceovers: { s1: { url: 's3://vo1' }, s2: { url: 's3://vo2' } } },
    });

    const res = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'video_production',
        engine: 'creative_brain',
        plan,
      })
    );
    assert.equal(res.status, 202);
    const { job } = await res.json();
    const completed = await waitForJobTerminal(job.id);

    const billing = extractJobBillingRecord(completed)!;
    assert.equal(completed.status, 'completed');
    assert.ok(db.projects.get(PROJECT_ID)?.aiMetadata?.compiledCreativeProject, 'Output persisted before settlement');
    assert.equal(billing.reservedCredits, 17);
    assert.equal(billing.billingStatus, 'settled');
    assert.equal(billing.settledCredits, 13, '10 AI op + 3 fresh s1 VO (s2 cached = 0)');
    assert.equal(billing.unusedReleasedCredits, 4);

    const wallet = db.wallets.get(USER_ID)!;
    assert.equal(wallet.usedCredits, 13);
    assert.equal(wallet.reservedCredits, 0);
    assert.equal(wallet.monthlyCredits - wallet.usedCredits, 87);
    assert.equal(db.ledger.filter((l) => l.entryType === 'consume').length, 1);
    results.push({ id: 5, name: 'Successful completion settles exactly once with verified usage', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 6: Failure releases unused reservation & accounts for confirmed usage
  // --------------------------------------------------------------------------
  {
    // Part 6A: Failure BEFORE any provider call succeeds -> 0 used, 100% released
    resetHarness(100, 0);
    providerSpy.onCreativeBrainPlan = async () => {
      throw new Error('DEEPSEEK_UPSTREAM_503_BEFORE_COMPLETION');
    };
    const resA = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'creative_analysis',
        briefInput: { brief: 'Upstream fails immediately before tokens' },
      })
    );
    const jobA = (await resA.json()).job;
    const failedA = await waitForJobTerminal(jobA.id);
    const billA = extractJobBillingRecord(failedA)!;
    assert.equal(failedA.status, 'failed');
    assert.equal(billA.billingStatus, 'released');
    assert.equal(billA.settledCredits, 0);
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 0);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);

    // Part 6B: Failure AFTER Scene 1 voiceover already succeeded -> settles 3 credits, releases 14 unused credits!
    resetHarness(100, 0);
    const plan = sampleProductionPlan(); // 17 reserved
    providerSpy.onAssetIntelligence = async (inPlan: any, opts: any) => {
      await opts.onProgress?.({
        phase: 'visuals',
        completedCount: 1,
        totalCount: 2,
        progressPercent: 50,
        detailAr: 'مشهد 1',
        detailEn: 'Scene 1 done',
        checkpoint: {
          resolvedAssets: {},
          resolvedSceneBackdrops: {},
          resolvedVoiceovers: { s1: { url: 's3://vo_s1' } },
          resolvedSfx: {},
          processedSceneNumbers: [1],
          visualDecisions: [],
          sfxResolutions: [],
          voiceoverResolutions: [
            {
              sceneNumber: 1,
              sceneId: 's1',
              hasVoiceover: true,
              status: 'resolved',
              spokenScript: inPlan.scenes[0].audioInstructions.narration.spokenScript,
              reusedFromS3: false,
            },
          ],
          usedStockIds: [],
          usedSfxIds: [],
        },
      });
      throw new Error('SCENE_2_PROVIDER_CRASH');
    };

    const resB = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'video_production',
        engine: 'creative_brain',
        plan,
      })
    );
    const jobB = (await resB.json()).job;
    const failedB = await waitForJobTerminal(jobB.id);
    const billB = extractJobBillingRecord(failedB)!;
    assert.equal(failedB.status, 'failed');
    assert.equal(billB.billingStatus, 'settled');
    assert.equal(billB.settledCredits, 3, 'Charged strictly for Scene 1 fresh voiceover');
    assert.equal(billB.unusedReleasedCredits, 14, 'Released remaining 14 unused credits');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 3);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
    results.push({ id: 6, name: 'Failure releases unused reservation and accounts for confirmed usage', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 7: Cancellation releases unused reservation & accounts for incurred usage
  // --------------------------------------------------------------------------
  {
    // Part 7A: Cancel an active running job mid-execution after Scene 1 FLUX image succeeded
    resetHarness(100, 0);
    const plan = sampleProductionPlan(); // 17 reserved
    providerSpy.onAssetIntelligence = async (_inPlan: any, opts: any) => {
      await opts.onProgress?.({
        phase: 'visuals',
        completedCount: 1,
        totalCount: 2,
        progressPercent: 50,
        detailAr: 'مشهد 1',
        detailEn: 'Scene 1 visual generated',
        checkpoint: {
          resolvedAssets: {},
          resolvedSceneBackdrops: {},
          resolvedVoiceovers: {},
          resolvedSfx: {},
          processedSceneNumbers: [1],
          visualDecisions: [
            { sceneNumber: 1, sceneId: 's1', requirementId: 'r1', decision: 'generated_image_to_s3', reusedFromS3: false },
          ],
          sfxResolutions: [],
          voiceoverResolutions: [],
          usedStockIds: [],
          usedSfxIds: [],
        },
      });
      // Wait until cancellation signal fires
      await new Promise<void>((_, reject) => {
        if (opts.signal?.aborted) return reject(new Error('JOB_CANCELLED'));
        opts.signal?.addEventListener('abort', () => reject(new Error('JOB_CANCELLED')), { once: true });
      });
    };

    const res = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'video_production',
        engine: 'creative_brain',
        plan,
      })
    );
    const { job } = await res.json();
    await new Promise((r) => setTimeout(r, 60));

    const cancelRes = await postCancelCreationChatJob(
      makeJsonRequest(`http://localhost/api/creation-chat/jobs/${job.id}/cancel`, {}),
      { params: Promise.resolve({ jobId: job.id }) }
    );
    assert.equal(cancelRes.status, 200);

    const cancelledJob = await waitForJobTerminal(job.id);
    const bill = extractJobBillingRecord(cancelledJob)!;
    assert.equal(cancelledJob.status, 'cancelled');
    assert.equal(bill.settledCredits, 10, '10 credits settled for Scene 1 FLUX generation before cancel');
    assert.equal(bill.unusedReleasedCredits, 7, '7 unused voiceover credits released on cancel');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 10);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);

    // Part 7B: Cancel a queued job before any worker claims it -> 0 used, 100% released
    resetHarness(100, 0);
    const queuedId = crypto.randomUUID();
    const manualRes = await db.executeCreditsSql(
      `SELECT "Voice_Studio".reserve_credits('${USER_ID}'::uuid, '2026-12-01'::date, convert_from(decode('${Buffer.from('starter').toString('base64')}', 'base64'), 'UTF8'), 100, convert_from(decode('${Buffer.from('creative_analysis').toString('base64')}', 'base64'), 'UTF8'), 10, '${queuedId}'::uuid) AS result;`
    );
    const qResId = JSON.parse(manualRes.rows[0][0]).reservation_id;
    const nowIso = new Date().toISOString();
    db.jobs.set(queuedId, {
      id: queuedId,
      project_id: PROJECT_ID,
      user_id: USER_ID,
      job_type: 'creative_analysis',
      status: 'queued',
      execution_mode: 'server_worker',
      idempotency_key: null,
      current_step_key: 'understanding_brief',
      progress_percent: 0,
      steps_json: [],
      input_payload: {
        engine: 'creative_brain',
        billing: {
          version: '1.0',
          operation: 'creative_analysis',
          reservationId: qResId,
          reservedCredits: 10,
          billingStatus: 'reserved',
          attemptNumber: 0,
          reservedAt: nowIso,
          breakdown: {
            operation: 'creative_analysis',
            baseOperationCredits: 10,
            estimatedVoiceoverCredits: 0,
            estimatedVoiceoverChars: 0,
            sceneCount: 0,
            totalRequiredCredits: 10,
          },
          history: [],
        },
      },
      checkpoint_json: null,
      result_summary: null,
      error_code: null,
      error_message: null,
      worker_id: null,
      worker_lease: null,
      retry_count: 0,
      created_at: nowIso,
      started_at: null,
      updated_at: nowIso,
      completed_at: null,
    });

    await CreationJobRunner.cancelJob(queuedId);
    const afterQueuedCancel = await getCreationJobById(queuedId);
    assert.equal(afterQueuedCancel?.status, 'cancelled');
    assert.equal(extractJobBillingRecord(afterQueuedCancel)?.billingStatus, 'released');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 0);
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
    results.push({ id: 7, name: 'Cancellation releases unused reservation and accounts for incurred usage', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 8: Duplicate completion / concurrent settlement does not double-settle
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 0);
    providerSpy.onCreativeBrainPlan = async () => ({
      attempts: 1,
      validation: { valid: true, errors: [], warnings: [] },
      telemetry: { promptTokens: 300, completionTokens: 250, totalTokens: 550, providerCalls: 1 },
      plan: sampleProductionPlan(),
    });

    const res = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'creative_analysis',
        briefInput: { brief: 'Test duplicate settlement idempotency' },
      })
    );
    const { job } = await res.json();
    const completed = await waitForJobTerminal(job.id);
    const resId = extractJobBillingRecord(completed)!.reservationId;

    // Hammer concurrent duplicate reconciliations AND direct settleCreditsStrict calls
    await Promise.all([
      reconcileCreationJobBillingOnce(job.id, 'dup_1'),
      reconcileCreationJobBillingOnce(job.id, 'dup_2'),
      reconcileCreationJobBillingOnce(job.id, 'dup_3'),
      settleCreditsStrict(resId, 10, { duplicateAttempt: true }),
      settleCreditsStrict(resId, 10, { duplicateAttempt: true }),
    ]);

    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 10, 'Charged strictly once (10 credits)');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
    assert.equal(db.ledger.filter((l) => l.entryType === 'consume').length, 1);
    results.push({ id: 8, name: 'Duplicate completion does not double-settle', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 9: Retry does not duplicate or reuse invalid (released/settled) reservations
  // --------------------------------------------------------------------------
  {
    resetHarness(30, 0); // User has 30 credits total
    const plan = sampleProductionPlan(); // Attempt 1 reserves 17 credits (10 op + 3 s1 VO + 4 s2 VO)
    let callCount = 0;

    providerSpy.onAssetIntelligence = async (inPlan: any, opts: any) => {
      callCount += 1;
      if (callCount === 1) {
        // Attempt 1 synthesizes s1 VO (3 credits), then fails on s2!
        await opts.onProgress?.({
          phase: 'visuals',
          completedCount: 1,
          totalCount: 2,
          progressPercent: 50,
          detailAr: 'مشهد 1',
          detailEn: 'Scene 1 VO done',
          checkpoint: {
            resolvedAssets: {},
            resolvedSceneBackdrops: {},
            resolvedVoiceovers: { s1: { url: 's3://vo_s1' } },
            resolvedSfx: {},
            processedSceneNumbers: [1],
            visualDecisions: [],
            sfxResolutions: [],
            voiceoverResolutions: [
              {
                sceneNumber: 1,
                sceneId: 's1',
                hasVoiceover: true,
                status: 'resolved',
                spokenScript: inPlan.scenes[0].audioInstructions.narration.spokenScript,
                reusedFromS3: false,
              },
            ],
            usedStockIds: [],
            usedSfxIds: [],
          },
        });
        throw new Error('TRANSIENT_S2_ERROR');
      }

      // Attempt 2 resumes from checkpoint: s1 VO reused, s2 VO freshly generated (4 credits) + 1 FLUX image (10 credits)
      return {
        compiledProject: {
          sourcePlanId: inPlan.planId,
          scenes: inPlan.scenes,
          totalDurationSec: 20,
          qualityGate: { passed: true, readyForDelivery: true, score: 96, failingSceneIds: [], unresolvedCriticalDefects: [] },
          audioAudit: { passed: true, voiceoverCoveragePercent: 100 },
        },
        resolutionReport: {
          planId: inPlan.planId,
          visualDecisions: [
            { sceneNumber: 2, sceneId: 's2', requirementId: 'r2', decision: 'generated_image_to_s3', reusedFromS3: false },
          ],
          voiceoverResolutions: [
            ...(opts.resumeCheckpoint?.voiceoverResolutions || []),
            {
              sceneNumber: 2,
              sceneId: 's2',
              hasVoiceover: true,
              status: 'resolved',
              spokenScript: inPlan.scenes[1].audioInstructions.narration.spokenScript,
              reusedFromS3: false,
            },
          ],
          sfxResolutions: [],
          summary: { realVisualsBound: 1, voiceoversGenerated: 2, sfxBound: 0, warnings: [] },
          costAccounting: { vision: { calls: 0 } },
        },
        assetState: { resolvedVoiceovers: { s1: { url: 's3://vo_s1' }, s2: { url: 's3://vo_s2' } } },
      };
    };

    const res1 = await postCreationChatJob(
      makeJsonRequest('http://localhost/api/creation-chat/jobs', {
        projectId: PROJECT_ID,
        jobType: 'video_production',
        engine: 'creative_brain',
        plan,
      })
    );
    const job1 = (await res1.json()).job;
    const failed1 = await waitForJobTerminal(job1.id);
    const bill1 = extractJobBillingRecord(failed1)!;
    const firstReservationId = bill1.reservationId;

    assert.equal(failed1.status, 'failed');
    assert.equal(bill1.settledCredits, 3, 'Attempt 1 settled 3 credits for s1 VO');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 3);

    // Retry via POST /api/creation-chat/jobs/[jobId]/retry
    // Remaining needed: 10 base op + 4 (s2 VO only; s1 already billed!) = 14 credits
    const retryRes = await postRetryCreationChatJob(
      makeJsonRequest(`http://localhost/api/creation-chat/jobs/${job1.id}/retry`, {}),
      { params: Promise.resolve({ jobId: job1.id }) }
    );
    assert.equal(retryRes.status, 202);

    const completed2 = await waitForJobTerminal(job1.id);
    const bill2 = extractJobBillingRecord(completed2)!;

    assert.equal(completed2.status, 'completed');
    assert.notEqual(bill2.reservationId, firstReservationId, 'Retry MUST NOT reuse settled/released reservation');
    assert.equal(bill2.reservedCredits, 14, 'Retry reserved strictly remaining uncompleted work (10 + 4)');
    assert.equal(bill2.settledCredits, 14, 'Attempt 2 charged only 10 op + 4 s2 VO (s1 NOT double-billed!)');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 17, 'Total across Attempt 1 (3) + Attempt 2 (14) = exact 17');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0);
    results.push({ id: 9, name: 'Retry does not duplicate or reuse invalid reservations', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 10: Process restart or abandoned job triggers safe reservation reconciliation
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 0);
    const abandonedJobId = crypto.randomUUID();
    const crashedCompletedJobId = crypto.randomUUID();

    // Reserve 10 credits for crash-abandoned running job & 10 credits for completed-but-unsettled job
    const r1 = await db.executeCreditsSql(
      `SELECT "Voice_Studio".reserve_credits('${USER_ID}'::uuid, '2026-12-01'::date, convert_from(decode('${Buffer.from('starter').toString('base64')}', 'base64'), 'UTF8'), 100, convert_from(decode('${Buffer.from('creative_analysis').toString('base64')}', 'base64'), 'UTF8'), 10, '${abandonedJobId}'::uuid) AS result;`
    );
    const r2 = await db.executeCreditsSql(
      `SELECT "Voice_Studio".reserve_credits('${USER_ID}'::uuid, '2026-12-01'::date, convert_from(decode('${Buffer.from('starter').toString('base64')}', 'base64'), 'base64'), 'UTF8'), 100, convert_from(decode('${Buffer.from('creative_analysis').toString('base64')}', 'base64'), 'UTF8'), 10, '${crashedCompletedJobId}'::uuid) AS result;`.replace(
        "decode('c3RhcnRlcg==', 'base64'), 'base64')",
        "decode('c3RhcnRlcg==', 'base64')"
      )
    );
    const resIdAbandoned = JSON.parse(r1.rows[0][0]).reservation_id;
    const resIdUnsettledCompleted = JSON.parse(r2.rows[0][0]).reservation_id;
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 20);

    const pastLease = new Date(Date.now() - 120_000).toISOString();
    const nowIso = new Date().toISOString();

    // Job 1: crashed repeatedly (`retry_count === MAX_AUTO_CRASH_RECOVERIES`) with expired lease, 0 provider calls
    db.jobs.set(abandonedJobId, {
      id: abandonedJobId,
      project_id: PROJECT_ID,
      user_id: USER_ID,
      job_type: 'creative_analysis',
      status: 'running',
      execution_mode: 'server_worker',
      idempotency_key: null,
      current_step_key: 'understanding_brief',
      progress_percent: 20,
      steps_json: [],
      input_payload: {
        engine: 'creative_brain',
        billing: {
          version: '1.0',
          operation: 'creative_analysis',
          reservationId: resIdAbandoned,
          reservedCredits: 10,
          billingStatus: 'reserved',
          attemptNumber: MAX_AUTO_CRASH_RECOVERIES,
          reservedAt: nowIso,
          breakdown: {
            operation: 'creative_analysis',
            baseOperationCredits: 10,
            estimatedVoiceoverCredits: 0,
            estimatedVoiceoverChars: 0,
            sceneCount: 0,
            totalRequiredCredits: 10,
          },
          history: [],
        },
      },
      checkpoint_json: null,
      result_summary: null,
      error_code: null,
      error_message: null,
      worker_id: 'dead_worker_1',
      worker_lease: pastLease,
      retry_count: MAX_AUTO_CRASH_RECOVERIES,
      created_at: nowIso,
      started_at: nowIso,
      updated_at: nowIso,
      completed_at: null,
    });

    // Job 2: persisted `status = 'completed'` with 1 DeepSeek call right before container restart (prior to settlement)
    db.jobs.set(crashedCompletedJobId, {
      id: crashedCompletedJobId,
      project_id: PROJECT_ID,
      user_id: USER_ID,
      job_type: 'creative_analysis',
      status: 'completed',
      execution_mode: 'server_worker',
      idempotency_key: null,
      current_step_key: 'designing_storyboard',
      progress_percent: 100,
      steps_json: [],
      input_payload: {
        engine: 'creative_brain',
        billing: {
          version: '1.0',
          operation: 'creative_analysis',
          reservationId: resIdUnsettledCompleted,
          reservedCredits: 10,
          billingStatus: 'reserved',
          attemptNumber: 0,
          reservedAt: nowIso,
          breakdown: {
            operation: 'creative_analysis',
            baseOperationCredits: 10,
            estimatedVoiceoverCredits: 0,
            estimatedVoiceoverChars: 0,
            sceneCount: 0,
            totalRequiredCredits: 10,
          },
          history: [],
        },
      },
      checkpoint_json: null,
      result_summary: {
        engine: 'creative_brain',
        planId: 'plan_recovered',
        usedPlanCache: false,
        costAccounting: { deepseek: { calls: 1, planCacheHit: false } },
      },
      error_code: null,
      error_message: null,
      worker_id: 'dead_worker_2',
      worker_lease: null,
      retry_count: 0,
      created_at: nowIso,
      started_at: nowIso,
      updated_at: nowIso,
      completed_at: nowIso,
    });

    const sweep = await reconcileAllUnsettledAndAbandonedCreationJobs();
    assert.equal(sweep.abandonedJobsFailed, 1);
    assert.equal(sweep.reservationsReconciled, 2);

    const jobAb = await getCreationJobById(abandonedJobId);
    const jobComp = await getCreationJobById(crashedCompletedJobId);
    assert.equal(jobAb?.status, 'failed');
    assert.equal(jobAb?.errorCode, 'WORKER_CRASH_ABANDONED');
    assert.equal(extractJobBillingRecord(jobAb)?.billingStatus, 'released');
    assert.equal(extractJobBillingRecord(jobComp)?.billingStatus, 'settled');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0, 'Zero permanently locked credits after restart');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 10, 'Completed job settled; abandoned 0-call job released');
    results.push({ id: 10, name: 'Process restart or abandoned job triggers safe reservation reconciliation', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 11: AIGenerationWorker cannot bypass the persisted reservation requirement
  // --------------------------------------------------------------------------
  {
    resetHarness(500, 0); // Funded user with 500 credits, `ai_generation_jobs` table absent in prod

    // 11A: Route-level fail-closed 503 with retryable flag and ZERO credit lock or provider execution
    const routeRes = await postDirectorJob(
      makeJsonRequest('http://localhost/api/ai/director/jobs', {
        projectId: PROJECT_ID,
        prompt: 'Attempt paid AI Director run without durable billing table',
      })
    );
    const routeBody = await routeRes.json();
    assert.equal(routeRes.status, 503);
    assert.equal(routeBody.code, 'BILLING_PERSISTENCE_UNAVAILABLE');
    assert.equal(routeBody.retryable, true);
    assert.equal(db.reservations.size, 0, 'Zero reservations locked when Director persistence is unsafe');
    assert.equal(providerSpy.sceneDirectorCalls, 0);

    // 11B: Direct worker invocation (`AIGenerationWorker.processJob`) with inMemoryJobsCache job
    const injectedMemJob = await createGenerationJob({
      projectId: PROJECT_ID,
      userId: USER_ID,
      prompt: 'Bypass route and call processJob directly from memory',
      configuration: {
        targetDuration: 30,
        aspectRatio: '16:9',
        stylePreset: 'cinematic',
      },
    });
    await AIGenerationWorker.processJob(injectedMemJob.id);

    const afterDirect = await getGenerationJobById(injectedMemJob.id);
    assert.equal(afterDirect?.status, 'failed');
    assert.equal(afterDirect?.errorCode, 'BILLING_PERSISTENCE_UNAVAILABLE');
    assert.equal(providerSpy.sceneDirectorCalls, 0, 'AIGenerationWorker MUST NOT invoke SceneDirectorService without authoritative reservation');
    results.push({ id: 11, name: 'AIGenerationWorker cannot bypass the persisted reservation requirement', status: 'PASS' });
  }

  // --------------------------------------------------------------------------
  // Test 12: Concurrent requests cannot reserve or settle the same job twice
  // --------------------------------------------------------------------------
  {
    resetHarness(100, 0);
    providerSpy.onCreativeBrainPlan = async () => {
      await new Promise((r) => setTimeout(r, 80));
      return {
        attempts: 1,
        validation: { valid: true, errors: [], warnings: [] },
        telemetry: { promptTokens: 400, completionTokens: 300, totalTokens: 700, providerCalls: 1 },
        plan: sampleProductionPlan(),
      };
    };

    // Fire 6 simultaneous POST requests with the same idempotencyKey / project active jobType
    const concurrentResponses = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        postCreationChatJob(
          makeJsonRequest('http://localhost/api/creation-chat/jobs', {
            projectId: PROJECT_ID,
            jobType: 'creative_analysis',
            idempotencyKey: 'idem_concurrent_race_test',
            briefInput: { brief: `Concurrent submission race test (${idx})` },
          })
        )
      )
    );

    const payloads = await Promise.all(concurrentResponses.map((r) => r.json()));
    for (const r of concurrentResponses) {
      assert.ok(r.status === 202 || r.status === 200, `Unexpected status ${r.status}`);
    }
    const createdCount = concurrentResponses.filter((r) => r.status === 202).length;
    const dedupCount = payloads.filter((p) => p.deduplicated === true).length;
    assert.equal(createdCount, 1, 'Exactly 1 winner creates the job');
    assert.equal(dedupCount, 5, 'Remaining 5 concurrent requests deduplicate cleanly');
    assert.equal(db.jobs.size, 1, 'Only 1 job row exists in DB');

    const singleJobId = payloads[0].job.id;
    const finished = await waitForJobTerminal(singleJobId);
    assert.equal(finished.status, 'completed');
    assert.equal(providerSpy.creativeBrainPlanCalls, 1, 'Paid LLM provider called strictly once');
    assert.equal(db.wallets.get(USER_ID)!.usedCredits, 10, 'Wallet charged strictly once (10 credits)');
    assert.equal(db.wallets.get(USER_ID)!.reservedCredits, 0, 'All duplicate provisional reservations released');
    assert.equal(db.ledger.filter((l) => l.entryType === 'consume').length, 1);
    results.push({ id: 12, name: 'Concurrent requests cannot reserve or settle the same job twice', status: 'PASS' });
  }

  console.log('\n================================================================');
  console.log('P0 BACKGROUND AI BILLING ENFORCEMENT — MOCKED REGRESSION SUITE');
  console.log('================================================================');
  for (const r of results) {
    console.log(`  [${r.status}] Scenario ${String(r.id).padStart(2, '0')}: ${r.name}`);
  }
  console.log('----------------------------------------------------------------');
  console.log(`  TOTAL: ${results.length}/12 PASSED | Paid External API Calls: 0`);
  console.log('================================================================\n');
}

runAllBillingRegressionTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[BILLING_TEST_SUITE_FAILED]:', err);
    process.exit(1);
  });
