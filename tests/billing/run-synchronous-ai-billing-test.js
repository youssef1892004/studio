/**
 * Zero-network harness for synchronous AI route billing tests.
 * - All paid providers (DeepSeek/OpenAI SDK, DeepInfra, ElevenLabs) are mocked.
 * - credits.service is replaced by an in-memory wallet/ledger emulator (no Hasura/PG).
 * - globalThis.fetch is hard-blocked.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const ts = require('typescript');

const originalResolveFilename = Module._resolveFilename;
const originalLoad = Module._load;
const srcRoot = path.resolve(__dirname, '../../src');
const creditsServicePath = path.join(srcRoot, 'server', 'credits', 'credits.service.ts');

process.env.HASURA_ADMIN_SECRET = 'mock-test-admin-secret';
process.env.HASURA_GRAPHQL_URL = 'http://127.0.0.1:59999/v1/graphql';
process.env.DEEPSEEK_API_KEY = 'sk-mock-test-key-never-called';
process.env.ELEVENLABS_API_KEY = 'el-mock-test-key-never-called';
process.env.DEEPINFRA_API_KEY = 'di-mock-test-key-never-called';

globalThis.fetch = async (url) => {
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_BILLING_TEST: ${String(url)}`);
};

// ---------------------------------------------------------------------------
// Shared harness state
// ---------------------------------------------------------------------------
const auth = { userId: '11111111-1111-4111-8111-111111111111', authorized: true };
const events = []; // ordered log: 'reserve:<op>', 'provider:<name>', 'consume', 'release'
const providers = {
  calls: {},
  handlers: {},
};
function providerCall(name, ...args) {
  providers.calls[name] = (providers.calls[name] || 0) + 1;
  events.push(`provider:${name}`);
  const h = providers.handlers[name];
  if (!h) throw new Error(`No mock handler configured for provider ${name}`);
  return h(...args);
}

// In-memory credits emulator (single-threaded JS => each op is atomic)
const wallet = { monthly: 100, used: 0, reserved: 0 };
const reservations = new Map();
const ledger = [];

const creditsMock = {
  reserveCredits: async (userId, operation, requested, referenceId) => {
    const safe = Math.max(1, Math.ceil(Number(requested) || 0));
    events.push(`reserve:${operation}`);
    const status = { monthlyCredits: wallet.monthly, usedCredits: wallet.used, reservedCredits: wallet.reserved };
    if (!userId) return { allowed: false, reason: 'UNAUTHENTICATED', requestedCredits: safe, status };
    if (wallet.used + wallet.reserved + safe > wallet.monthly) {
      return { allowed: false, reason: 'CREDITS_LIMIT_REACHED', requestedCredits: safe, status };
    }
    const id = crypto.randomUUID();
    reservations.set(id, { id, userId, operation, credits: safe, status: 'reserved', referenceId });
    wallet.reserved += safe;
    ledger.push({ type: 'reserve', id, operation, credits: safe });
    return { allowed: true, reservationId: id, requestedCredits: safe, status };
  },
  settleCreditsStrict: async (id, actual, metadata) => {
    const r = reservations.get(id);
    if (!r) return { success: false, reason: 'NOT_FOUND' };
    if (r.status !== 'reserved') return { success: true, idempotent: true };
    const used = Math.max(0, Math.min(r.credits, Math.ceil(Number(actual) || 0)));
    r.status = 'settled';
    wallet.reserved -= r.credits;
    wallet.used += used;
    ledger.push({ type: 'consume', id, operation: r.operation, credits: used, metadata });
    events.push('consume');
    return { success: true };
  },
  releaseCreditsStrict: async (id, reason) => {
    const r = reservations.get(id);
    if (!r) return { success: false, reason: 'NOT_FOUND' };
    if (r.status !== 'reserved') return { success: true, idempotent: true };
    r.status = 'released';
    wallet.reserved -= r.credits;
    ledger.push({ type: 'release', id, operation: r.operation, credits: r.credits, reason });
    events.push('release');
    return { success: true };
  },
};
creditsMock.settleCredits = async (...a) => { await creditsMock.settleCreditsStrict(...a); };
creditsMock.releaseCredits = async (...a) => { await creditsMock.releaseCreditsStrict(...a); };

function resetHarness({ monthly = 100 } = {}) {
  wallet.monthly = monthly; wallet.used = 0; wallet.reserved = 0;
  reservations.clear(); ledger.length = 0; events.length = 0;
  providers.calls = {}; providers.handlers = {};
  auth.authorized = true; auth.userId = '11111111-1111-4111-8111-111111111111';
  projectBlocks.value = null;
}

const projectBlocks = { value: null };
const MOCK_AUDITION_SCRIPT = 'أهلاً بيكم، ده صوت تجريبي لاختبار الأداء باللهجة المصرية.';

class MockVoiceUnavailableError extends Error {
  constructor(code, messageEn, messageAr, voiceId) {
    super(messageEn); this.code = code; this.messageEn = messageEn; this.messageAr = messageAr; this.voiceId = voiceId;
  }
}

const mockedModules = {
  '@/lib/project-auth': {
    getUserId: () => auth.userId,
    verifyProjectOwnership: async (_req, projectId) => auth.authorized
      ? { authorized: true, userId: auth.userId, projectId, status: 200 }
      : { authorized: false, userId: auth.userId, status: 403, error: 'Forbidden: project not owned by user' },
  },
  '@/lib/server-auth': { getUserId: () => auth.userId },
  '@/server/ai/usage': {
    calculateDeepSeekCost: () => ({ inputCacheHitCost: 0, inputCacheMissCost: 0.001, outputCost: 0.001, totalCost: 0.002 }),
    recordAIUsage: async () => {},
  },
  '@/server/ai/editing/text/TextEditingService': {
    TextEditingService: class {
      async editExistingText(body) { return providerCall('deepseek_text_edit', body); }
      async generateSceneTitles(body) { return providerCall('deepseek_titles', body); }
    },
  },
  '@/server/ai/motion-graphics/motion-generator.service': {
    MotionGeneratorService: class {
      async generateScene(req) { return providerCall('motion_author', req); }
    },
  },
  openai: {
    OpenAI: class {
      constructor() {
        this.chat = { completions: { create: async (p) => providerCall('deepseek_thumbnail', p) } };
      }
    },
  },
  '@/lib/voice/egyptian-voice-catalog': { STANDARD_EGYPTIAN_AUDITION_SCRIPT: MOCK_AUDITION_SCRIPT },
  '@/server/adapters/ElevenLabsAdapter': {
    VoiceUnavailableError: MockVoiceUnavailableError,
    ElevenLabsAdapter: class { async generateSpeech() { throw new Error('FORBIDDEN_REAL_ELEVENLABS_CALL'); } },
  },
  '@/server/voice/EgyptianVoiceCatalogService': {
    EgyptianVoiceCatalogService: {
      peekCachedAuditionSample: async (voiceId) => providerCall('s3_audition_peek', voiceId),
      generateOrReuseAuditionSample: async (p) => providerCall('elevenlabs_audition', p),
    },
  },
  '@/server/providers/vision/DeepInfraVisionProvider': {
    DeepInfraVisionProvider: class {
      async analyzeReferenceVideoStyle(input) { return providerCall('deepinfra_vision_video', input); }
      getUsageStats() { return { calls: 1, promptTokens: 1200, completionTokens: 300, totalTokens: 1500 }; }
    },
  },
  '@/server/creation-chat/creation-jobs-db': {
    readProjectBlocksRawSql: async () => projectBlocks.value,
    mergeProjectAiMetadataAtomic: async () => ({ ok: true }),
  },
  '@/lib/creation-chat/asset-dedup': {
    CURRENT_ASSET_ANALYSIS_VERSION: 'v-test',
    buildAnalysisDedupKey: (p) => `${p.projectId}|${p.assetId || ''}|${p.contentHash || ''}|${p.analysisVersion}`,
    findMatchingAnalysis: ({ analyses, contentHash }) =>
      Object.values(analyses || {}).find((a) => a && a.contentHash === contentHash) || null,
  },
  '@/lib/creation-chat/cost-accounting': {
    calculateVisionCostUsd: (p, c) => p * 0.1e-6 + c * 0.3e-6,
  },
  '@/lib/creative-brain/validator': {
    validateCreativeProductionPlan: () => ({ valid: true, errors: [], warnings: [] }),
  },
  '@/server/ai/creative-brain/CreativeAssetIntelligenceService': {
    CreativeAssetIntelligenceService: {
      resolveAndCompilePlan: async (plan, options) => providerCall('asset_intelligence', plan, options),
    },
  },
  '@/server/providers/llm/LLMProviderFactory': {
    LLMProviderFactory: {
      getProvider: () => ({
        generateCompletionWithUsage: async (m) => providerCall('deepseek_rewrite', m),
        generateCompletion: async () => { throw new Error('unexpected'); },
      }),
    },
  },
};

globalThis.__SYNC_BILLING_HARNESS__ = {
  auth, events, providers, wallet, reservations, ledger, resetHarness, projectBlocks, MOCK_AUDITION_SCRIPT,
};

Module._load = function (request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(mockedModules, request)) {
    return mockedModules[request];
  }
  try {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (resolved === creditsServicePath) return creditsMock;
  } catch {}
  return originalLoad.apply(this, arguments);
};

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    const mapped = path.join(srcRoot, request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

require.extensions['.ts'] = function (mod, filename) {
  const content = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      resolveJsonModule: true,
      jsx: ts.JsxEmit.React,
    },
    fileName: filename,
  });
  mod._compile(compiled.outputText, filename);
};

require('./synchronous-ai-billing.test.ts');
