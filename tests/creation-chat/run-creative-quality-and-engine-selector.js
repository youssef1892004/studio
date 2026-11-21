const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');
const dotenv = require('dotenv');

const repoRoot = path.resolve(__dirname, '../..');
for (const envFile of ['.env', '.env.local']) {
  const fullPath = path.join(repoRoot, envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: true });
  }
}

const originalResolveFilename = Module._resolveFilename;
const srcRoot = path.resolve(repoRoot, 'src');

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    const mapped = path.join(srcRoot, request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

for (const ext of ['.ts', '.tsx']) {
  require.extensions[ext] = function (module, filename) {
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
    module._compile(compiled.outputText, filename);
  };
}

require('./creative-quality-and-engine-selector.test.ts');
