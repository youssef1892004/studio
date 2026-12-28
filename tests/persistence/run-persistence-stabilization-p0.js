const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const originalResolveFilename = Module._resolveFilename;
const originalLoad = Module._load;
const srcRoot = path.resolve(__dirname, '../../src');

process.env.HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'test-admin-secret';

const mockedModules = {
  '@/lib/project-auth': {
    getUserId: () => '11111111-1111-4111-8111-111111111111',
    verifyProjectOwnership: async (_req, projectId) => ({
      authorized: true,
      userId: '11111111-1111-4111-8111-111111111111',
      projectId,
    }),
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

require('./persistence-stabilization-p0.test.ts');
