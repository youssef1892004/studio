const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

// Hard-block outbound network calls in Node process (local 127.0.0.1 lab server uses node:http directly)
globalThis.fetch = async (url) => {
  const s = String(url || '');
  if (s.startsWith('http://127.0.0.1:') || s.startsWith('http://localhost:')) {
    throw new Error(`Node test process does not need fetch (${s})`);
  }
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_VIDEO_LAB: ${s}`);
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

require('./video-quality-lab.test.ts');
