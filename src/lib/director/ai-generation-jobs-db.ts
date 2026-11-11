/**
 * Muejam Studio — Persistent AI Generation Center Database Layer
 *
 * Implements authoritative persistence for AI Director generation jobs,
 * background execution state, intermediate outputs, and generation history.
 *
 * Resilience Strategy:
 * 1. Authoritative relational queries against `Voice_Studio.ai_generation_jobs` and `Voice_Studio.ai_generation_outputs`.
 * 2. Automatic dual-persistence sync with `Voice_Studio.projects.blocks_json.aiDirectorJobs`.
 * 3. Graceful fallback if relational tables are not yet tracked in an environment, ensuring zero downtime.
 */

import { v4 as uuidv4 } from 'uuid';
import { executeGraphQL, UPDATE_PROJECT_BLOCKS } from '@/lib/graphql';
import { GeneratedDirectorPlan } from '@/server/ai/director/SceneDirectorService';
import { BuiltDirectorProjectResult } from '@/lib/director/director-project-builder';

export type AIGenerationJobStatus =
  | 'queued'
  | 'running'
  | 'waiting_provider'
  | 'saving'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'cancel_requested'
  | 'cancelled';

export type AIGenerationJobStage =
  | 'understanding'
  | 'analyzing_assets'
  | 'planning_scenes'
  | 'generating_voiceover'
  | 'generating_motion'
  | 'assembling_timeline'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AIGenerationJobConfig {
  targetDuration: number;
  aspectRatio: string;
  stylePreset: string;
  language?: string;
  voiceId?: string;
  voiceName?: string;
  generateNarrationAudio?: boolean;
  includeStockMedia?: boolean;
  brandAssets?: any[];
  generateVisualFallbacks?: boolean;
  backgroundMusicUrl?: string;
  backgroundMusicName?: string;
  referenceStyleProfile?: any;
  referenceStyleStrength?: number | string;
  enableReferenceStyling?: boolean;
  autoBuildTimeline?: boolean;
}

export interface AIGenerationJobResult {
  plan?: GeneratedDirectorPlan;
  timelineBundle?: BuiltDirectorProjectResult;
  summary?: {
    sceneCount: number;
    totalDuration: number;
    narrationCount: number;
    matchedAssetsCount: number;
  };
  intermediateOutputs?: {
    savedScenesCount?: number;
    voiceoverUrls?: string[];
  };
}

export interface AIGenerationJob {
  id: string;
  projectId: string;
  userId: string;
  type: 'ai_director';
  status: AIGenerationJobStatus;
  stage: AIGenerationJobStage;
  stageLabel: string;
  progress: number;
  prompt: string;
  configuration: AIGenerationJobConfig;
  result?: AIGenerationJobResult;
  errorCode?: string;
  errorMessage?: string;
  workerId?: string;
  workerLease?: string;
  createdAt: string;
  startedAt?: string;
  updatedAt: string;
  completedAt?: string;
}

export interface AIGenerationOutput {
  id: string;
  jobId: string;
  projectId: string;
  outputType:
    | 'narration_audio'
    | 'motion_document'
    | 'generated_image'
    | 'scene_manifest'
    | 'timeline_bundle'
    | 'other';
  s3Key?: string;
  storageUrl?: string;
  canonicalAssetId?: string;
  mediaMetadata?: Record<string, any>;
  duration?: number;
  dimensions?: { width: number; height: number };
  createdAt: string;
}

// In-memory fallback and fast active-job cache
const inMemoryJobsCache = new Map<string, AIGenerationJob>();
const inMemoryOutputsCache = new Map<string, AIGenerationOutput[]>();

function getHasuraEnv() {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql.muejam.com/v1/graphql';
  const adminSecret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
  const queryUrl = url.replace('/v1/graphql', '/v2/query');
  return { url, adminSecret, queryUrl };
}

/**
 * Execute raw SQL query through Hasura /v2/query with admin secret
 */
async function executeSql(sql: string): Promise<any> {
  const { queryUrl, adminSecret } = getHasuraEnv();
  if (!adminSecret) return null;

  try {
    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: {
          source: 'default',
          sql,
        },
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    return data.result || null;
  } catch (err) {
    console.warn('[ai-generation-jobs-db] executeSql transient error:', err);
    return null;
  }
}

/**
 * Read blocks_json from Voice_Studio_projects_by_pk
 */
async function readProjectBlocksJson(projectId: string): Promise<any> {
  const { adminSecret } = getHasuraEnv();
  if (!adminSecret) return null;

  const query = `
    query GetProjectBlocks($id: uuid!) {
      Voice_Studio_projects_by_pk(id: $id) {
        blocks_json
      }
    }
  `;

  try {
    const res = await executeGraphQL<any>({
      query,
      variables: { id: projectId },
      headers: { 'x-hasura-admin-secret': adminSecret },
    });
    return res.data?.Voice_Studio_projects_by_pk?.blocks_json || null;
  } catch {
    return null;
  }
}

