const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');
process.env.PIXABAY_API_KEY = '';
globalThis.fetch = async (url) => { throw new Error(`Network disabled in Phase 3 regression test: ${String(url)}`); };
const originalResolveFilename = Module._resolveFilename;
const srcRoot = path.resolve(__dirname, '../../src');
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) return originalResolveFilename.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
require.extensions['.ts'] = function (mod, filename) {
  const content = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, resolveJsonModule: true },
    fileName: filename,
  });
  mod._compile(compiled.outputText, filename);
};
require('./phase3.test.ts');
