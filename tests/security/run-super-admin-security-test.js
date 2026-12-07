const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const originalResolveFilename = Module._resolveFilename;
const originalLoad = Module._load;
const srcRoot = path.resolve(__dirname, '../../src');
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) return originalResolveFilename.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
Module._load = function (request, parent, isMain) {
  if (request === '@/server/hasura-http') {
    return { hasuraPost: (...args) => globalThis.__SUPER_ADMIN_HASURA_MOCK__(...args) };
  }
  return originalLoad.apply(this, arguments);
};
require.extensions['.ts'] = function (mod, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  mod._compile(output, filename);
};
require('./super-admin-security.test.ts');
