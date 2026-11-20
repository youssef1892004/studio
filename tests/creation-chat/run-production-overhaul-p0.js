const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const dotenv = require('dotenv');

const workspace = path.resolve(__dirname, '../..');
for (const envFile of ['.env', '.env.local']) {
  const full = path.join(workspace, envFile);
  if (fs.existsSync(full)) dotenv.config({ path: full, override: true });
}

const outFile = path.join(workspace, '.tmp_production_overhaul_p0.cjs');
const build = spawnSync(
  'npx',
  [
    'esbuild',
    path.join(__dirname, 'production-overhaul-p0.test.ts'),
    '--bundle',
    '--platform=node',
    '--format=cjs',
    `--tsconfig=${path.join(workspace, 'tsconfig.json')}`,
    `--outfile=${outFile}`,
  ],
  { cwd: workspace, shell: true, stdio: 'inherit' }
);

if (build.status !== 0) {
  process.exit(build.status || 1);
}

const run = spawnSync('node', [outFile], { cwd: workspace, stdio: 'inherit', env: process.env });
try {
  fs.unlinkSync(outFile);
} catch {}
process.exit(run.status || 0);
