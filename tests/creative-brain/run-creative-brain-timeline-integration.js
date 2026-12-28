const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const originalResolveFilename = Module._resolveFilename;
const srcRoot = path.resolve(__dirname, '../../src');

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    return originalResolveFilename.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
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
    },
    fileName: filename,
  });
  mod._compile(compiled.outputText, filename);
};

process.env.HASURA_GRAPHQL_URL = process.env.HASURA_GRAPHQL_URL || 'http://127.0.0.1:8080/v1/graphql';
process.env.HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'test-admin-secret';
process.env.HASURA_GRAPHQL_JWT_SECRET =
  process.env.HASURA_GRAPHQL_JWT_SECRET ||
  JSON.stringify({
    type: 'HS256',
    key: 'test-jwt-secret-key-32-chars-minimum-1234',
  });

require('./creative-brain-timeline-integration.test.ts');
