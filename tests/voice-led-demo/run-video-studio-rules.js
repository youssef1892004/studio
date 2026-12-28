const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const origResolve = Module._resolveFilename;
const srcRoot = path.resolve(__dirname, '../../src');

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    return origResolve.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require.extensions['.ts'] = function (mod, filename) {
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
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

require('./video-studio-rules.test.ts');
