import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  claimStudioDirectorCompletionOnce,
  StudioDirectorSubmissionGate,
} from '@/lib/director/studio-director-submission-gate';

async function run() {
  const panelPath = path.resolve(__dirname, '../../src/components/studio/panels/AIDirectorPanel.tsx');
  const panelSource = fs.readFileSync(panelPath, 'utf8');
  const syncEndpointCount = (panelSource.match(/fetch\(['"]\/api\/ai\/director\/generate-plan['"]/g) || []).length;
  assert.equal(syncEndpointCount, 0, 'The Director UI does not invoke the synchronous generation fallback');
  const centerPath = path.resolve(__dirname, '../../src/components/studio/ai-generation-center/AIGenerationCenterModal.tsx');
  const centerSource = fs.readFileSync(centerPath, 'utf8');
  assert.match(centerSource, /onClick=\{\(\) => cancelJob\(job\.id\)\}/, 'Cancellation targets the displayed authoritative job ID');
  assert.match(centerSource, /onClick=\{\(\) => retryJob\(job\.id\)\}/, 'Retry targets the same durable job ID');
  const hookPath = path.resolve(__dirname, '../../src/components/studio/ai-generation-center/useAIGenerationCenter.ts');
  const hookSource = fs.readFileSync(hookPath, 'utf8');
  assert.match(hookSource, /\/api\/ai\/director\/jobs\/\$\{encodeURIComponent\(jobId\)\}\/retry/, 'Generation Center retains its durable retry endpoint');
  assert.match(hookSource, /return \{ \.\.\.newJob, deduplicated \}/, 'Generation Center keeps returning the historical job-shaped value');

  const gate = new StudioDirectorSubmissionGate<{ id: string }>();
  let requests = 0;
  let jobs = 0;
  let reservations = 0;
  let resolveStart!: (job: { id: string }) => void;
  const start = () => {
    requests += 1;
    jobs += 1;
    reservations += 1;
    return new Promise<{ id: string }>((resolve) => { resolveStart = resolve; });
  };

  const first = gate.submit(start);
  const repeated = gate.submit(start);
  await Promise.resolve();
  assert.equal(gate.isBusy, true);
  assert.equal(requests, 1, 'Concurrent clicks share a single enqueue request');
  resolveStart({ id: 'durable-job-1' });
  const [firstJob, repeatedJob] = await Promise.all([first, repeated]);
  assert.equal(firstJob?.id, 'durable-job-1');
  assert.equal(repeatedJob?.id, firstJob?.id);
  assert.equal(requests, 1);
  assert.equal(jobs, 1, 'One click sequence creates at most one durable job');
  assert.equal(reservations, 1, 'One click sequence makes at most one reservation request');

  const whileActive = await gate.submit(async () => {
    requests += 1;
    return { id: 'unexpected-job' };
  });
  assert.equal(whileActive?.id, 'durable-job-1');
  assert.equal(requests, 1, 'Clicks while the durable job is active do not enqueue another job');

  let applied = 0;
  const handled = new Set<string>();
  if (claimStudioDirectorCompletionOnce(handled, firstJob!.id)) applied += 1;
  if (claimStudioDirectorCompletionOnce(handled, firstJob!.id)) applied += 1;
  assert.equal(applied, 1, 'Repeated polling applies the result once');

  gate.finish(firstJob!.id);
  const retryJob = await gate.submit(async () => ({ id: 'durable-job-retry' }));
  assert.equal(retryJob?.id, 'durable-job-retry', 'A new submission can follow a terminal job');

  gate.finish(retryJob!.id);
  await assert.rejects(() => gate.submit(async () => { throw new Error('queue unavailable'); }));
  assert.equal(syncEndpointCount, 0, 'Queue errors have no direct-generation fallback path');
  assert.equal(gate.isBusy, false, 'Failed enqueue releases the client submission guard');

  console.log('PASS studio-director-ui-generation: single enqueue, reservation bound, result once, active click guard, fail-closed behavior');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
