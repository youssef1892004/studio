import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  WalletUnavailableError,
  getCreditHistory,
  getUserWalletStatus,
  releaseCreditsStrict,
  reserveCredits,
  settleCreditsStrict,
} from '@/server/credits/credits.service';
import type {
  AccountBalanceSnapshot,
  AccountLedgerEntry,
  ProjectAddedJobItem,
  ProjectCardSummary,
  ProjectFolder,
  ProjectFolderScope,
  ProjectMetadataRecord,
  ToolJob,
  ToolStorageBackend,
} from '@/lib/tools/types';

export { WalletUnavailableError };

interface PersistedToolsState {
  jobs: ToolJob[];
  projectItems: ProjectAddedJobItem[];
  folders: ProjectFolder[];
  projectMeta: Record<string, ProjectMetadataRecord>;
}

interface PersistedDevLedgerState {
  ledger: AccountLedgerEntry[];
  balances: Record<string, { monthlyLimit: number; usedCredits: number }>;
}

const DEFAULT_DEV_MONTHLY_LIMIT = 1000;
const STORE_DIR = path.resolve(process.cwd(), '.studio-local-assets');
const JOBS_STORE_FILE = path.join(STORE_DIR, 'tools-jobs-ledger.json');
const DEV_LEDGER_FILE = path.join(STORE_DIR, 'tools-dev-ledger.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Dev ledger is NEVER allowed in production and requires explicit opt-in via
 * `TOOLS_ALLOW_DEV_LEDGER=true` in non-production environments.
 */
export function isDevLedgerEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.TOOLS_ALLOW_DEV_LEDGER === 'true'
  );
}

export function assertValidAccountUserId(userId: string): string {
  const clean = String(userId || '').trim();
  if (!UUID_RE.test(clean)) {
    throw new WalletUnavailableError(
      'wallet unavailable: a real authenticated account userId (UUID) is required.'
    );
  }
  return clean;
}

function hasHasuraConfig(): boolean {
  return Boolean(
    process.env.HASURA_ADMIN_SECRET?.trim() &&
      (process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '').trim()
  );
}

