const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

// Hard-block all external network calls in Node process (allow only local E2E Next.js server on 127.0.0.1 / localhost)
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const s = String(url || '');
  if (s.startsWith('http://127.0.0.1:') || s.startsWith('http://localhost:')) {
    return originalFetch.call(globalThis, url, init);
  }
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_PROGRESSIVE_E2E: ${s}`);
};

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
      jsx: ts.JsxEmit.React,
    },
    fileName: filename,
  });
  mod._compile(compiled.outputText, filename);
};

require('./progressive-studio-e2e.test.ts');
