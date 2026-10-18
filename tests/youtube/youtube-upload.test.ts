import assert from 'node:assert';
import {
  initiateYouTubeResumableUpload,
  YouTubeQuotaExceededError,
  YouTubeApiError,
} from '../../src/lib/youtube/youtube-api';
import {
  validateUploadDestination,
  DEFAULT_CHUNK_SIZE_BYTES,
} from '../../src/lib/youtube/youtube-client-uploader';
import {
  saveYouTubeChannel,
  getChannelWithCredentials,
  createPublishJob,
  getPublishJob,
  updatePublishJob,
  getUserPublishJobs,
  _resetMockDb,
} from '../../src/lib/youtube/youtube-db';
import { encryptToken } from '../../src/lib/youtube/token-crypto';
import {
  createUploadSessionToken,
  parseAndValidateUploadSessionToken,
  parseNextByteFromRange,
  UploadSessionError,
} from '../../src/lib/youtube/upload-session';

console.log('================================================================');
console.log('Muejam Studio — YouTube Resumable Upload Architecture Test Suite');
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

async function runAll() {
  _resetMockDb();

  const userA = 'aaaa1111-1111-1111-1111-111111111111';
  const userB = 'bbbb2222-2222-2222-2222-222222222222';
  const channelA = 'UC_channel_user_a_123';
  const testKey = '12345678901234567890123456789012';

  // 1. Resumable Chunk Sizing
  await test('Chunk size is an exact multiple of 256 KiB (262,144 bytes)', () => {
    assert.strictEqual(DEFAULT_CHUNK_SIZE_BYTES % (256 * 1024), 0);
    assert.strictEqual(DEFAULT_CHUNK_SIZE_BYTES, 5 * 1024 * 1024);
  });

  // 2. Upload Destination Host Validation
  await test('validateUploadDestination approves official Google/YouTube endpoints', () => {
    assert.strictEqual(
      validateUploadDestination('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc123xyz'),
      true
    );
    assert.strictEqual(
      validateUploadDestination('https://youtube.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=xyz'),
      true
    );
  });

  await test('validateUploadDestination approves server-mediated local chunk endpoints', () => {
    assert.strictEqual(validateUploadDestination('/api/youtube/upload-chunk'), true);
    assert.strictEqual(validateUploadDestination('https://studio.muejam.com/api/youtube/upload-chunk'), true);
  });

  await test('validateUploadDestination strictly rejects unauthorized or SSRF hosts', () => {
    assert.strictEqual(validateUploadDestination('http://www.googleapis.com/upload/youtube/v3/videos'), false); // HTTP
    assert.strictEqual(validateUploadDestination('https://attacker.com/upload/youtube/v3/videos'), false); // Attacker domain
    assert.strictEqual(validateUploadDestination('https://169.254.169.254/upload/youtube/'), false); // Cloud metadata
    assert.strictEqual(validateUploadDestination('https://www.googleapis.com/other/path'), false); // Invalid path
  });

  // 3. Metadata Validation
  await test('initiateYouTubeResumableUpload rejects invalid file size or missing title', async () => {
    await assert.rejects(
      async () => {
        await initiateYouTubeResumableUpload('mock_token', {
          title: 'Valid Title',
          privacyStatus: 'private',
          fileSize: 0,
        });
      },
      (err: any) => err instanceof YouTubeApiError && err.errorCode === 'INVALID_FILE_SIZE'
    );

    await assert.rejects(
      async () => {
        await initiateYouTubeResumableUpload('mock_token', {
          title: '   ',
          privacyStatus: 'private',
          fileSize: 1024,
        });
      },
      (err: any) => err instanceof YouTubeApiError && err.errorCode === 'MISSING_TITLE'
    );
  });

  // 4. Channel Ownership Enforcement
  await test('Channel credentials can only be accessed by the verified owner', async () => {
    const encRefresh = encryptToken('ya29.refresh_token_a', testKey);
    await saveYouTubeChannel({
      userId: userA,
      channelId: channelA,
      channelTitle: 'User A Channel',
      encryptedRefreshToken: encRefresh,
    });

    // Owner User A can access
    const chA = await getChannelWithCredentials(userA, channelA);
    assert.ok(chA !== null);
    assert.strictEqual(chA?.channelTitle, 'User A Channel');

    // Attacker User B CANNOT access User A's channel
    const chB = await getChannelWithCredentials(userB, channelA);
    assert.strictEqual(chB, null);
  });

  // 5. Job Creation and State Machine
  await test('Publish jobs track lifecycle from uploading to published with final video ID', async () => {
    const jobId = await createPublishJob({
      userId: userA,
      channelId: channelA,
      title: 'Awesome Studio Video',
      description: 'Rendered in Muejam',
      tags: ['ai', 'muejam'],
      privacyStatus: 'private',
    });

    const initialJob = await getPublishJob(jobId, userA);
    assert.ok(initialJob !== null);
    assert.strictEqual(initialJob?.status, 'uploading');
    assert.strictEqual(initialJob?.privacyStatus, 'private');
    assert.strictEqual(initialJob?.youtubeVideoId, undefined);

    // User B cannot inspect User A's job
    const unauthorizedJob = await getPublishJob(jobId, userB);
    assert.strictEqual(unauthorizedJob, null);

    // Update job to published on confirmed success
    await updatePublishJob(jobId, userA, {
      status: 'published',
      uploadProgress: 100,
      youtubeVideoId: 'dQw4w9WgXcQ',
      publishedAt: new Date(),
    });

    const finishedJob = await getPublishJob(jobId, userA);
    assert.strictEqual(finishedJob?.status, 'published');
    assert.strictEqual(finishedJob?.uploadProgress, 100);
    assert.strictEqual(finishedJob?.youtubeVideoId, 'dQw4w9WgXcQ');
    assert.ok(finishedJob?.publishedAt !== undefined);

    // getUserPublishJobs retrieves list for userA only
    const userAJobs = await getUserPublishJobs(userA, 10);
    assert.strictEqual(userAJobs.length, 1);
    assert.strictEqual(userAJobs[0].id, jobId);
    assert.strictEqual(userAJobs[0].youtubeVideoId, 'dQw4w9WgXcQ');

    // userB has 0 jobs
    const userBJobs = await getUserPublishJobs(userB, 10);
    assert.strictEqual(userBJobs.length, 0);
  });

  // 6. Quota Error Handling
  await test('YouTubeQuotaExceededError provides user-friendly error code and message', () => {
    const err = new YouTubeQuotaExceededError();
    assert.strictEqual(err.statusCode, 403);
    assert.strictEqual(err.errorCode, 'QUOTA_EXCEEDED');
    assert.ok(/quota/i.test(err.message));
  });

  // 7. Server-Mediated Upload Session Security & Token Validation
  await test('createUploadSessionToken generates valid encrypted session token for owner', () => {
    const googleUploadUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=secret_session_123';
    const token = createUploadSessionToken({
      jobId: 'job-1234',
      userId: userA,
      channelId: channelA,
      uploadUrl: googleUploadUrl,
      totalBytes: 15 * 1024 * 1024,
      keyOverride: testKey,
    });

    assert.ok(typeof token === 'string' && token.startsWith('v1:'));

    // Valid owner parses successfully
    const session = parseAndValidateUploadSessionToken(token, userA, testKey);
    assert.strictEqual(session.jobId, 'job-1234');
    assert.strictEqual(session.userId, userA);
    assert.strictEqual(session.uploadUrl, googleUploadUrl);
    assert.strictEqual(session.totalBytes, 15 * 1024 * 1024);
  });

  await test('parseAndValidateUploadSessionToken strictly rejects unauthorized user access', () => {
    const googleUploadUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=secret_session_123';
    const token = createUploadSessionToken({
      jobId: 'job-1234',
      userId: userA,
      channelId: channelA,
      uploadUrl: googleUploadUrl,
      totalBytes: 1024,
      keyOverride: testKey,
    });

    // Attacker User B tries to use User A's token
    assert.throws(
      () => parseAndValidateUploadSessionToken(token, userB, testKey),
      (err: any) => err instanceof UploadSessionError && err.errorCode === 'FORBIDDEN_SESSION'
    );
  });

  await test('parseAndValidateUploadSessionToken rejects tampered or forged tokens', () => {
    const googleUploadUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=secret_session_123';
    const token = createUploadSessionToken({
      jobId: 'job-1234',
      userId: userA,
      channelId: channelA,
      uploadUrl: googleUploadUrl,
      totalBytes: 1024,
      keyOverride: testKey,
    });

    const parts = token.split(':');
    // Tamper with auth tag
    parts[2] = parts[2].substring(0, 30) + 'ff';
    const tampered = parts.join(':');

    assert.throws(
      () => parseAndValidateUploadSessionToken(tampered, userA, testKey),
      (err: any) => err instanceof UploadSessionError && err.errorCode === 'INVALID_SESSION_TOKEN'
    );
  });

  await test('createUploadSessionToken rejects SSRF destination URLs', () => {
    assert.throws(
      () =>
        createUploadSessionToken({
          jobId: 'job-1234',
          userId: userA,
          channelId: channelA,
          uploadUrl: 'https://evil.internal.cloud/upload',
          totalBytes: 1024,
          keyOverride: testKey,
        }),
      (err: any) => err instanceof UploadSessionError && err.errorCode === 'INVALID_DESTINATION'
    );
  });

  // 8. Resumable Byte Range Parsing and Recovery
  await test('parseNextByteFromRange calculates exact next starting byte offset', () => {
    assert.strictEqual(parseNextByteFromRange('bytes=0-5242879'), 5242880);
    assert.strictEqual(parseNextByteFromRange('bytes=0-0'), 1);
    assert.strictEqual(parseNextByteFromRange('bytes=0-10485759'), 10485760);
    assert.strictEqual(parseNextByteFromRange(null), null);
    assert.strictEqual(parseNextByteFromRange('invalid-range'), null);
  });

  // 9. Large Upload Multi-Chunk Boundary Calculations
  await test('Multi-chunk calculations maintain 256 KiB alignment across large video payload', () => {
    const totalVideoBytes = 100 * 1024 * 1024; // 100 MiB
    const chunkSize = DEFAULT_CHUNK_SIZE_BYTES; // 5 MiB
    let currentStart = 0;
    let chunkCount = 0;

    while (currentStart < totalVideoBytes) {
      const currentEnd = Math.min(currentStart + chunkSize, totalVideoBytes);
      const chunkLen = currentEnd - currentStart;

      // Every chunk except possibly the final chunk must be aligned to 256 KiB
      if (currentEnd < totalVideoBytes) {
        assert.strictEqual(chunkLen % (256 * 1024), 0);
      }
      currentStart = currentEnd;
      chunkCount++;
    }

    assert.strictEqual(chunkCount, 20); // 100 MiB / 5 MiB = 20 chunks
  });

  console.log('\n----------------------------------------------------------------');
  console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
  console.log('----------------------------------------------------------------\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAll();
