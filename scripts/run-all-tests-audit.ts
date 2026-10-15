import { execSync } from 'child_process';
import * as path from 'path';

interface SuiteResult {
  suite: string;
  command: string;
  passed: number;
  failed: number;
  durationMs: number;
  status: 'PASS' | 'FAIL';
  rawOutput: string;
}

const testSuites = [
  'tests/timeline/split-engine.test.ts',
  'tests/timeline/timeline-regression.test.ts',
  'tests/timeline/caption-templates.test.ts',
  'tests/timeline/caption-quality-upgrade.test.ts',
  'tests/transitions/transition-templates.test.ts',
  'tests/ai-editing/full-video-ai-director.test.ts',
  'tests/ai-editing/sfx-integration.test.ts',
  'tests/ai-editing/phase1.test.ts',
  'tests/ai-editing/phase2.test.ts',
  'tests/ai-editing/phase3.test.ts',
  'tests/ai-editing/caption-designer-integration.test.ts',
  'tests/ai-editing/image-generation-integration.test.ts',
  'tests/ai-editing/stock-import-timeline.test.ts',
  'tests/ai-editing/text-editing-integration.test.ts',
  'tests/ai-editing/transcript-correction-integration.test.ts',
];

async function main() {
  console.log('================================================================================');
  console.log('MUEJAM STUDIO — REGRESSION TEST RECONCILIATION RUNNER');
  console.log('================================================================================\n');

  const results: SuiteResult[] = [];
  let totalPassed = 0;
  let totalFailed = 0;

  for (const suite of testSuites) {
    const cmd = `npx tsx "${suite}"`;
    const start = Date.now();
    let rawOutput = '';
    let status: 'PASS' | 'FAIL' = 'PASS';

    try {
      rawOutput = execSync(cmd, { encoding: 'utf8', stdio: 'pipe' });
    } catch (err: any) {
      status = 'FAIL';
      rawOutput = err.stdout || err.stderr || err.message;
    }
    const durationMs = Date.now() - start;

    // Parse pass/fail counts from raw output
    const passMatches = rawOutput.match(/\[PASS\]/g) || [];
    const failMatches = rawOutput.match(/\[FAIL\]/g) || [];

    const passedCount = passMatches.length;
    const failedCount = failMatches.length;

    totalPassed += passedCount;
    totalFailed += failedCount;

    results.push({
      suite,
      command: cmd,
      passed: passedCount,
      failed: failedCount,
      durationMs,
      status,
      rawOutput: rawOutput.slice(0, 500),
    });

    console.log(`[${status}] ${suite}`);
    console.log(`       Passed: ${passedCount}, Failed: ${failedCount}, Duration: ${(durationMs / 1000).toFixed(2)}s`);
  }

  console.log('\n================================================================================');
  console.log(`AGGREGATE RECONCILIATION: ${testSuites.length} Suites Executed`);
  console.log(`Total Passed Tests: ${totalPassed}`);
  console.log(`Total Failed Tests: ${totalFailed}`);
  console.log('================================================================================');
}

main().catch(console.error);