function readJobsState(): PersistedToolsState {
  try {
    if (!fs.existsSync(JOBS_STORE_FILE)) {
      return { jobs: [], projectItems: [], folders: [], projectMeta: {} };
    }
    const raw = fs.readFileSync(JOBS_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedToolsState>;
    return {
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      projectItems: Array.isArray(parsed.projectItems) ? parsed.projectItems : [],
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      projectMeta:
        parsed.projectMeta && typeof parsed.projectMeta === 'object' ? parsed.projectMeta : {},
    };
  } catch {
    return { jobs: [], projectItems: [], folders: [], projectMeta: {} };
  }
}

function writeJobsState(state: PersistedToolsState): void {
  fs.mkdirSync(STORE_DIR, { recursive: true });
  const tmp = `${JOBS_STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, JOBS_STORE_FILE);
}

function readDevLedgerState(): PersistedDevLedgerState {
  if (!isDevLedgerEnabled()) {
    throw new WalletUnavailableError('wallet unavailable: dev ledger is disabled.');
  }
  try {
    if (!fs.existsSync(DEV_LEDGER_FILE)) {
      return { ledger: [], balances: {} };
    }
    const raw = fs.readFileSync(DEV_LEDGER_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedDevLedgerState>;
    return {
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
      balances: parsed.balances && typeof parsed.balances === 'object' ? parsed.balances : {},
    };
  } catch {
    return { ledger: [], balances: {} };
  }
}

function writeDevLedgerState(state: PersistedDevLedgerState): void {
  if (!isDevLedgerEnabled()) {
    throw new WalletUnavailableError('wallet unavailable: dev ledger is disabled.');
  }
  fs.mkdirSync(STORE_DIR, { recursive: true });
  const tmp = `${DEV_LEDGER_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, DEV_LEDGER_FILE);
}

function ensureDevWallet(state: PersistedDevLedgerState, userId: string) {
  const cleanUserId = assertValidAccountUserId(userId);
  if (!state.balances[cleanUserId]) {
    state.balances[cleanUserId] = {
      monthlyLimit: DEFAULT_DEV_MONTHLY_LIMIT,
      usedCredits: 0,
    };
  }
  return state.balances[cleanUserId];
}

export function createToolJobId(): string {
  return crypto.randomUUID();
}

function mapCreditsEntryKind(entryType: string): AccountLedgerEntry['kind'] {
  if (entryType === 'reserve') return 'reserve';
  if (entryType === 'release') return 'release';
  if (entryType === 'refund') return 'refund';
  return 'debit';
}

export async function getAccountBalanceSnapshot(userId: string): Promise<AccountBalanceSnapshot> {
  const cleanUserId = assertValidAccountUserId(userId);

  if (isDevLedgerEnabled()) {
    const dev = readDevLedgerState();
    const wallet = ensureDevWallet(dev, cleanUserId);
    const balance = Math.max(0, wallet.monthlyLimit - wallet.usedCredits);
    const entries = dev.ledger
      .filter((e) => e.userId === cleanUserId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 100);
    return {
      userId: cleanUserId,
      balance,
      monthlyLimit: wallet.monthlyLimit,
      usedCredits: wallet.usedCredits,
      storageBackend: 'dev_ledger',
      devLedger: true,
      entries,
    };
  }

  if (!hasHasuraConfig()) {
    throw new WalletUnavailableError('wallet unavailable: account credits backend is not configured.');
  }

  // Single source of truth: credits.service.ts owns wallet reads (GraphQL, fails closed).
  const status = await getUserWalletStatus(cleanUserId);
  const wallet = status.wallet;
  const rawHistory = await getCreditHistory(cleanUserId, 50);
  const entries: AccountLedgerEntry[] = rawHistory.map((r) => ({
    id: r.id,
    userId: r.userId,
    jobId: r.referenceId || String(r.metadata?.jobId || ''),
    toolId: String(r.metadata?.toolId || r.operation || ''),
    kind: mapCreditsEntryKind(r.entryType),
    credits: Number(r.credits ?? 0),
    balanceAfter: Number(r.metadata?.balanceAfter ?? wallet.remainingCredits),
    reason: String(r.metadata?.reason || r.operation || ''),
    createdAt: r.createdAt,
  }));

  return {
    userId: cleanUserId,
    balance: wallet.remainingCredits,
    monthlyLimit: wallet.monthlyCredits,
    usedCredits: wallet.usedCredits + wallet.reservedCredits,
    storageBackend: 'account_credits',
    devLedger: false,
    entries,
  };
}

export async function reserveToolCredits(params: {
  userId: string;
  jobId: string;
  toolId: string;
  estimatedCredits: number;
}): Promise<{
  allowed: boolean;
  reservationId?: string;
  storageBackend: ToolStorageBackend;
  balanceBefore: number;
  error?: 'CREDITS_LIMIT_REACHED' | 'WALLET_UNAVAILABLE';
  detail?: string;
}> {
  const cleanUserId = assertValidAccountUserId(params.userId);
  const { jobId, toolId, estimatedCredits } = params;
  const amount = Math.max(0, Math.round(estimatedCredits));

  if (isDevLedgerEnabled()) {
    const dev = readDevLedgerState();
    const wallet = ensureDevWallet(dev, cleanUserId);
    const balanceBefore = Math.max(0, wallet.monthlyLimit - wallet.usedCredits);
    if (amount > balanceBefore) {
      return {
        allowed: false,
        storageBackend: 'dev_ledger',
        balanceBefore,
        error: 'CREDITS_LIMIT_REACHED',
      };
    }
    wallet.usedCredits += amount;
    dev.ledger.push({
      id: `devled_${crypto.randomBytes(5).toString('hex')}`,
      userId: cleanUserId,
      jobId,
      toolId,
      kind: 'reserve',
      credits: amount,
      balanceAfter: Math.max(0, wallet.monthlyLimit - wallet.usedCredits),
      reason: `DEV LEDGER reserve for ${toolId}`,
      createdAt: new Date().toISOString(),
    });
    writeDevLedgerState(dev);
    return {
      allowed: true,
      reservationId: `dev_res_${jobId}`,
      storageBackend: 'dev_ledger',
      balanceBefore,
    };
  }

  if (!hasHasuraConfig()) {
    return {
      allowed: false,
      storageBackend: 'account_credits',
      balanceBefore: 0,
      error: 'WALLET_UNAVAILABLE',
      detail: 'wallet unavailable: account credits backend is not configured.',
    };
  }

  if (amount <= 0) {
    try {
      const status = await getUserWalletStatus(cleanUserId);
      return {
        allowed: true,
        storageBackend: 'account_credits',
        balanceBefore: status.wallet.remainingCredits,
      };
    } catch (err) {
      return {
        allowed: false,
        storageBackend: 'account_credits',
        balanceBefore: 0,
        error: 'WALLET_UNAVAILABLE',
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const refUuid = UUID_RE.test(jobId) ? jobId : undefined;
  let balanceBefore: number;
  try {
    const current = await getUserWalletStatus(cleanUserId);
    balanceBefore = current.wallet.remainingCredits;
  } catch (err) {
    return {
      allowed: false,
      storageBackend: 'account_credits',
      balanceBefore: 0,
      error: 'WALLET_UNAVAILABLE',
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  const res = await reserveCredits(cleanUserId, `tool:${toolId}`, amount, refUuid);
  if (!res.allowed) {
    if (res.reason === 'BILLING_SERVICE_UNAVAILABLE' || res.reason === 'UNAUTHENTICATED') {
      return {
        allowed: false,
        storageBackend: 'account_credits',
        balanceBefore,
        error: 'WALLET_UNAVAILABLE',
        detail: `wallet unavailable: ${res.reason}`,
      };
    }
    return {
      allowed: false,
      storageBackend: 'account_credits',
      balanceBefore: Number(res.status.wallet.remainingCredits ?? balanceBefore),
      error: 'CREDITS_LIMIT_REACHED',
      detail: res.reason,
    };
  }

  if (!res.reservationId) {
    return {
      allowed: false,
      storageBackend: 'account_credits',
      balanceBefore,
      error: 'WALLET_UNAVAILABLE',
      detail: 'wallet unavailable: missing confirmed reservation ID.',
    };
  }

  return {
    allowed: true,
    reservationId: res.reservationId,
    storageBackend: 'account_credits',
    balanceBefore,
  };
}

export async function settleOrReleaseToolCredits(params: {
  userId: string;
  jobId: string;
  toolId: string;
  reservationId?: string;
  reservedCredits: number;
  actualChargedCredits: number;
  storageBackend: ToolStorageBackend;
  reason: string;
}): Promise<void> {
  const cleanUserId = assertValidAccountUserId(params.userId);
  const { jobId, toolId, reservationId, reservedCredits, actualChargedCredits, storageBackend, reason } = params;
  const charged = Math.max(0, Math.round(actualChargedCredits));
  const reserved = Math.max(0, Math.round(reservedCredits));

  if (storageBackend === 'dev_ledger') {
    const dev = readDevLedgerState();
    const wallet = ensureDevWallet(dev, cleanUserId);
    const diff = charged - reserved;
    wallet.usedCredits = Math.max(0, wallet.usedCredits + diff);
    dev.ledger.push({
      id: `devled_${crypto.randomBytes(5).toString('hex')}`,
      userId: cleanUserId,
      jobId,
      toolId,
      kind: charged <= 0 ? 'release' : 'debit',
      credits: charged <= 0 ? reserved : charged,
      balanceAfter: Math.max(0, wallet.monthlyLimit - wallet.usedCredits),
      reason: `DEV LEDGER ${reason}`,
      createdAt: new Date().toISOString(),
    });
    writeDevLedgerState(dev);
    return;
  }

  if (!reservationId) {
    return;
  }

  if (charged <= 0) {
    const outcome = await releaseCreditsStrict(reservationId, reason);
    if (!outcome.success && !outcome.idempotent) {
      throw new WalletUnavailableError(
        `wallet unavailable: failed to release reservation ${reservationId} (${outcome.reason || 'unknown'}).`
      );
    }
  } else {
    const outcome = await settleCreditsStrict(reservationId, charged, { jobId, toolId, reason });
    if (!outcome.success && !outcome.idempotent) {
      throw new WalletUnavailableError(
        `wallet unavailable: failed to settle reservation ${reservationId} (${outcome.reason || 'unknown'}).`
      );
    }
  }
}

export function saveToolJob(job: ToolJob): ToolJob {
  const state = readJobsState();
  const idx = state.jobs.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    state.jobs[idx] = job;
  } else {
    state.jobs.push(job);
  }
  writeJobsState(state);
  return job;
}

export function getToolJobById(jobId: string, userId?: string): ToolJob | null {
  const state = readJobsState();
  const found = state.jobs.find((j) => j.id === jobId);
  if (!found) return null;
  if (userId && found.userId !== userId) return null;
  return found;
}

export function listToolJobs(params: {
  userId: string;
  toolId?: string;
  projectId?: string;
  limit?: number;
}): ToolJob[] {
  const state = readJobsState();
  return state.jobs
    .filter((j) => {
      if (j.userId !== params.userId) return false;
      if (params.toolId && j.toolId !== params.toolId) return false;
      if (params.projectId && j.projectId !== params.projectId) return false;
      return true;
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, params.limit || 50);
}

export function attachJobToProject(params: {
  userId: string;
  jobId: string;
  projectId: string;
  title?: string;
  summary?: string;
}): ProjectAddedJobItem {
  const state = readJobsState();
  const job = state.jobs.find((j) => j.id === params.jobId && j.userId === params.userId);
  if (!job) {
    throw new Error('Job not found for this user.');
  }
  const existing = state.projectItems.find(
    (it) => it.projectId === params.projectId && it.jobId === params.jobId && it.userId === params.userId
  );
  if (existing) return existing;

  const out = (job.output || {}) as Record<string, unknown>;
  const previewRaw =
    typeof out.scriptText === 'string'
      ? out.scriptText
      : typeof out.summary === 'string'
        ? out.summary
        : typeof out.title === 'string'
          ? out.title
          : '';
  const item: ProjectAddedJobItem = {
    id: `pitem_${crypto.randomBytes(5).toString('hex')}`,
    projectId: params.projectId,
    userId: params.userId,
    jobId: params.jobId,
    toolId: job.toolId,
    title:
      (params.title || '').trim() ||
      (typeof out.suggestedTitle === 'string' && out.suggestedTitle) ||
      `${job.toolId} (${job.id.slice(-6)})`,
    summary:
      (params.summary || '').trim() ||
      (typeof out.summary === 'string' && out.summary) ||
      previewRaw.slice(0, 140) ||
      `Output from ${job.toolId}`,
    outputPreview: previewRaw.slice(0, 320),
    createdAt: new Date().toISOString(),
  };
  state.projectItems.push(item);
  writeJobsState(state);
  return item;
}

export function listProjectAddedJobItems(params: {
  projectId: string;
  userId: string;
}): ProjectAddedJobItem[] {
  const state = readJobsState();
  return state.projectItems
    .filter((it) => it.projectId === params.projectId && it.userId === params.userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function listProjectFolders(userId: string): ProjectFolder[] {
  const state = readJobsState();
  return state.folders
    .filter((f) => f.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function createProjectFolder(params: {
  userId: string;
  name: string;
  scope: ProjectFolderScope;
}): ProjectFolder {
  const cleanName = String(params.name || '').trim();
  if (!cleanName) {
    throw new Error('Folder name is required.');
  }
  const scope: ProjectFolderScope = params.scope === 'team' ? 'team' : 'private';
  const state = readJobsState();
  const folder: ProjectFolder = {
    id: crypto.randomUUID(),
    userId: params.userId,
    name: cleanName.slice(0, 80),
    scope,
    createdAt: new Date().toISOString(),
  };
  state.folders.push(folder);
  writeJobsState(state);
  return folder;
}

export function assignProjectFolder(params: {
  userId: string;
  projectId: string;
  folderId: string | null;
}): ProjectMetadataRecord {
  const state = readJobsState();
  const cleanFolderId = params.folderId ? String(params.folderId).trim() : null;
  if (cleanFolderId) {
    const folder = state.folders.find((f) => f.id === cleanFolderId && f.userId === params.userId);
    if (!folder) {
      throw new Error('Folder not found for this user.');
    }
  }
  const existing = state.projectMeta[params.projectId];
  const updated: ProjectMetadataRecord = {
    projectId: params.projectId,
    ownerId: existing?.ownerId || params.userId,
    folderId: cleanFolderId,
    memberIds: existing?.memberIds || [],
    updatedAt: new Date().toISOString(),
  };
  state.projectMeta[params.projectId] = updated;
  writeJobsState(state);
  return updated;
}

export function getProjectMetadata(projectId: string): ProjectMetadataRecord | null {
  const state = readJobsState();
  return state.projectMeta[projectId] || null;
}

/**
 * Computes "Shared with me" purely as a membership filter over project metadata,
 * never a separate project store.
 */
export function listSharedProjectIdsForUser(userId: string): string[] {
  const state = readJobsState();
  return Object.values(state.projectMeta)
    .filter((m) => m.ownerId !== userId && m.memberIds.includes(userId))
    .map((m) => m.projectId);
}

export function listShellProjectsMetadata(userId: string): {
  folders: ProjectFolder[];
  projectFolderMap: Record<string, string | null>;
  sharedProjectIds: string[];
  projectSummaries: Record<string, ProjectCardSummary>;
} {
  const state = readJobsState();
  const folders = state.folders
    .filter((f) => f.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const projectFolderMap: Record<string, string | null> = {};
  for (const meta of Object.values(state.projectMeta)) {
    if (meta.ownerId === userId || meta.memberIds.includes(userId)) {
      projectFolderMap[meta.projectId] = meta.folderId;
    }
  }
  const sharedProjectIds = Object.values(state.projectMeta)
    .filter((m) => m.ownerId !== userId && m.memberIds.includes(userId))
    .map((m) => m.projectId);

  const jobsById = new Map<string, ToolJob>();
  for (const job of state.jobs) {
    jobsById.set(job.id, job);
  }

  const itemsByProject = new Map<string, ProjectAddedJobItem[]>();
  for (const item of state.projectItems) {
    if (item.userId !== userId && !sharedProjectIds.includes(item.projectId)) continue;
    const list = itemsByProject.get(item.projectId) || [];
    list.push(item);
    itemsByProject.set(item.projectId, list);
  }

  const projectSummaries: Record<string, ProjectCardSummary> = {};
  for (const [projectId, rawItems] of itemsByProject.entries()) {
    const sorted = [...rawItems].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const toolIds: string[] = [];
    let latestThumbnailUrl: string | null = null;
    let latestVideoFrameUrl: string | null = null;
    for (const item of sorted) {
      if (!toolIds.includes(item.toolId)) {
        toolIds.push(item.toolId);
      }
      const out = (jobsById.get(item.jobId)?.output || {}) as Record<string, unknown>;
      if (!latestThumbnailUrl) {
        for (const key of ['thumbnailUrl', 'imageUrl', 'posterUrl', 'coverUrl']) {
          const val = out[key];
          if (typeof val === 'string' && val.trim()) {
            latestThumbnailUrl = val.trim();
            break;
          }
        }
      }
      if (!latestVideoFrameUrl) {
        for (const key of ['videoUrl', 'mp4Url']) {
          const val = out[key];
          if (typeof val === 'string' && val.trim()) {
            latestVideoFrameUrl = val.trim();
            break;
          }
        }
      }
    }
    projectSummaries[projectId] = {
      itemCount: sorted.length,
      toolIds,
      latestToolId: sorted[0]?.toolId || null,
      latestThumbnailUrl,
      latestVideoFrameUrl,
      latestUpdatedAt: sorted[0]?.createdAt || null,
    };
  }

  return { folders, projectFolderMap, sharedProjectIds, projectSummaries };
}
