import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { buildInitialJobSteps } from '@/lib/creation-chat/job-steps';
import {
  createOrGetIdempotentCreationJob,
  findExistingActiveOrIdempotentCreationJob,
  listStudioDirectorJobsForProject,
} from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import {
  mapCreationJobToAIGenerationJob,
  normalizeDirectorJobConfig,
} from '@/server/ai/director/StudioDirectorProcessor';
import {
  BillingServiceUnavailableError,
  calculateCreationJobRequiredCredits,
  enforceStudioDirectorQueuePreFlightGate,
  InsufficientCreditsForJobError,
  reserveCreditsForNewCreationJob,
} from '@/server/credits/background-job-billing';
import { releaseCredits } from '@/server/credits/credits.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/ai/director/jobs
 * Creates a durable Studio AI Director generation job in `Voice_Studio.creation_production_jobs`
 * (`job_type = 'studio_director_generation'`) and dispatches it to `CreationJobRunner`.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const prompt = String(body?.prompt || '').trim();
    const projectId = String(body?.projectId || '').trim();

    if (!prompt) {
      return NextResponse.json(
        { success: false, error: 'Prompt or script cannot be empty.' },
        { status: 400 }
      );
    }

    if (!projectId) {
      return NextResponse.json({ success: false, error: 'Missing projectId.' }, { status: 400 });
    }

    // Verify project ownership & require authenticated UUID userId in all environments
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized || !ownership.userId) {
      return NextResponse.json(
        { success: false, error: ownership.error || 'Unauthorized: Authentication required.' },
        { status: ownership.status || 401 }
      );
    }

    const configuration = normalizeDirectorJobConfig(body);
    const creditBreakdown = calculateCreationJobRequiredCredits({
      jobType: 'studio_director_generation',
      directorPrompt: prompt,
      directorVoiceId: configuration.voiceId,
      generateVoiceover: configuration.generateNarrationAudio !== false,
    });

    // 1. Rejects zero/insufficient credits with 429 CREDITS_LIMIT_REACHED.
    // 2. Fails closed with 503 BILLING_PERSISTENCE_UNAVAILABLE if migration 006 is not yet deployed.
    await enforceStudioDirectorQueuePreFlightGate({
      userId: ownership.userId,
      breakdown: creditBreakdown,
    });

    // Check LLM API key before locking credits
    const apiKey = process.env.DEEPSEEK_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || !apiKey.startsWith('sk-')) {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPSEEK_API_KEY is not configured on the server.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const idempotencyKey =
      typeof body?.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : undefined;

    // Fast read-only deduplication check before reserving credits
    const existingActiveOrIdem = await findExistingActiveOrIdempotentCreationJob({
      projectId,
      jobType: 'studio_director_generation',
      idempotencyKey,
    });
    if (existingActiveOrIdem) {
      CreationJobRunner.ensureStarted();
      return NextResponse.json(
        {
          success: true,
          job: mapCreationJobToAIGenerationJob(existingActiveOrIdem),
          deduplicated: true,
        },
        { status: 200 }
      );
    }

    const steps = buildInitialJobSteps('studio_director_generation', {
      generateVoiceover: configuration.generateNarrationAudio !== false,
    });

    const candidateJobId = crypto.randomUUID();
    const billingRecord = await reserveCreditsForNewCreationJob({
      userId: ownership.userId,
      candidateJobId,
      jobType: 'studio_director_generation',
      breakdown: creditBreakdown,
    });

    let jobPersisted = false;
    try {
      const inputPayload = {
        prompt,
        configuration,
        billing: billingRecord,
      };

      const { job: createdRecord, deduplicated } = await createOrGetIdempotentCreationJob({
        id: candidateJobId,
        projectId,
        userId: ownership.userId,
        jobType: 'studio_director_generation',
        idempotencyKey,
        steps,
        inputPayload,
        currentStepKey: steps[0]?.key || null,
      });

      if (deduplicated) {
        await releaseCredits(billingRecord.reservationId, 'deduplicated_concurrent_enqueue');
        CreationJobRunner.ensureStarted();
        return NextResponse.json(
          {
            success: true,
            job: mapCreationJobToAIGenerationJob(createdRecord),
            deduplicated: true,
          },
          { status: 200 }
        );
      }

      jobPersisted = true;
      CreationJobRunner.kickJob(createdRecord.id);

      return NextResponse.json(
        {
          success: true,
          job: mapCreationJobToAIGenerationJob(createdRecord),
          deduplicated: false,
        },
        { status: 202 }
      );
    } catch (innerErr: any) {
      if (!jobPersisted) {
        await releaseCredits(billingRecord.reservationId, 'job_creation_failed');
      }
      const errMsg = String(innerErr?.message || '');
      if (
        errMsg.includes('check constraint') ||
        errMsg.includes('creation_production_jobs_job_type_check') ||
        errMsg.includes('chk_creation_production_jobs_job_type')
      ) {
        throw new BillingServiceUnavailableError(
          'Studio AI Director durable queue migration (006_add_studio_director_job_type.sql) is required before paid execution.',
          'BILLING_PERSISTENCE_UNAVAILABLE'
        );
      }
      throw innerErr;
    }
  } catch (error: any) {
    if (error instanceof InsufficientCreditsForJobError) {
      return NextResponse.json(
        {
          success: false,
          error: 'CREDITS_LIMIT_REACHED',
          code: 'CREDITS_LIMIT_REACHED',
          message: error.message,
          requiredCredits: error.requiredCredits,
          usage: error.walletStatus,
        },
        { status: 429 }
      );
    }
    if (error instanceof BillingServiceUnavailableError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          retryable: true,
        },
        { status: 503, headers: { 'Retry-After': '60' } }
      );
    }
    console.error('[API /api/ai/director/jobs] Error creating job:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to create generation job.',
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/ai/director/jobs?projectId=...
 * Lists authoritative Studio AI Director generation jobs for a project from `creation_production_jobs`.
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const projectId = (url.searchParams.get('projectId') || '').trim();

    if (!projectId) {
      return NextResponse.json({ success: false, error: 'Missing projectId.' }, { status: 400 });
    }

    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json(
        { success: false, error: ownership.error },
        { status: ownership.status }
      );
    }

    CreationJobRunner.ensureStarted();
    const records = await listStudioDirectorJobsForProject(projectId, 50);
    const jobs = records.map(mapCreationJobToAIGenerationJob);

    return NextResponse.json({
      success: true,
      jobs,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs] Error listing jobs:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to retrieve generation jobs.',
      },
      { status: 500 }
    );
  }
}
