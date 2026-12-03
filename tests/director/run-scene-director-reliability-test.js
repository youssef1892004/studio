/**
 * Zero-network runner for P1-B SceneDirector Reliability & Cost-Safe Recovery tests.
 * Hard-blocks all external HTTP calls (`globalThis.fetch`) so zero paid APIs can ever be invoked.
 */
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
process.env.AWS_ACCESS_KEY_ID = 'mock-wasabi-key';
process.env.AWS_SECRET_ACCESS_KEY = 'mock-wasabi-secret';
process.env.AWS_S3_BUCKET_NAME = 'muejam-test-bucket';
process.env.AWS_REGION = 'eu-south-1';

// Hard-block any accidental network call
globalThis.fetch = async (url) => {
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_P1B_TEST: ${String(url)}`);
};

const testAuthState = {
  currentUserId: '11111111-1111-4111-8111-111111111111',
  authorized: true,
};

globalThis.__P1B_TEST_AUTH__ = testAuthState;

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

require('./scene-director-reliability.test.ts');
