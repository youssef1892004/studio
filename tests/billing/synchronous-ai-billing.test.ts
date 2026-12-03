import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { calculateOperationCredits, calculateVoiceGenerationCredits } from '@/server/credits/credits.pricing';
import { acquireSynchronousCreditGuard } from '@/server/credits/synchronous-ai-billing';
import { POST as postTextSuggest } from '@/app/api/ai/editing/text/suggest/route';
import { POST as postMotion } from '@/app/api/ai/motion-graphics/route';
import { POST as postThumbnailBrief } from '@/app/api/ai/thumbnail/brief/route';
import { POST as postAudition } from '@/app/api/voice/egyptian-catalog/audition/route';
import { POST as postAnalyzeRefVideo } from '@/app/api/ai/director/analyze-reference-video/route';
import { POST as postResolveAssets } from '@/app/api/ai/creative-brain/resolve-assets/route';
import { POST as postRewriteScript } from '@/app/api/ai/rewrite-script/route';

const H: any = (globalThis as any).__SYNC_BILLING_HARNESS__;
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';

function req(body: any): NextRequest {
  return new NextRequest('http://localhost/api/test', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const consumes = () => H.ledger.filter((l: any) => l.type === 'consume');
const releases = () => H.ledger.filter((l: any) => l.type === 'release');
const reserves = () => H.ledger.filter((l: any) => l.type === 'reserve');
const providerTotal = () => Object.values(H.providers.calls).reduce((a: number, b: any) => a + b, 0);

const textSuggestBody = { projectId: PROJECT_ID, originalText: 'نص تجريبي', operation: 'rewrite' };
const textEditResult = {
  originalText: 'نص تجريبي', proposedText: 'نص محسن', operation: 'rewrite',
  explanation: 'ok', language: 'ar', charCountOriginal: 9, charCountProposed: 7,
};

const S1 = 'مرحباً بكم في المشهد الأول من الفيديو التجريبي';
const S2 = 'شكراً للمشاهدة في المشهد الثاني والأخير من الفيديو';
const plan = {
  scenes: [
    { sceneNumber: 1, audioInstructions: { narration: { hasVoiceover: true, spokenScript: S1 } } },
    { sceneNumber: 2, audioInstructions: { narration: { hasVoiceover: true, spokenScript: S2 } } },
  ],
};

const results: { name: string; ok: boolean; err?: string }[] = [];
async function scenario(name: string, fn: () => Promise<void>) {
  H.resetHarness();
  try {
    await fn();
    assert.equal(H.wallet.reserved, 0, 'reservedCredits must return to 0');
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (e: any) {
    results.push({ name, ok: false, err: e?.stack || String(e) });
    console.log(`  FAIL  ${name}\n${e?.stack || e}`);
  }
}

(async () => {
  console.log('Synchronous AI billing — mocked regression suite (zero network)\n');

  await scenario('1. Zero-credit user is rejected before any provider call', async () => {
    H.resetHarness({ monthly: 0 });
    const res = await postTextSuggest(req(textSuggestBody));
    assert.equal(res.status, 429);
    const json = await res.json();
    assert.equal(json.code, 'CREDITS_LIMIT_REACHED');
    assert.equal(providerTotal(), 0);
    assert.equal(reserves().length, 0);
  });

  await scenario('2. Insufficient credits trigger zero provider calls (resolve-assets)', async () => {
    H.resetHarness({ monthly: 8 });
    const required = calculateOperationCredits('video_production') +
      calculateVoiceGenerationCredits(S1) + calculateVoiceGenerationCredits(S2);
    assert.ok(required > 8);
    const res = await postResolveAssets(req({ plan, projectId: PROJECT_ID }));
    assert.equal(res.status, 429);
    assert.equal(H.providers.calls.asset_intelligence || 0, 0);
    assert.equal(H.wallet.used, 0);
  });

  await scenario('3. Reservation occurs strictly before provider invocation', async () => {
    H.providers.handlers.deepseek_text_edit = async () => textEditResult;
    H.providers.handlers.motion_author = async () => ({ providerUsed: 'deepseek-chat', document: {}, elementCount: 3 });
    await postTextSuggest(req(textSuggestBody));
    await postMotion(req({ prompt: 'مشهد افتتاحي', projectId: PROJECT_ID }));
    const iReserve1 = H.events.indexOf('reserve:rewrite_script');
    const iProv1 = H.events.indexOf('provider:deepseek_text_edit');
    const iReserve2 = H.events.indexOf('reserve:motion_graphics');
    const iProv2 = H.events.indexOf('provider:motion_author');
    assert.ok(iReserve1 >= 0 && iReserve1 < iProv1, `events: ${H.events}`);
    assert.ok(iReserve2 >= 0 && iReserve2 < iProv2, `events: ${H.events}`);
  });

  await scenario('4. Cache hits incur zero reservations/charges', async () => {
    // a) S3 audition cache hit
    H.providers.handlers.s3_audition_peek = async () => ({ auditionUrl: 'https://cached', reused: true, charactersUsed: 0 });
    const a = await postAudition(req({ voiceId: 'voice_eg_1' }));
    assert.equal(a.status, 200);
    assert.equal((await a.json()).reused, true);
    assert.equal(H.providers.calls.elevenlabs_audition || 0, 0);
    // b) reference-video project cache hit
    H.projectBlocks.value = { aiMetadata: { assetAnalyses: { v1: { contentHash: 'abc', videoStyleProfile: { k: 1 } } } } };
    const b = await postAnalyzeRefVideo(req({ projectId: PROJECT_ID, contentHash: 'abc', contactSheetDataUri: 'data:image/jpeg;base64,AAA' }));
    assert.equal((await b.json()).cached, true);
    // c) reference-video in-memory cache hit after one paid run
    H.providers.handlers.deepinfra_vision_video = async () => ({ visualStyle: { styleFamily: 'tech' } });
    const c1 = await postAnalyzeRefVideo(req({ contentHash: 'memhash', contactSheetDataUri: 'data:image/jpeg;base64,BBB' }));
    assert.equal((await c1.json()).cached, false);
    const c2 = await postAnalyzeRefVideo(req({ contentHash: 'memhash', contactSheetDataUri: 'data:image/jpeg;base64,BBB' }));
    assert.equal((await c2.json()).cached, true);
    assert.equal(H.providers.calls.deepinfra_vision_video, 1);
    assert.equal(reserves().length, 1, 'only the single paid run reserves');
    assert.equal(H.wallet.used, calculateOperationCredits('analyze_reference_video'));
  });

  await scenario('5. Success settles exactly once with exact credits', async () => {
    H.providers.handlers.deepseek_text_edit = async () => textEditResult;
    const res = await postTextSuggest(req(textSuggestBody));
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.result.proposedText, 'نص محسن'); // response contract preserved
    assert.equal(consumes().length, 1);
    assert.equal(H.wallet.used, calculateOperationCredits('rewrite_script'));
    assert.equal(consumes()[0].metadata.billingBasis, 'fixed_operation_credits');
  });

  await scenario('6. Provider failure / deterministic fallback releases all credits', async () => {
    H.providers.handlers.motion_author = async () => ({ providerUsed: 'semantic_creative_synthesis', document: {} });
    const m = await postMotion(req({ prompt: 'x' }));
    assert.equal(m.status, 200);
    H.providers.handlers.deepseek_thumbnail = async () => { throw new Error('DeepSeek 500'); };
    const t = await postThumbnailBrief(req({ projectId: PROJECT_ID, projectTitle: 'عنوان' }));
    assert.equal((await t.json()).source, 'contextual-heuristic-engine');
    H.providers.handlers.deepinfra_vision_video = async () => { throw new Error('upstream timed out'); };
    const v = await postAnalyzeRefVideo(req({ contentHash: 'failhash', contactSheetDataUri: 'data:image/jpeg;base64,CCC' }));
    assert.equal(v.status, 504);
    H.providers.handlers.s3_audition_peek = async () => null;
    H.providers.handlers.elevenlabs_audition = async () => { throw new Error('ElevenLabs 500'); };
    const a = await postAudition(req({ voiceId: 'voice_eg_2' }));
    assert.equal(a.status, 500);
    assert.equal(reserves().length, 4);
    assert.equal(releases().length, 4);
    assert.equal(consumes().length, 0);
    assert.equal(H.wallet.used, 0);
  });

  await scenario('7. Partial success then failure charges only verified usage', async () => {
    H.providers.handlers.asset_intelligence = async (_plan: any, options: any) => {
      options.onProgress({
        checkpoint: {
          voiceoverResolutions: [{ sceneNumber: 1, status: 'resolved', reusedFromS3: false, spokenScript: S1 }],
          visualDecisions: [],
        },
      });
      throw new Error('Scene 2 voiceover provider failed');
    };
    const res = await postResolveAssets(req({ plan, projectId: PROJECT_ID }));
    assert.equal(res.status, 500);
    assert.equal(consumes().length, 1);
    assert.equal(H.wallet.used, calculateVoiceGenerationCredits(S1));
    const reserved = reserves()[0].credits;
    assert.ok(reserved > H.wallet.used, 'unused Scene 2 + op credits were released');
  });

  await scenario('8. Concurrent settle/release and coalesced requests cannot double-settle', async () => {
    const g = await acquireSynchronousCreditGuard({ userId: H.auth.userId, operation: 'chat_test', requiredCredits: 10 });
    assert.ok(g.ok);
    const guard = (g as any).guard;
    await Promise.all([
      guard.settleVerifiedOnce(10), guard.settleVerifiedOnce(10), guard.releaseOnce('x'),
      guard.settleVerifiedOnce(7), guard.releaseOnce('y'),
    ]);
    assert.equal(consumes().length + releases().length, 1);
    assert.equal(H.wallet.used, 10);
    // Coalesced follower on in-flight reference-video analysis
    let resolveProvider: (v: any) => void = () => {};
    H.providers.handlers.deepinfra_vision_video = () => new Promise((r) => { resolveProvider = r; });
    const leader = postAnalyzeRefVideo(req({ contentHash: 'coal', contactSheetDataUri: 'data:image/jpeg;base64,DDD' }));
    while (!H.providers.calls.deepinfra_vision_video) await sleep(2);
    const follower = postAnalyzeRefVideo(req({ contentHash: 'coal', contactSheetDataUri: 'data:image/jpeg;base64,DDD' }));
    await sleep(10);
    resolveProvider({ visualStyle: { styleFamily: 'tech' } });
    const [l, f] = await Promise.all([leader, follower]);
    assert.equal(l.status, 200); assert.equal(f.status, 200);
    assert.equal((await f.json()).deduplicated, true);
    assert.equal(H.providers.calls.deepinfra_vision_video, 1);
    assert.equal(consumes().length, 2, '1 guard settle + 1 leader settle; follower charged 0');
  });

  await scenario('9. Ownership/auth failures trigger no reservation or provider call', async () => {
    H.auth.authorized = false;
    const r1 = await postTextSuggest(req(textSuggestBody));
    const r2 = await postThumbnailBrief(req({ projectId: PROJECT_ID, projectTitle: 't' }));
    const r3 = await postResolveAssets(req({ plan, projectId: PROJECT_ID }));
    for (const r of [r1, r2, r3]) assert.equal(r.status, 403);
    H.auth.authorized = true;
    H.auth.userId = null;
    const r4 = await postAudition(req({ voiceId: 'v' }));
    const r5 = await postMotion(req({ prompt: 'x' }));
    assert.equal(r4.status, 401); assert.equal(r5.status, 401);
    assert.equal(reserves().length, 0);
    assert.equal(providerTotal(), 0);
  });

  await scenario('10. Already-billed route is not double-charged', async () => {
    H.providers.handlers.deepseek_rewrite = async () => ({
      content: JSON.stringify({ rewrittenScript: 'x', changesSummary: [], estimatedBeforeScore: 1, estimatedAfterScore: 2, estimatedDuration: 3 }),
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    });
    const r = await postRewriteScript(req({ mode: 'improve', rewriteContext: { transcriptText: 'نص' }, projectId: PROJECT_ID }));
    assert.equal(r.status, 200);
    assert.equal(reserves().length, 1);
    assert.equal(consumes().length, 1);
    assert.equal(H.wallet.used, 10);
    H.providers.handlers.deepseek_text_edit = async () => textEditResult;
    await postTextSuggest(req(textSuggestBody));
    assert.equal(reserves().length, 2, 'exactly one reservation per request');
    assert.equal(consumes().length, 2);
  });

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} scenarios passed`);
  console.log(`Paid provider network calls: 0 (fetch hard-blocked; all providers mocked)`);
  process.exit(passed === results.length ? 0 : 1);
})();
