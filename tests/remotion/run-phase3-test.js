const fs = require('fs');
const path = require('path');
const ts = require('typescript');

function runTsFile(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      resolveJsonModule: true,
    },
    fileName: filePath,
  });

  const m = new module.constructor();
  m.paths = module.paths;
  m.filename = filePath;
  m._compile(transpiled.outputText, filePath);
  return m.exports;
}

// Custom require hook for .ts files
require.extensions['.ts'] = function (module, filename) {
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
  module._compile(compiled.outputText, filename);
};

console.log('Running Phase 3 Test Suite via TypeScript Compiler API...');
require('./phase3-test-runner.ts');
