import assert from 'node:assert';
import http from 'node:http';
import {
  createUploadSessionToken,
  parseAndValidateUploadSessionToken,
  forwardChunkToGoogle,
  queryGoogleResumableStatus,
} from '../../src/lib/youtube/upload-session';
import { uploadVideoDirectToYouTube } from '../../src/lib/youtube/youtube-client-uploader';
import { _resetMockDb, createPublishJob, getPublishJob } from '../../src/lib/youtube/youtube-db';

console.log('================================================================');
console.log('Muejam Studio — Server-Mediated Resumable Upload E2E Test Suite');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`     Reason: ${err.message}`);
    failedTests++;
  }
}

async function runE2E() {
  _resetMockDb();

  const testKey = '12345678901234567890123456789012';
  const testUserId = '11111111-2222-3333-4444-555555555555';
  const testChannelId = 'UC_test_channel_e2e';

  // 1. Setup Mock Google Upload Server
  const receivedChunks: { range: string; bytes: number }[] = [];
  const totalVideoSize = 10 * 1024 * 1024; // 10 MiB (2 chunks of 5 MiB)
  let bytesReceived = 0;

  const mockGoogleServer = http.createServer((req, res) => {
    const rangeHeader = req.headers['content-range'] as string;

    // Handle resumable status probe
    if (rangeHeader?.startsWith('bytes */')) {
      if (bytesReceived >= totalVideoSize) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'mock_youtube_vid_e2e_999',
            snippet: {
              title: 'E2E Test Video',
            },
          })
        );
        return;
      }
      res.writeHead(308, {
        Range: bytesReceived > 0 ? `bytes=0-${bytesReceived - 1}` : 'bytes=0-0',
      });
      res.end();
      return;
    }

    const match = rangeHeader?.match(/bytes (\d+)-(\d+)\/(\d+)/);
    if (!match) {
      res.writeHead(400);
      res.end('Invalid Content-Range');
      return;
    }

    const start = parseInt(match[1], 10);
    const end = parseInt(match[2], 10);
    const chunkLen = end - start + 1;

    let received = 0;
    req.on('data', (d) => {
      received += d.length;
    });

    req.on('end', () => {
      bytesReceived = end + 1;
      receivedChunks.push({ range: rangeHeader, bytes: received });

      if (bytesReceived >= totalVideoSize) {
        // Upload finished!
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'mock_youtube_vid_e2e_999',
            snippet: {
              title: 'E2E Test Video',
              channelTitle: 'Muejam AI Studio',
            },
            status: {
              uploadStatus: 'uploaded',
              privacyStatus: 'private',
            },
          })
        );
      } else {
        // Incomplete chunk
        res.writeHead(308, {
          Range: `bytes=0-${bytesReceived - 1}`,
        });
        res.end();
      }
    });
  });

  await new Promise<void>((resolve) => mockGoogleServer.listen(0, '127.0.0.1', () => resolve()));
  const port = (mockGoogleServer.address() as any).port;
  // Use mock URL format (we will pass bypass for test server)
  const mockUploadUrl = `http://127.0.0.1:${port}/upload/youtube/v3/videos?upload_id=mock_session_123`;

  try {
    // Test 1: Forwarding Chunks via Server-Mediated Protocol
    await test('Forwarding 5 MiB chunks updates progress and completes with video ID', async () => {
      const jobId = await createPublishJob({
        userId: testUserId,
        channelId: testChannelId,
        title: 'E2E Test Video',
        privacyStatus: 'private',
      });

      // Set test environment
      (process.env as any).NODE_ENV = 'test';

      // Chunk 1: 0 - 5,242,879 (5 MiB)
      const chunk1 = Buffer.alloc(5 * 1024 * 1024, 0xaa);
      const res1 = await forwardChunkToGoogle(
        mockUploadUrl,
        `bytes 0-${5 * 1024 * 1024 - 1}/${totalVideoSize}`,
        chunk1,
        { jobId, userId: testUserId, totalBytes: totalVideoSize }
      );

      assert.strictEqual(res1.status, 'incomplete');
      assert.strictEqual(res1.nextOffset, 5 * 1024 * 1024);

      // Verify progress updated in database
      const jobMid = await getPublishJob(jobId, testUserId);
      assert.ok(jobMid !== null);
      assert.strictEqual(jobMid?.status, 'uploading');
      assert.strictEqual(jobMid?.uploadProgress, 50);

      // Chunk 2: 5,242,880 - 10,485,759 (final 5 MiB)
      const chunk2 = Buffer.alloc(5 * 1024 * 1024, 0xbb);
      const res2 = await forwardChunkToGoogle(
        mockUploadUrl,
        `bytes ${5 * 1024 * 1024}-${totalVideoSize - 1}/${totalVideoSize}`,
        chunk2,
        { jobId, userId: testUserId, totalBytes: totalVideoSize }
      );

      assert.strictEqual(res2.status, 'completed');
      assert.strictEqual(res2.youtubeVideoId, 'mock_youtube_vid_e2e_999');

      // Verify job marked published in database
      const jobFinal = await getPublishJob(jobId, testUserId);
      assert.ok(jobFinal !== null);
      assert.strictEqual(jobFinal?.status, 'published');
      assert.strictEqual(jobFinal?.youtubeVideoId, 'mock_youtube_vid_e2e_999');
      assert.strictEqual(jobFinal?.uploadProgress, 100);
    });

    // Test 2: Resume probe offset reconciliation
    await test('Resume status query correctly parses recovered byte offset', async () => {
      (process.env as any).NODE_ENV = 'test';
      const res = await queryGoogleResumableStatus(
        mockUploadUrl,
        totalVideoSize
      );

      assert.strictEqual(res.nextOffset, totalVideoSize);
      assert.strictEqual(res.isCompleted, true);
      assert.strictEqual(res.youtubeVideoId, 'mock_youtube_vid_e2e_999');
    });

    // Test 3: Session Token Tamper Detection & Ownership
    await test('Session token preserves full state across encrypted transport', () => {
      const googleUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=test_987';
      const token = createUploadSessionToken({
        jobId: 'job-999',
        userId: testUserId,
        channelId: testChannelId,
        uploadUrl: googleUrl,
        totalBytes: totalVideoSize,
        keyOverride: testKey,
      });

      const parsed = parseAndValidateUploadSessionToken(token, testUserId, testKey);
      assert.strictEqual(parsed.jobId, 'job-999');
      assert.strictEqual(parsed.userId, testUserId);
      assert.strictEqual(parsed.uploadUrl, googleUrl);
      assert.strictEqual(parsed.totalBytes, totalVideoSize);
      assert.ok(parsed.expiresAt > Date.now());
    });
  } finally {
    mockGoogleServer.close();
  }

  console.log('\n----------------------------------------------------------------');
  console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
  console.log('----------------------------------------------------------------\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runE2E();
