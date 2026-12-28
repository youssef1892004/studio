'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function done() {
  process.stdout.write('{}\n');
  process.exit(0);
}

function main() {
  // Drain stdin cleanly if provided
  try {
    fs.readFileSync(0, 'utf8');
  } catch {
    // Ignore
  }

  const agentsDir = path.resolve(__dirname, '..');
  const repoRoot = path.resolve(agentsDir, '..');
  const dirtyFlag = path.join(agentsDir, '.graphify-dirty');

  if (!fs.existsSync(dirtyFlag)) {
    return done();
  }

  // Clear flag first so a timeout or missing binary cannot cause repeated loops
  try {
    fs.unlinkSync(dirtyFlag);
  } catch {
    // Non-fatal
  }

  try {
    spawnSync('graphify', ['update', '.'], {
      cwd: repoRoot,
      timeout: 12000,
      stdio: ['ignore', 'ignore', 'ignore'],
      shell: true,
      windowsHide: true,
    });
  } catch {
    // Non-fatal
  }

  return done();
}

main();
