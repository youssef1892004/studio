/**
 * Muejam Studio — AI Creative Brain DeepSeek V4 Pro Verification
 *
 * Verifies:
 * 1. Global AI Director provider config remains untouched (`deepseek-chat` in `.env.local`).
 * 2. AI Creative Brain targets `deepseek-v4-pro` cleanly via `resolveCreativeBrainModel()`.
 * 3. `MODEL_MISMATCH` fails explicitly whenever API returns a different or missing model.
 * 4. Runs ONE real creative brief against `deepseek-v4-pro`, validates full schema output,
 *    confirms `returned_model === 'deepseek-v4-pro'`, and saves artifact for comparison vs Flash.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  CREATIVE_BRAIN_TARGET_MODEL,
  CreativeBrainError,
  CreativeBrainService,
  resolveCreativeBrainModel,
} from '@/server/ai/creative-brain/CreativeBrainService';
import { DeepSeekProvider } from '@/server/providers/llm/DeepSeekProvider';
import { ILLMProvider } from '@/server/providers/llm/ILLMProvider';
import {
  serializeCreativeProductionPlan,
  validateCreativeProductionPlan,
} from '@/lib/creative-brain/validator';
import { summarizeCreativePlanMetrics } from '@/lib/creative-brain/handoff';
import { CreativeBriefInput } from '@/lib/creative-brain/types';

const OUT_DIR =
  process.env.CREATIVE_BRAIN_OUT_DIR ||
  path.resolve(__dirname, 'output');

async function run() {
  console.log('==================================================================');
  console.log('Muejam Studio — DeepSeek V4 Pro Creative Brain Verification');
  console.log('==================================================================\n');

  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Protect Global AI Director Configuration
  const globalProvider = new DeepSeekProvider();
  const globalConfiguredModel = globalProvider.getConfiguredModel();
  assert.strictEqual(
    globalConfiguredModel,
    'deepseek-chat',
    `Expected global AI Director provider to remain on deepseek-chat, got "${globalConfiguredModel}"`
  );
  console.log(`[PASS] Global AI Director provider untouched: getConfiguredModel() === "${globalConfiguredModel}"`);

  // 2. Verify AI Creative Brain Model Configuration === deepseek-v4-pro
  const creativeBrainModel = resolveCreativeBrainModel();
  assert.strictEqual(creativeBrainModel, 'deepseek-v4-pro');
  assert.strictEqual(CREATIVE_BRAIN_TARGET_MODEL, 'deepseek-v4-pro');
  console.log(`[PASS] Creative Brain configured model === "${creativeBrainModel}"`);

  // 3. Verify Explicit MODEL_MISMATCH Failure Guardrail (No Silent Acceptance/Fallback)
  const testBrief: CreativeBriefInput = {
    brief:
      'Product launch announcement for Ghaymah Cloud GPU Orchestrator: sub-second cold-start autoscaling for AI inference clusters, live telemetry cost heatmaps, and single-command Kubernetes H100 deployment without DevOps bottlenecks.',
    targetAudience: 'Staff Infrastructure Engineers, ML Platform Leads, and Startup CTOs',
    videoPurpose: 'Technical developer product launch & architectural proof',
    language: 'en',
    durationSec: 35,
    platform: 'youtube',
    aspectRatio: '16:9',
    brandIdentity: {
      brandName: 'Ghaymah Cloud',
      websiteUrl: 'https://ghaymah.cloud',
      toneOfVoice: 'Crisp, engineering-first, empirically grounded',
      primaryColor: '#00B4D8',
      accentColor: '#10B981',
    },
    visualPreferences: {
      aestheticDirection: 'Architectural Swiss telemetry grids, terminal typography, sharp isometric depth cues',
      pacingPreference: 'energetic',
      colorMood: 'Midnight slate canvas with electric cyan and emerald status pulse',
    },
    availableAssets: [
      {
        id: 'asset_k8s_dash',
        name: 'gpu-cluster-telemetry-ui.png',
        mediaType: 'image',
        role: 'ui_screen',
        description: 'Live cluster autoscaler dashboard showing 380ms cold start and GPU utilization curves',
      },
    ],
  };

  for (const wrongModel of ['deepseek-flash', '']) {
    const mismatchProvider: ILLMProvider = {
      async generateCompletion() {
        return '{}';
      },
      async generateCompletionWithUsage(_msgs, _json, opts) {
        return {
          content: JSON.stringify({ title: 'spoofed' }),
          requestedModel: opts?.model || 'deepseek-v4-pro',
          returnedModel: wrongModel || undefined,
          model: wrongModel || undefined,
          provider: 'deepseek',
          latencyMs: 12,
        };
      },
    };

    let caughtMismatch = false;
    let errMsg = '';
    try {
      await CreativeBrainService.generateProductionPlan(testBrief, {
        provider: mismatchProvider,
        maxAttempts: 2,
      });
    } catch (err) {
      if (err instanceof CreativeBrainError && err.code === 'MODEL_MISMATCH') {
        caughtMismatch = true;
        errMsg = err.message;
      }
    }
    assert.strictEqual(
      caughtMismatch,
      true,
      `Expected MODEL_MISMATCH when API returns "${wrongModel}", but did not fail explicitly`
    );
    console.log(`[PASS] Explicit MODEL_MISMATCH thrown for returned_model="${wrongModel || '(missing)'}": ${errMsg}`);
  }

  // 4. Execute ONE Real Creative Brief via DeepSeek V4 Pro
  console.log('\nExecuting SINGLE live Creative Brain brief using deepseek-v4-pro (Brief B: Ghaymah Cloud GPU)...');
  const result = await CreativeBrainService.generateProductionPlan(testBrief, {
    maxAttempts: 3,
  });

  const { plan, validation } = result;
  assert.strictEqual(validation.valid, true, `V4 Pro plan failed validation: ${JSON.stringify(validation.errors)}`);
  assert.strictEqual(
    plan.modelAttribution.requestedModel,
    'deepseek-v4-pro',
    `Expected requestedModel=deepseek-v4-pro, got ${plan.modelAttribution.requestedModel}`
  );
  assert.strictEqual(
    plan.modelAttribution.returnedModel,
    'deepseek-v4-pro',
    `Expected API returnedModel=deepseek-v4-pro, got ${plan.modelAttribution.returnedModel}`
  );
  assert.strictEqual(plan.modelAttribution.model, 'deepseek-v4-pro');

  const outFile = path.join(OUT_DIR, 'creative_plan_v4_pro_brief_b.json');
  fs.writeFileSync(outFile, serializeCreativeProductionPlan(plan), 'utf8');

  const summary = summarizeCreativePlanMetrics(plan);
  console.log('\n[PASS] Live DeepSeek V4 Pro Generation Confirmed:');
  console.log(`  requested_model : ${plan.modelAttribution.requestedModel}`);
  console.log(`  returned_model  : ${plan.modelAttribution.returnedModel}`);
  console.log(`  title           : "${summary.title}"`);
  console.log(`  scenes          : ${summary.sceneCount} scenes (${plan.totalDurationSec}s)`);
  console.log(`  tokens          : prompt=${plan.modelAttribution.promptTokens}, completion=${plan.modelAttribution.completionTokens}, reasoning=${plan.modelAttribution.reasoningTokens ?? 0}, total=${plan.modelAttribution.totalTokens}`);
  console.log(`  latencyMs       : ${plan.modelAttribution.latencyMs}ms (attempts=${plan.modelAttribution.attempts})`);
  console.log(`  narrativeArc    : ${summary.narrativeArc}`);
  console.log(`  pacingProfile   : ${summary.pacingProfile}`);
  console.log(`  savedFile       : ${outFile}`);
}

run().catch((err) => {
  console.error('\n❌ V4 PRO VERIFICATION FAILED:', err);
  process.exit(1);
});
