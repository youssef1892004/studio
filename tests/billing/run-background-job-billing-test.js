const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const originalResolveFilename = Module._resolveFilename;
const originalLoad = Module._load;
const srcRoot = path.resolve(__dirname, '../../src');

process.env.HASURA_ADMIN_SECRET = 'mock-test-admin-secret';
process.env.HASURA_GRAPHQL_URL = 'http://127.0.0.1:59999/v1/graphql';
process.env.DEEPSEEK_API_KEY = 'sk-mock-test-key-never-called';
process.env.ELEVENLABS_API_KEY = 'el-mock-test-key-never-called';
process.env.DEEPINFRA_API_KEY = 'di-mock-test-key-never-called';

// Block any accidental external HTTP fetch during tests
globalThis.fetch = async (url) => {
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_BILLING_TEST: ${String(url)}`);
};

const testAuthState = {
  currentUserId: '11111111-1111-4111-8111-111111111111',
  authorized: true,
};

const providerSpy = {
  creativeBrainPlanCalls: 0,
  assetIntelligenceCalls: 0,
  sceneDirectorCalls: 0,
  onCreativeBrainPlan: null,
  onAssetIntelligence: null,
  onSceneDirector: null,
};

globalThis.__BILLING_TEST_HARNESS__ = {
  testAuthState,
  providerSpy,
};

class MockCreativeBrainError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CreativeBrainError';
    this.code = code;
  }
}

class MockVoiceUnavailableError extends Error {
  constructor(code, messageEn, messageAr, voiceId) {
    super(messageEn);
    this.name = 'VoiceUnavailableError';
    this.code = code;
    this.messageEn = messageEn;
    this.messageAr = messageAr;
    this.voiceId = voiceId;
  }
}

const mockedModules = {
  '@/lib/project-auth': {
    getUserId: () => testAuthState.currentUserId,
    verifyProjectOwnership: async (_req, projectId) => ({
      authorized: testAuthState.authorized,
      userId: testAuthState.currentUserId,
      projectId,
      status: testAuthState.authorized ? 200 : 401,
      error: testAuthState.authorized ? undefined : 'Unauthorized',
    }),
  },
  '@/server/ai/usage': {
    DEEPSEEK_RATES: {
      CACHE_HIT_INPUT: 0.003625 / 1_000_000,
      CACHE_MISS_INPUT: 0.435 / 1_000_000,
      OUTPUT: 0.87 / 1_000_000,
    },
    calculateDeepSeekCost: () => ({
      inputCacheHitCost: 0,
      inputCacheMissCost: 0.001,
      outputCost: 0.001,
      totalCost: 0.002,
    }),
    recordAIUsage: async () => {},
  },
  '@/server/ai/creative-brain/creative-plan-idempotency': {
    computeCreativePlanFingerprint: () => 'mock_fingerprint_123',
    findCachedCompletedPlan: async () => null,
    acquireOrJoinPlanRequest: async () => ({ status: 'acquired' }),
    markPlanRequestCompleted: async () => {},
    markPlanRequestFailed: async () => {},
  },
  '@/server/ai/creative-brain/CreativeBrainService': {
    CreativeBrainError: MockCreativeBrainError,
    resolveCreativeBrainModel: () => 'deepseek-chat',
    CreativeBrainService: {
      generateProductionPlan: async (briefInput, options) => {
        providerSpy.creativeBrainPlanCalls += 1;
        if (providerSpy.onCreativeBrainPlan) {
          return providerSpy.onCreativeBrainPlan(briefInput, options);
        }
        return {
          attempts: 1,
          validation: { valid: true, errors: [], warnings: [] },
          telemetry: {
            promptTokens: 500,
            completionTokens: 400,
            totalTokens: 900,
            promptCacheHitTokens: 0,
            promptCacheMissTokens: 500,
            providerCalls: 1,
            retryCount: 0,
            latencyMs: 50,
          },
          plan: {
            schemaVersion: '1.0.0',
            planId: 'plan_mock_001',
            title: 'Mock Plan',
            createdAt: new Date().toISOString(),
            language: 'ar',
            aspectRatio: '16:9',
            totalDurationSec: 20,
            requestedDurationSec: 20,
            creativeDirection: { overallCreativeConcept: 'Mock concept' },
            scenes: [
              {
                sceneId: 's1',
                sceneNumber: 1,
                title: 'Scene 1',
                narrativeRole: 'hook',
                visualConcept: 'Concept 1',
                durationSec: 10,
                narration: { hasVoiceover: true, spokenScript: 'مرحباً بكم في المشهد الأول من الفيديو' },
              },
              {
                sceneId: 's2',
                sceneNumber: 2,
                title: 'Scene 2',
                narrativeRole: 'cta',
                visualConcept: 'Concept 2',
                durationSec: 10,
                narration: { hasVoiceover: true, spokenScript: 'شكراً للمشاهدة في المشهد الثاني' },
              },
            ],
            modelAttribution: {
              requestedModel: 'deepseek-chat',
              returnedModel: 'deepseek-chat',
              promptTokens: 500,
              completionTokens: 400,
              totalTokens: 900,
              attempts: 1,
            },
          },
        };
      },
      reviseSingleScene: async (params) => {
        providerSpy.creativeBrainPlanCalls += 1;
        if (providerSpy.onCreativeBrainPlan) {
          return providerSpy.onCreativeBrainPlan(params.input, params);
        }
        throw new Error('Unexpected reviseSingleScene in mock');
      },
    },
  },
  '@/server/ai/creative-brain/CreativeAssetIntelligenceService': {
    CreativeAssetIntelligenceService: {
      resolveAndCompilePlan: async (plan, options) => {
        providerSpy.assetIntelligenceCalls += 1;
        if (providerSpy.onAssetIntelligence) {
          return providerSpy.onAssetIntelligence(plan, options);
        }
        throw new Error('onAssetIntelligence handler not configured for test');
      },
    },
  },
  '@/server/adapters/ElevenLabsAdapter': {
    VoiceUnavailableError: MockVoiceUnavailableError,
    ElevenLabsAdapter: class {
      async generateSpeech() {
        throw new Error('FORBIDDEN_REAL_ELEVENLABS_CALL');
      }
    },
  },
  '@/server/ai/director/SceneDirectorService': {
    SceneDirectorService: {
      generateScenePlan: async (...args) => {
        providerSpy.sceneDirectorCalls += 1;
        if (providerSpy.onSceneDirector) {
          return providerSpy.onSceneDirector(...args);
        }
        throw new Error('FORBIDDEN_UNMETERED_SCENE_DIRECTOR_CALL');
      },
      generateStoryboardDraft: async (...args) => {
        providerSpy.sceneDirectorCalls += 1;
        if (providerSpy.onSceneDirector) {
          return providerSpy.onSceneDirector(...args);
        }
        throw new Error('FORBIDDEN_UNMETERED_STORYBOARD_CALL');
      },
      produceMediaForPlan: async (...args) => {
        providerSpy.sceneDirectorCalls += 1;
        if (providerSpy.onSceneDirector) {
          return providerSpy.onSceneDirector(...args);
        }
        throw new Error('FORBIDDEN_UNMETERED_PRODUCE_MEDIA_CALL');
      },
    },
  },
};

Module._load = function (request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(mockedModules, request)) {
    return mockedModules[request];
  }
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

require('./background-job-billing.test.ts');
