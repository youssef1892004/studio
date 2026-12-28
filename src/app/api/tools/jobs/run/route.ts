import { NextRequest, NextResponse } from 'next/server';
import { getToolById } from '@/lib/tools/registry';
import type { ToolJob, ToolProviderCallRecord } from '@/lib/tools/types';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';
import {
  computeScriptWordBudgetForLength,
  detectBriefLanguageAndTone,
  type PromptFirstTargetLengthSec,
} from '@/lib/voice-led-demo/prompt-first';
import { resolveProductProfile } from '@/lib/voice-led-demo/products';
import {
  buildPromptFirstScriptMessages,
  generatePromptFirstScriptWithRetry,
} from '@/server/voice-led-demo/prompt-first-script';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import {
  WalletUnavailableError,
  createToolJobId,
  reserveToolCredits,
  saveToolJob,
  settleOrReleaseToolCredits,
} from '@/server/tools/tools-ledger-store';
import { insertToolGeneration } from '@/server/tools/tool-generations-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const tool = getToolById(String(body?.toolId || ''));
  if (!tool) {
    return NextResponse.json({ error: `Unknown toolId: ${body?.toolId || ''}` }, { status: 400 });
  }
  if (tool.status !== 'live') {
    return NextResponse.json(
      { error: `Tool "${tool.id}" is coming soon and cannot run yet.` },
      { status: 501 }
    );
  }

  const projectId =
    typeof body?.projectId === 'string' && body.projectId.trim()
      ? body.projectId.trim()
      : undefined;
  const input = (body?.input && typeof body.input === 'object' ? body.input : {}) as Record<string, unknown>;
  const estimatedCredits = Math.max(0, Math.round(Number(body?.estimatedCredits ?? tool.estimatedCredits)));
  const jobId = createToolJobId();
  const createdAt = new Date().toISOString();

  // Reserve account-level credits FIRST (never project-level, never silent fallback!)
  let reservation: Awaited<ReturnType<typeof reserveToolCredits>>;
  try {
    reservation = await reserveToolCredits({
      userId,
      jobId,
      toolId: tool.id,
      estimatedCredits,
    });
  } catch (err: unknown) {
    if (err instanceof WalletUnavailableError) {
      return NextResponse.json(
        {
          ok: false,
          code: 'WALLET_UNAVAILABLE',
          error: 'wallet unavailable',
          detail: err.message,
        },
        { status: 503 }
      );
    }
    throw err;
  }

  if (!reservation.allowed) {
    if (reservation.error === 'WALLET_UNAVAILABLE') {
      return NextResponse.json(
        {
          ok: false,
          code: 'WALLET_UNAVAILABLE',
          error: 'wallet unavailable',
          detail: reservation.detail || 'Account credits wallet is unavailable.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        code: 'CREDITS_LIMIT_REACHED',
        error: 'CREDITS_LIMIT_REACHED: Insufficient account credit balance.',
      },
      { status: 429 }
    );
  }

  // Save initial running job ONLY after credit reservation succeeds (projectId is optional context)
  let job: ToolJob = {
    id: jobId,
    userId,
    ...(projectId ? { projectId } : {}),
    toolId: tool.id,
    status: 'running',
    input,
    output: null,
    estimatedCredits,
    chargedCredits: 0,
    providerCalls: [],
    createdAt,
    storageBackend: reservation.storageBackend,
  };
  saveToolJob(job);

  const providerCalls: ToolProviderCallRecord[] = [];

  try {
    if (tool.id === 'script-writer') {
      const brief = String(input.brief || input.prompt || '').trim();
      const mode = String(input.mode || 'draft');
      const existingScript = String(input.existingScript || '').trim();
      const rawLen = Number(input.targetDurationSec || 30);
      const targetDurationSec: PromptFirstTargetLengthSec =
        rawLen <= 18 ? 15 : rawLen <= 37 ? 30 : rawLen <= 52 ? 45 : 60;

      if (!brief && !existingScript) {
        throw new Error('Please enter a brief or script text to run Script Writer.');
      }

      const detected = detectBriefLanguageAndTone(brief || existingScript);
      const productProfile = resolveProductProfile({
        brief: brief || existingScript,
        preferredLocale: detected.language,
      });

      const hasDeepSeek = Boolean(
        process.env.DEEPSEEK_API_KEY?.trim() &&
          process.env.DEEPSEEK_API_KEY.startsWith('sk-') &&
          process.env.DEEPSEEK_API_KEY !== 'dummy'
      );

      let fallbackUsed = false;
      let fallbackReason = '';
      let output: Record<string, unknown>;
      let chargedCredits = 0;

      if (!hasDeepSeek) {
        fallbackUsed = true;
        fallbackReason = 'DEEPSEEK_API_KEY not configured; returned deterministic offline draft (0 credits charged).';
        const lines = (existingScript || brief)
          .split(/[\n.!؟]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 6);
        const fallbackScript = lines.map((l) => (/[.!?؟]$/.test(l) ? l : `${l}.`)).join('\n');
        providerCalls.push({
          provider: 'deepseek',
          model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
          operation: mode === 'rewrite' ? 'rewrite_script' : 'draft_script',
          status: 'fallback',
          costUsd: 0,
          detail: fallbackReason,
        });
        output = {
          scriptText: fallbackScript,
          suggestedTitle: productProfile.name || brief.slice(0, 42),
          detectedLanguage: detected.language,
          detectedTone: detected.tone,
          sentenceCount: lines.length,
          productProfile,
          summary: `${lines.length} sentence(s) — offline fallback`,
        };
        chargedCredits = 0;
      } else {
        const startedAt = Date.now();
        try {
          const budget = computeScriptWordBudgetForLength(targetDurationSec, detected.language);
          const effectiveBrief =
            mode === 'rewrite' && existingScript
              ? `${brief || 'تحسين وإعادة صياغة السكربت'}\n\nOriginal script to rewrite:\n${existingScript}`
              : brief;
          const messages = buildPromptFirstScriptMessages({
            brief: effectiveBrief,
            targetDurationSec,
            aspectRatio: '9:16',
            language: detected.language,
            minWords: budget.minWords,
            maxWords: budget.maxWords,
            targetSentences: budget.targetSentences,
            screenshotCount: 0,
            screenshotEvidenceText:
              '(Standalone text run — ground strictly in product profile and user brief.)',
            productProfile: productProfile.source !== 'none' ? productProfile : undefined,
          });
          const llm = LLMProviderFactory.getProvider();
          const generated = await generatePromptFirstScriptWithRetry({
            llm,
            messages,
            brief: effectiveBrief,
            heuristicLanguage: detected.language,
            heuristicTone: detected.tone,
          });
          providerCalls.push({
            provider: 'deepseek',
            model: generated.usage.model,
            operation: mode === 'rewrite' ? 'rewrite_script' : 'draft_script',
            status: 'ok',
            latencyMs: Date.now() - startedAt,
            promptTokens: generated.usage.promptTokens,
            completionTokens: generated.usage.completionTokens,
            costUsd: generated.usage.costUsd,
            detail: `parsePath=${generated.parsePath}, attempts=${generated.attempts}`,
          });
          output = {
            scriptText: generated.parsed.scriptText,
            suggestedTitle: generated.parsed.suggestedTitle,
            detectedLanguage: generated.parsed.detectedLanguage,
            detectedTone: generated.parsed.detectedTone,
            sentenceCount: generated.parsed.sentenceCount,
            unsupportedNotice: generated.parsed.unsupportedNotice,
            parsePath: generated.parsePath,
            productProfile,
            summary: `${generated.parsed.sentenceCount} sentence(s) · ${generated.parsed.detectedTone}`,
          };
          chargedCredits = estimatedCredits;
        } catch (llmErr: unknown) {
          const msg = llmErr instanceof Error ? llmErr.message : String(llmErr);
          fallbackUsed = true;
          fallbackReason = `DeepSeek unavailable (${msg.slice(0, 120)}); returned structured offline draft (0 credits charged).`;
          providerCalls.push({
            provider: 'deepseek',
            model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
            operation: mode === 'rewrite' ? 'rewrite_script' : 'draft_script',
            status: 'fallback',
            latencyMs: Date.now() - startedAt,
            costUsd: 0,
            detail: fallbackReason,
          });
          const lines = (existingScript || brief)
            .split(/[\n.!؟]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 6);
          output = {
            scriptText: lines.map((l) => (/[.!?؟]$/.test(l) ? l : `${l}.`)).join('\n'),
            suggestedTitle: productProfile.name || brief.slice(0, 42),
            detectedLanguage: detected.language,
            detectedTone: detected.tone,
            sentenceCount: lines.length,
            productProfile,
            summary: `${lines.length} sentence(s) — fallback (${msg.slice(0, 60)})`,
          };
          chargedCredits = 0;
        }
      }

      await settleOrReleaseToolCredits({
        userId,
        jobId,
        toolId: tool.id,
        reservationId: reservation.reservationId,
        reservedCredits: estimatedCredits,
        actualChargedCredits: chargedCredits,
        storageBackend: reservation.storageBackend,
        reason: fallbackUsed ? `Released (fallback): ${fallbackReason.slice(0, 80)}` : `Settled ${tool.id}`,
      });

      job = {
        ...job,
        status: 'completed',
        output,
        chargedCredits,
        providerCalls,
        finishedAt: new Date().toISOString(),
        fallbackUsed,
        ...(fallbackReason ? { fallbackReason } : {}),
        storageBackend: reservation.storageBackend,
      };
      saveToolJob(job);
      // Mirror completed script-writer generation into PostgreSQL ai_tool_generations (non-fatal if DB unavailable)
      void insertToolGeneration({
        userId,
        projectId: projectId || null,
        toolId: tool.id,
        title: String(output?.suggestedTitle || input?.rawIdea || input?.brief || 'Generated Script').slice(0, 120),
        status: 'completed',
        inputJson: {
          prompt: String(input?.rawIdea || input?.brief || ''),
          videoType: input?.videoType || null,
          tone: input?.tone || null,
          targetDurationSec: input?.targetDurationSec || null,
          mode: input?.mode || 'draft',
          jobId: job.id,
        },
        outputJson: output || {},
        assetUrls: [],
        creditsUsed: chargedCredits,
        provider: fallbackUsed ? 'offline-fallback' : 'deepseek',
        model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      }).catch((err) => {
        console.warn('[tools/jobs/run] PostgreSQL mirror skipped:', err instanceof Error ? err.message : String(err));
      });
      return NextResponse.json({ ok: true, job });
    }

    // video-studio legacy runner record (actual media rendering runs interactively in VoiceLedDemoWorkspace)
    await settleOrReleaseToolCredits({
      userId,
      jobId,
      toolId: tool.id,
      reservationId: reservation.reservationId,
      reservedCredits: estimatedCredits,
      actualChargedCredits: 0,
      storageBackend: reservation.storageBackend,
      reason: 'Recorded legacy video-studio session job (credits billed per provider step)',
    });
    job = {
      ...job,
      status: 'completed',
      output: {
        title: String(input.title || 'Video Studio Production'),
        summary: String(input.summary || 'Interactive legacy video-studio session logged'),
        legacyRunner: true,
        ...(input.output && typeof input.output === 'object' ? (input.output as Record<string, unknown>) : {}),
      },
      chargedCredits: 0,
      providerCalls,
      finishedAt: new Date().toISOString(),
      storageBackend: reservation.storageBackend,
    };
    saveToolJob(job);
    return NextResponse.json({ ok: true, legacyRunner: true, job });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    await settleOrReleaseToolCredits({
      userId,
      jobId,
      toolId: tool.id,
      reservationId: reservation.reservationId,
      reservedCredits: estimatedCredits,
      actualChargedCredits: 0,
      storageBackend: reservation.storageBackend,
      reason: `Released on error: ${msg.slice(0, 80)}`,
    });
    job = {
      ...job,
      status: 'failed',
      error: msg,
      chargedCredits: 0,
      providerCalls,
      finishedAt: new Date().toISOString(),
      storageBackend: reservation.storageBackend,
    };
    saveToolJob(job);
    return NextResponse.json({ ok: false, error: msg, job }, { status: 500 });
  }
}
