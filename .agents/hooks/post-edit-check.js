'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function done() {
  process.stdout.write('{}\n');
  process.exit(0);
}

function main() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    return done();
  }
  if (!raw || !raw.trim()) return done();

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return done();
  }

  const toolName = String(payload?.toolCall?.name || '').toLowerCase();
  if (toolName !== 'write_file' && toolName !== 'edit_file') {
    return done();
  }

  const args = payload?.toolCall?.args || {};
  const rawPath = args.Path ?? args.path ?? '';
  if (!rawPath || typeof rawPath !== 'string') return done();

  const agentsDir = path.resolve(__dirname, '..');
  const repoRoot = payload?.cwd ? path.resolve(payload.cwd) : path.resolve(agentsDir, '..');
  const absPath = path.isAbsolute(rawPath) ? path.normalize(rawPath) : path.resolve(repoRoot, rawPath);
  const relPosix = path.relative(repoRoot, absPath).replace(/\\/g, '/');

  const isSrcTypeScript = /^src\/.+\.tsx?$/i.test(relPosix);
  if (!isSrcTypeScript) return done();

  // 1. Mark dirty flag so stop-graphify.js refreshes the AST graph at turn end
  try {
    const dirtyFlag = path.join(agentsDir, '.graphify-dirty');
    fs.writeFileSync(dirtyFlag, `${new Date().toISOString()} ${relPosix}\n`, 'utf8');
  } catch {
    // Non-fatal
  }

  // 2. Run fast single-file eslint (bounded timeout, non-fatal, never pollutes stdout)
  try {
    if (fs.existsSync(absPath)) {
      const localBin = path.join(
        repoRoot,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'eslint.cmd' : 'eslint'
      );
      if (fs.existsSync(localBin)) {
        spawnSync(localBin, ['--quiet', absPath], {
          cwd: repoRoot,
          timeout: 10000,
          stdio: ['ignore', 'ignore', 'ignore'],
          shell: process.platform === 'win32',
          windowsHide: true,
        });
      }
    }
  } catch {
    // Non-fatal
  }

  return done();
}

main();