/**
 * Persist job list directly into project's blocks_json.aiDirectorJobs
 */
async function syncJobsToProjectBlocksJson(projectId: string, jobs: AIGenerationJob[]): Promise<boolean> {
  const { adminSecret } = getHasuraEnv();
  if (!adminSecret) return false;

  try {
    const existingBlocks = (await readProjectBlocksJson(projectId)) || {};
    const mergedBlocks = {
      ...(typeof existingBlocks === 'object' && !Array.isArray(existingBlocks) ? existingBlocks : {}),
      aiDirectorJobs: jobs,
    };

    const res = await executeGraphQL<any>({
      query: UPDATE_PROJECT_BLOCKS,
      variables: {
        id: projectId,
        blocks_json: mergedBlocks,
      },
      headers: { 'x-hasura-admin-secret': adminSecret },
    });

    return Boolean(res.data?.update_Voice_Studio_projects_by_pk?.id);
  } catch (err) {
    console.warn('[ai-generation-jobs-db] syncJobsToProjectBlocksJson error:', err);
    return false;
  }
}

/**
 * Create a new generation job record
 */
export async function createGenerationJob(params: {
  id?: string;
  projectId: string;
  userId: string;
  prompt: string;
  configuration: AIGenerationJobConfig;
  initialStageLabel?: string;
}): Promise<AIGenerationJob> {
  const now = new Date().toISOString();
  const id = params.id || uuidv4();

  const job: AIGenerationJob = {
    id,
    projectId: params.projectId,
    userId: params.userId,
    type: 'ai_director',
    status: 'queued',
    stage: 'understanding',
    stageLabel: params.initialStageLabel || 'فهم فكرة الفيديو والأسلوب الإبداعي',
    progress: 5,
    prompt: params.prompt,
    configuration: params.configuration,
    createdAt: now,
    updatedAt: now,
  };

  inMemoryJobsCache.set(job.id, job);

  // 1. Try relational insert in Voice_Studio.ai_generation_jobs
  const escapedPrompt = job.prompt.replace(/'/g, "''");
  const configJson = JSON.stringify(job.configuration).replace(/'/g, "''");

  const sql = `
    INSERT INTO "Voice_Studio"."ai_generation_jobs" (
      id, project_id, user_id, type, status, stage, stage_label, progress, prompt, configuration, created_at, updated_at
    ) VALUES (
      '${job.id}', '${job.projectId}', '${job.userId}', 'ai_director', 'queued', 'understanding',
      '${job.stageLabel.replace(/'/g, "''")}', 5, '${escapedPrompt}', '${configJson}'::jsonb, '${now}', '${now}'
    )
    ON CONFLICT (id) DO UPDATE SET
      status = EXCLUDED.status,
      stage = EXCLUDED.stage,
      stage_label = EXCLUDED.stage_label,
      updated_at = EXCLUDED.updated_at;
  `;

  await executeSql(sql);

  // 2. Dual-persist to blocks_json
  const allProjectJobs = await listGenerationJobsByProject(params.projectId);
  const updatedList = [job, ...allProjectJobs.filter((j) => j.id !== job.id)];
  await syncJobsToProjectBlocksJson(params.projectId, updatedList);

  return job;
}

/**
 * Update generation job status, stage, progress, or result
 */
export async function updateGenerationJob(
  jobId: string,
  updates: Partial<AIGenerationJob>
): Promise<AIGenerationJob | null> {
  const existing = await getGenerationJobById(jobId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const updated: AIGenerationJob = {
    ...existing,
    ...updates,
    updatedAt: now,
  };

  inMemoryJobsCache.set(jobId, updated);

  // 1. Relational SQL update
  const setClauses: string[] = [`updated_at = '${now}'`];

  if (updates.status !== undefined) setClauses.push(`status = '${updates.status}'`);
  if (updates.stage !== undefined) setClauses.push(`stage = '${updates.stage}'`);
  if (updates.stageLabel !== undefined) {
    setClauses.push(`stage_label = '${updates.stageLabel.replace(/'/g, "''")}'`);
  }
  if (updates.progress !== undefined) setClauses.push(`progress = ${Number(updates.progress)}`);
  if (updates.startedAt !== undefined) setClauses.push(`started_at = '${updates.startedAt}'`);
  if (updates.completedAt !== undefined) setClauses.push(`completed_at = '${updates.completedAt}'`);
  if (updates.workerId !== undefined) setClauses.push(`worker_id = '${updates.workerId}'`);
  if (updates.workerLease !== undefined) setClauses.push(`worker_lease = '${updates.workerLease}'`);
  if (updates.errorCode !== undefined) {
    setClauses.push(updates.errorCode ? `'${updates.errorCode.replace(/'/g, "''")}'` : 'NULL');
  }
  if (updates.errorMessage !== undefined) {
    setClauses.push(
      updates.errorMessage ? `error_message = '${updates.errorMessage.replace(/'/g, "''")}'` : 'error_message = NULL'
    );
  }
  if (updates.result !== undefined) {
    const resultJson = JSON.stringify(updates.result).replace(/'/g, "''");
    setClauses.push(`result = '${resultJson}'::jsonb`);
  }

  const sql = `
    UPDATE "Voice_Studio"."ai_generation_jobs"
    SET ${setClauses.join(', ')}
    WHERE id = '${jobId}';
  `;

  await executeSql(sql);

  // 2. Dual-persist to blocks_json
  const allProjectJobs = await listGenerationJobsByProject(updated.projectId);
  const updatedList = allProjectJobs.map((j) => (j.id === jobId ? updated : j));
  if (!updatedList.some((j) => j.id === jobId)) {
    updatedList.unshift(updated);
  }
  await syncJobsToProjectBlocksJson(updated.projectId, updatedList);

  return updated;
}

/**
 * Retrieve a generation job by its ID
 */
export async function getGenerationJobById(jobId: string): Promise<AIGenerationJob | null> {
  if (inMemoryJobsCache.has(jobId)) {
    return inMemoryJobsCache.get(jobId)!;
  }

  // 1. Relational SQL query
  const sql = `
    SELECT id, project_id, user_id, type, status, stage, stage_label, progress,
           prompt, configuration, result, error_code, error_message,
           worker_id, worker_lease, created_at, started_at, updated_at, completed_at
    FROM "Voice_Studio"."ai_generation_jobs"
    WHERE id = '${jobId}'
    LIMIT 1;
  `;

  const rows = await executeSql(sql);
  if (rows && rows.length > 1) {
    const row = rows[1];
    const job: AIGenerationJob = {
      id: row[0],
      projectId: row[1],
      userId: row[2],
      type: 'ai_director',
      status: row[4] as AIGenerationJobStatus,
      stage: row[5] as AIGenerationJobStage,
      stageLabel: row[6],
      progress: Number(row[7] || 0),
      prompt: row[8],
      configuration: typeof row[9] === 'string' ? JSON.parse(row[9]) : row[9] || {},
      result: typeof row[10] === 'string' ? JSON.parse(row[10]) : row[10] || undefined,
      errorCode: row[11] || undefined,
      errorMessage: row[12] || undefined,
      workerId: row[13] || undefined,
      workerLease: row[14] || undefined,
      createdAt: row[15],
      startedAt: row[16] || undefined,
      updatedAt: row[17],
      completedAt: row[18] || undefined,
    };
    inMemoryJobsCache.set(job.id, job);
    return job;
  }

  return null;
}

/**
 * List all generation jobs for a given project, sorted newest first
 */
export async function listGenerationJobsByProject(projectId: string): Promise<AIGenerationJob[]> {
  const jobsMap = new Map<string, AIGenerationJob>();

  // 1. Relational SQL query
  const sql = `
    SELECT id, project_id, user_id, type, status, stage, stage_label, progress,
           prompt, configuration, result, error_code, error_message,
           worker_id, worker_lease, created_at, started_at, updated_at, completed_at
    FROM "Voice_Studio"."ai_generation_jobs"
    WHERE project_id = '${projectId}'
    ORDER BY created_at DESC;
  `;

  const rows = await executeSql(sql);
  if (rows && rows.length > 1) {
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const job: AIGenerationJob = {
        id: row[0],
        projectId: row[1],
        userId: row[2],
        type: 'ai_director',
        status: row[4] as AIGenerationJobStatus,
        stage: row[5] as AIGenerationJobStage,
        stageLabel: row[6],
        progress: Number(row[7] || 0),
        prompt: row[8],
        configuration: typeof row[9] === 'string' ? JSON.parse(row[9]) : row[9] || {},
        result: typeof row[10] === 'string' ? JSON.parse(row[10]) : row[10] || undefined,
        errorCode: row[11] || undefined,
        errorMessage: row[12] || undefined,
        workerId: row[13] || undefined,
        workerLease: row[14] || undefined,
        createdAt: row[15],
        startedAt: row[16] || undefined,
        updatedAt: row[17],
        completedAt: row[18] || undefined,
      };
      jobsMap.set(job.id, job);
      inMemoryJobsCache.set(job.id, job);
    }
  }

  // 2. Merge with blocks_json.aiDirectorJobs if relational returns empty
  if (jobsMap.size === 0) {
    const blocksJson = await readProjectBlocksJson(projectId);
    const persistedJobs: AIGenerationJob[] = blocksJson?.aiDirectorJobs || [];
    for (const job of persistedJobs) {
      if (!jobsMap.has(job.id)) {
        jobsMap.set(job.id, job);
        inMemoryJobsCache.set(job.id, job);
      }
    }
  }

  // 3. Merge in-memory active jobs for this project
  for (const job of inMemoryJobsCache.values()) {
    if (job.projectId === projectId) {
      jobsMap.set(job.id, job);
    }
  }

  return Array.from(jobsMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

/**
 * Save an intermediate media output record (Wasabi S3 voiceover MP3, generated image, etc.)
 */
export async function saveGenerationOutput(output: Omit<AIGenerationOutput, 'id' | 'createdAt'>): Promise<AIGenerationOutput> {
  const id = uuidv4();
  const now = new Date().toISOString();

  const record: AIGenerationOutput = {
    ...output,
    id,
    createdAt: now,
  };

  const list = inMemoryOutputsCache.get(output.jobId) || [];
  list.push(record);
  inMemoryOutputsCache.set(output.jobId, list);

  // Relational SQL insert
  const metaJson = JSON.stringify(output.mediaMetadata || {}).replace(/'/g, "''");
  const dimsJson = output.dimensions ? JSON.stringify(output.dimensions).replace(/'/g, "''") : 'NULL';

  const sql = `
    INSERT INTO "Voice_Studio"."ai_generation_outputs" (
      id, job_id, project_id, output_type, s3_key, storage_url, canonical_asset_id,
      media_metadata, duration, dimensions, created_at
    ) VALUES (
      '${record.id}', '${record.jobId}', '${record.projectId}', '${record.outputType}',
      ${record.s3Key ? `'${record.s3Key.replace(/'/g, "''")}'` : 'NULL'},
      ${record.storageUrl ? `'${record.storageUrl.replace(/'/g, "''")}'` : 'NULL'},
      ${record.canonicalAssetId ? `'${record.canonicalAssetId}'` : 'NULL'},
      '${metaJson}'::jsonb,
      ${record.duration !== undefined ? Number(record.duration) : 'NULL'},
      ${dimsJson !== 'NULL' ? `'${dimsJson}'::jsonb` : 'NULL'},
      '${now}'
    );
  `;

  await executeSql(sql);
  return record;
}

/**
 * List outputs generated for a specific job
 */
export async function listGenerationOutputs(jobId: string): Promise<AIGenerationOutput[]> {
  const cached = inMemoryOutputsCache.get(jobId);
  if (cached && cached.length > 0) return cached;

  const sql = `
    SELECT id, job_id, project_id, output_type, s3_key, storage_url, canonical_asset_id,
           media_metadata, duration, dimensions, created_at
    FROM "Voice_Studio"."ai_generation_outputs"
    WHERE job_id = '${jobId}'
    ORDER BY created_at ASC;
  `;

  const rows = await executeSql(sql);
  if (rows && rows.length > 1) {
    const list: AIGenerationOutput[] = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      list.push({
        id: r[0],
        jobId: r[1],
        projectId: r[2],
        outputType: r[3],
        s3Key: r[4] || undefined,
        storageUrl: r[5] || undefined,
        canonicalAssetId: r[6] || undefined,
        mediaMetadata: typeof r[7] === 'string' ? JSON.parse(r[7]) : r[7] || {},
        duration: r[8] ? Number(r[8]) : undefined,
        dimensions: typeof r[9] === 'string' ? JSON.parse(r[9]) : r[9] || undefined,
        createdAt: r[10],
      });
    }
    inMemoryOutputsCache.set(jobId, list);
    return list;
  }

  return [];
}

/**
 * Safely delete a generation job record without deleting shared project assets
 */
export async function deleteGenerationJob(jobId: string, projectId: string): Promise<boolean> {
  inMemoryJobsCache.delete(jobId);
  inMemoryOutputsCache.delete(jobId);

  // 1. Relational SQL delete
  const sql = `
    DELETE FROM "Voice_Studio"."ai_generation_jobs"
    WHERE id = '${jobId}' AND project_id = '${projectId}';
  `;
  await executeSql(sql);

  // 2. Dual-persist to blocks_json
  const allProjectJobs = await listGenerationJobsByProject(projectId);
  const updatedList = allProjectJobs.filter((j) => j.id !== jobId);
  await syncJobsToProjectBlocksJson(projectId, updatedList);

  return true;
}

