import { createTranscriptProvider } from '../src/server/transcription/TranscriptProviderFactory';
import { KimiTranscriptProvider } from '../src/server/transcription/KimiTranscriptProvider';
import { RunPodTranscriptProvider } from '../src/server/transcription/RunPodTranscriptProvider';
import { MediaClassifier } from '../src/lib/media/MediaClassifier';

async function runTests() {
  console.log("==================================================");
  console.log("RUNNING TRANSCRIPTION PROVIDER HARDENING TEST SUITE");
  console.log("==================================================\n");

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${testName}`);
      failed++;
    }
  }

  const originalEnv = process.env.TRANSCRIPTION_PROVIDER;
  const originalApiKey = process.env.RUNPOD_API_KEY;
  const originalEndpoint = process.env.RUNPOD_ENDPOINT_URL;
  const originalTimeout = process.env.RUNPOD_TIMEOUT_MS;
  const originalRetries = process.env.RUNPOD_MAX_RETRIES;

  try {
    // Test 1: Default provider is Kimi when TRANSCRIPTION_PROVIDER is unset
    delete process.env.TRANSCRIPTION_PROVIDER;
    const defaultProvider = createTranscriptProvider();
    assert(defaultProvider instanceof KimiTranscriptProvider, '1. Default provider is KimiTranscriptProvider when env is unset');

    // Test 2: Explicit TRANSCRIPTION_PROVIDER=kimi
    process.env.TRANSCRIPTION_PROVIDER = 'kimi';
    const kimiProvider = createTranscriptProvider();
    assert(kimiProvider instanceof KimiTranscriptProvider, '2. Explicit TRANSCRIPTION_PROVIDER=kimi instantiates KimiTranscriptProvider');
    assert(kimiProvider.providerType === 'async', '2b. Kimi providerType is "async"');
    assert(!kimiProvider.requiresFileBuffer, '2c. Kimi does not require fileBuffer');

    // Test 3: Kimi submitJob uses videoUrl/uploadId without requiring fileBuffer
    const kimiJobRes = await kimiProvider.submitJob('https://s3.example.com/uploads/123.mp4', 'uploads/123.mp4');
    assert(kimiJobRes.jobId === 'uploads/123.mp4', '3. Kimi submitJob maps uploadId to jobId');

    // Test 4: TRANSCRIPTION_PROVIDER=runpod
    process.env.TRANSCRIPTION_PROVIDER = 'runpod';
    const runpodProvider = createTranscriptProvider();
    assert(runpodProvider instanceof RunPodTranscriptProvider, '4. TRANSCRIPTION_PROVIDER=runpod instantiates RunPodTranscriptProvider');
    assert(runpodProvider.providerType === 'sync', '4b. RunPod providerType is "sync"');
    assert(runpodProvider.requiresFileBuffer === true, '4c. RunPod requiresFileBuffer is true');

    // Test 5: Invalid provider string (e.g. 'runpood') throws error
    let invalidErrorCaught = false;
    try {
      createTranscriptProvider('runpood');
    } catch (e: any) {
      invalidErrorCaught = e.message.includes("Unsupported TRANSCRIPTION_PROVIDER: 'runpood'");
    }
    assert(invalidErrorCaught, "5. Invalid provider string 'runpood' throws explicit configuration error");

    // Test 6: Missing RUNPOD_API_KEY throws configuration error
    delete process.env.RUNPOD_API_KEY;
    process.env.RUNPOD_ENDPOINT_URL = 'https://api.runpod.ai/v1/transcribe';
    let missingKeyCaught = false;
    try {
      const p = new RunPodTranscriptProvider();
      await p.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      missingKeyCaught = e.message.includes('RUNPOD_API_KEY');
    }
    assert(missingKeyCaught, '6. Missing RUNPOD_API_KEY throws configuration error');

    // Test 7: RunPod provider requires fileBuffer
    process.env.RUNPOD_API_KEY = 'test_secret_key_12345';
    let missingBufferCaught = false;
    try {
      const p = new RunPodTranscriptProvider();
      await p.submitJob('https://s3.example.com/test.mp4');
    } catch (e: any) {
      missingBufferCaught = e.message.includes('RunPod transcription requires fileBuffer');
    }
    assert(missingBufferCaught, '7. RunPod submitJob throws error if fileBuffer is missing');

    // Mock global fetch for RunPod API tests
    const originalFetch = global.fetch;

    // Test 8 & 9 & 10: RunPod multipart/form-data, Authorization header, response mapping & word timestamps
    let capturedHeader = '';
    let capturedUrl = '';
    global.fetch = (async (url: any, init?: any) => {
      capturedUrl = String(url);
      capturedHeader = init?.headers?.['Authorization'] || '';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          filename: 'test.mp4',
          language: 'ar',
          duration: 10.5,
          processing_time: 2.1,
          provider: 'runpod-faster-whisper',
          model: 'large-v3-turbo',
          text: 'مرحبا بكم في معجم',
          segments: [
            {
              start: 0.0,
              end: 2.5,
              text: 'مرحبا بكم في معجم',
              words: [
                { word: 'مرحبا', start: 0.0, end: 0.5, probability: 0.99 },
                { word: 'بكم', start: 0.6, end: 1.0, probability: 0.98 },
                { word: 'في', start: 1.1, end: 1.4, probability: 0.97 },
                { word: 'معجم', start: 1.5, end: 2.5, probability: 0.99 },
              ],
            },
          ],
        }),
      } as any;
    }) as any;

    const rpInstance = new RunPodTranscriptProvider();
    const result = await rpInstance.submitJob('', '', {
      fileBuffer: Buffer.from('mock audio content'),
      fileName: 'audio.mp3',
      mimeType: 'audio/mp3',
      language: 'ar',
    });

    assert(capturedUrl === 'https://api.runpod.ai/v1/transcribe', '8. Fetch target URL is RUNPOD_ENDPOINT_URL');
    assert(capturedHeader === 'Bearer test_secret_key_12345', '9. Authorization header is "Bearer <RUNPOD_API_KEY>"');
    assert(result.status === 'COMPLETED', '10a. Job submission status is COMPLETED');
    assert(result.jobId.startsWith('runpod_'), '10b. JobId uses runpod_<uuid> correlation ID');
    assert(result.result?.text === 'مرحبا بكم في معجم', '10c. Text correctly normalized');
    assert(result.result?.segments.length === 1, '10d. Segment normalized');
    assert(result.result?.segments[0].words?.length === 4, '10e. Word-level timestamps preserved');
    assert(result.result?.metadata?.processingTime === 2.1, '10f. Execution metadata preserved');

    // ==================================================
    // PRODUCTION HARDENING TESTS (11 - 25)
    // ==================================================

    // Test 11: RunPod 401 Unauthorized normalized safely (No retries)
    let attempts401 = 0;
    global.fetch = (async () => {
      attempts401++;
      return {
        ok: false,
        status: 401,
        text: async () => '<html>401 Unauthorized</html>',
      };
    }) as any;

    let error401Text = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      error401Text = e.message;
    }
    assert(error401Text === 'Transcription service authentication failed.', '11a. 401 error normalized safely without HTML');
    assert(attempts401 === 1, '11b. 401 does not retry');

    // Test 12: RunPod 403 Forbidden normalized safely (No retries)
    let attempts403 = 0;
    global.fetch = (async () => {
      attempts403++;
      return {
        ok: false,
        status: 403,
        text: async () => 'Forbidden',
      };
    }) as any;

    let error403Text = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      error403Text = e.message;
    }
    assert(error403Text === 'Transcription service access was denied.', '12a. 403 error normalized safely');
    assert(attempts403 === 1, '12b. 403 does not retry');

    // Test 13: RunPod 413 Payload Too Large normalized safely (No retries)
    let attempts413 = 0;
    global.fetch = (async () => {
      attempts413++;
      return {
        ok: false,
        status: 413,
        text: async () => 'Payload Too Large',
      };
    }) as any;

    let error413Text = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      error413Text = e.message;
    }
    assert(error413Text === 'The selected media file is too large.', '13a. 413 error normalized safely');
    assert(attempts413 === 1, '13b. 413 does not retry');

    // Test 14: RunPod 429 Rate Limit normalized safely
    global.fetch = (async () => ({
      ok: false,
      status: 429,
      text: async () => 'Rate limit exceeded',
    })) as any;

    let error429Text = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      error429Text = e.message;
    }
    assert(error429Text === 'Transcription service is temporarily rate limited. Please try again shortly.', '14. 429 rate limit normalized safely');

    // Test 15: RunPod 502 Retry succeeds on second attempt after 5000ms backoff delay
    process.env.RUNPOD_MAX_RETRIES = '2';
    let attempts502Success = 0;
    const test15Start = Date.now();
    global.fetch = (async () => {
      attempts502Success++;
      if (attempts502Success === 1) {
        return {
          ok: false,
          status: 502,
          text: async () => '<html>502 Bad Gateway Cloudflare</html>',
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ text: 'Retry success text', segments: [] }),
      };
    }) as any;

    const retrySuccessRes = await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    const test15Elapsed = Date.now() - test15Start;

    assert(attempts502Success === 2, '15a. 502 retried and succeeded on attempt 2');
    assert(retrySuccessRes.result?.text === 'Retry success text', '15b. Retry payload returned cleanly');
    assert(test15Elapsed >= 4800, `15c. 502 attempt 1 backoff delay was ~5000ms (measured ${test15Elapsed}ms)`);

    // Test 16: RunPod 503 Retry fails after maximum attempts
    process.env.RUNPOD_MAX_RETRIES = '1';
    let attempts503Max = 0;
    global.fetch = (async () => {
      attempts503Max++;
      return {
        ok: false,
        status: 503,
        text: async () => '503 Service Unavailable',
      };
    }) as any;

    let error503Text = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      error503Text = e.message;
    }
    assert(attempts503Max === 2, '16a. Retry loop ran exactly maxRetries + 1 (2 attempts)');
    assert(error503Text === 'Transcription service is temporarily unavailable. Please try again.', '16b. 503 error normalized safely');

    // Test 17: RunPod 504 Retry behavior
    let attempts504 = 0;
    global.fetch = (async () => {
      attempts504++;
      return {
        ok: false,
        status: 504,
        text: async () => '504 Gateway Timeout',
      };
    }) as any;

    let error504Text = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      error504Text = e.message;
    }
    assert(attempts504 === 2, '17a. 504 Gateway Timeout retried');
    assert(error504Text === 'Transcription service is temporarily unavailable. Please try again.', '17b. 504 error normalized safely');

    // Test 18: RunPod Timeout handling (AbortSignal / TimeoutError - single attempt, NO retry)
    process.env.RUNPOD_TIMEOUT_MS = '100';
    process.env.RUNPOD_MAX_RETRIES = '2';
    let timeoutAttempts = 0;
    global.fetch = (async () => {
      timeoutAttempts++;
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as any;

    let errorTimeoutText = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      errorTimeoutText = e.message;
    }
    assert(timeoutAttempts === 1, '18a. TimeoutError runs exactly 1 attempt (NO retry)');
    assert(errorTimeoutText === 'Transcription service timed out. Please try again.', '18b. Timeout error normalized safely without secret leakage');

    // Test 19: Cloudflare HTML is NEVER returned to client
    global.fetch = (async () => ({
      ok: false,
      status: 502,
      text: async () => '<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><h1>Cloudflare Error</h1></body></html>',
    })) as any;

    let cfErrorText = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      cfErrorText = e.message;
    }
    assert(!cfErrorText.includes('<html>') && !cfErrorText.includes('Cloudflare'), '19. Cloudflare HTML completely stripped from application error output');

    // Test 20: RUNPOD_API_KEY is NEVER exposed in thrown errors
    assert(!cfErrorText.includes('test_secret_key_12345'), '20. RUNPOD_API_KEY never leaks in error output');

    // Test 21: Malformed RunPod JSON response is rejected safely
    global.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ text: 12345, segments: "invalid_segments_string" }), // Invalid structure
    })) as any;

    let malformedErrorText = '';
    try {
      await rpInstance.submitJob('', '', { fileBuffer: Buffer.from('dummy') });
    } catch (e: any) {
      malformedErrorText = e.message;
    }
    assert(malformedErrorText === 'Invalid response format received from transcription service.', '21. Malformed JSON response structure rejected safely');

    // Test 22: Media format validation reuses MediaClassifier
    const videoMp4Class = MediaClassifier.classify({ type: 'video/mp4', url: 'sample.mp4' });
    const audioMp3Class = MediaClassifier.classify({ type: 'audio/mp3', url: 'sample.mp3' });
    assert(videoMp4Class.type === 'video', '22a. MediaClassifier supports video/mp4');
    assert(audioMp3Class.type === 'audio', '22b. MediaClassifier supports audio/mp3');

    // Test 23: Per-request mode resolution (mode='basic' -> Kimi, mode='pro' -> RunPod)
    process.env.TRANSCRIPTION_PROVIDER = 'kimi';
    const basicProviderResolved = createTranscriptProvider(undefined);
    assert(basicProviderResolved instanceof KimiTranscriptProvider, '23a. Mode basic resolves to KimiTranscriptProvider');

    const proProviderResolved = createTranscriptProvider('runpod');
    assert(proProviderResolved instanceof RunPodTranscriptProvider, '23b. Mode pro resolves to RunPodTranscriptProvider');

    // Test 24: RunPod remains synchronous
    assert(proProviderResolved.providerType === 'sync', '24. RunPod providerType remains synchronous');

    // Test 25: Kimi remains asynchronous and unaffected
    assert(basicProviderResolved.providerType === 'async', '25a. Kimi providerType remains asynchronous');
    assert(!basicProviderResolved.requiresFileBuffer, '25b. Kimi flow does not force fileBuffer');

    // Restore fetch
    global.fetch = originalFetch;

  } finally {
    process.env.TRANSCRIPTION_PROVIDER = originalEnv;
    process.env.RUNPOD_API_KEY = originalApiKey;
    process.env.RUNPOD_ENDPOINT_URL = originalEndpoint;
    process.env.RUNPOD_TIMEOUT_MS = originalTimeout;
    process.env.RUNPOD_MAX_RETRIES = originalRetries;
  }

  console.log("\n==================================================");
  console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log("==================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution error:", err);
  process.exit(1);
});
