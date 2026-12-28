const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

// Hard-block all external HTTP calls — zero paid API calls permitted
globalThis.fetch = async (url) => {
  throw new Error(`FORBIDDEN_NETWORK_CALL_IN_OFFLINE_PROGRESSIVE_TEST: ${String(url || '')}`);
};

const originalResolveFilename = Module._resolveFilename;
const srcRoot = path.resolve(__dirname, '../../src');

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    return originalResolveFilename.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

function compileTsModule(mod, filename) {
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
}
require.extensions['.ts'] = compileTsModule;
require.extensions['.tsx'] = compileTsModule;

require('./live-progressive-director.test.ts');
