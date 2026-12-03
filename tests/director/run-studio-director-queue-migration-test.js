/**
 * Zero-network runner for P1-C Studio AI Director Queue Migration Regression Suite (14 Scenarios).
 * Hard-blocks `globalThis.fetch` so zero paid external APIs or production databases can ever be reached.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const originalResolveFilename = Module._resolveFilename;
const originalLoad = Module._load;
const srcRoot = path.resolve(__dirname, '../../src');
const mockCreativeProductionPlan = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../scratch/ghaymah_v4_pro_import_ready.json'), 'utf8')
);

process.env.HASURA_ADMIN_SECRET = 'mock-test-admin-secret';
process.env.HASURA_GRAPHQL_URL = 'http://127.0.0.1:59999/v1/graphql';
process.env.DEEPSEEK_API_KEY = 'sk-mock-test-key-never-called';
process.env.DEEPSEEK_CREATIVE_BRAIN_MODEL = 'deepseek-chat';
process.env.ELEVENLABS_API_KEY = 'el-mock-test-key-never-called';
process.env.DEEPINFRA_API_KEY = 'di-mock-test-key-never-called';
process.env.AWS_ACCESS_KEY_ID = 'mock-wasabi-key';
process.env.AWS_SECRET_ACCESS_KEY = 'mock-wasabi-secret';
process.env.AWS_S3_BUCKET_NAME = 'muejam-test-bucket';
process.env.AWS_REGION = 'eu-south-1';

// Hard-block any external or local HTTP call
globalThis.fetch = async (url) => {
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_P1C_TEST: ${String(url)}`);
};

const testAuthState = {
  currentUserId: '11111111-1111-4111-8111-111111111111',
  authorized: true,
};

const creativeBrainSpy = {
  calls: 0,
  onPlan: null,
};

globalThis.__P1C_TEST_HARNESS__ = {
  testAuthState,
  creativeBrainSpy,
};

const mockedModules = {
  '@/lib/project-auth': {
    getUserId: () => testAuthState.currentUserId,
    verifyProjectOwnership: async (_req, projectId) => ({
      authorized: testAuthState.authorized,
      userId: testAuthState.currentUserId,
      projectId,
      status: testAuthState.authorized ? 200 : 403,
      error: testAuthState.authorized ? undefined : 'Forbidden',
    }),
  },
  '@/server/voice/voice-catalog-db': {
    getCatalogRowByVoiceId: async () => null,
  },
  '@/lib/graphql': {
    executeGraphQL: async ({ query }) => {
      if (query.includes('InsertAudioAsset')) {
        return { data: { insert_Voice_Studio_audio_assets_one: { id: 'aa-mock-id' } } };
      }
      if (query.includes('InsertVoiceGeneration')) {
        return { data: { insert_Voice_Studio_voice_generations_one: { id: 'vg-mock-id' } } };
      }
      return { data: {} };
    },
  },
  '@/server/ai/creative-brain/CreativeBrainService': {
    CreativeBrainError: class CreativeBrainError extends Error {
      constructor(message, code = 'CREATIVE_BRAIN_ERROR') {
        super(message);
        this.code = code;
      }
    },
    resolveCreativeBrainModel: () => 'deepseek-chat',
    CreativeBrainService: {
      generateProductionPlanIdempotent: async (...args) => {
        creativeBrainSpy.calls += 1;
        if (creativeBrainSpy.onPlan) {
          return creativeBrainSpy.onPlan(...args);
        }
        return {
          attempts: 1,
          usedPlanCache: false,
          validation: { valid: true, errors: [], warnings: [] },
          telemetry: { promptTokens: 200, completionTokens: 150, totalTokens: 350, providerCalls: 1 },
          plan: mockCreativeProductionPlan,
        };
      },
      generateProductionPlan: async (...args) => {
        return mockedModules['@/server/ai/creative-brain/CreativeBrainService']
          .CreativeBrainService.generateProductionPlanIdempotent(...args);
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

require('./studio-director-queue-migration.test.ts');
