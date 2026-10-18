import { spawnSync } from 'node:child_process';
import path from 'node:path';

const testSuites = [
  'token-crypto.test.ts',
  'oauth-state.test.ts',
  'youtube-oauth.test.ts',
  'youtube-upload.test.ts',
  'youtube-regression.test.ts',
  'server-mediated-e2e.test.ts',
];

console.log('================================================================');
console.log('Muejam Studio — YouTube Integration Full Test Suite Runner');
console.log('================================================================\n');

let allPassed = true;

for (const suite of testSuites) {
  const suitePath = path.join(__dirname, suite);
  console.log(`Running suite: ${suite}...`);
  const result = spawnSync('npx', ['tsx', suitePath], {
    stdio: 'inherit',
    shell: true,
  });

  if (result.status !== 0) {
    allPassed = false;
    console.error(`❌ Suite failed: ${suite}`);
  }
}

if (!allPassed) {
  console.error('\n❌ One or more YouTube test suites failed.');
  process.exit(1);
} else {
  console.log('\n🎉 ALL YouTube Integration Test Suites Passed Successfully!');
}
