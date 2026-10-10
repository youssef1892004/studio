import { validateUrlForSSRF } from '../src/lib/ssrf-guard';
import { generateSecureOtp, timingSafeCompare, checkSendRateLimit, checkVerifyAttempts, recordFailedAttempt, clearFailedAttempts } from '../src/lib/otp-security';
import fs from 'fs';
import path from 'path';

interface TestResult {
  category: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function assert(category: string, name: string, condition: boolean, detail: string) {
  results.push({
    category,
    name,
    passed: condition,
    detail
  });
}

async function runTests() {
  console.log('==================================================');
  console.log('MUEJAM SECURITY REMEDIATION REGRESSION TEST SUITE');
  console.log('==================================================\n');

  // ----------------------------------------------------
  // 1. SSRF Hardening Tests
  // ----------------------------------------------------
  console.log('Running SSRF Guard Tests...');

  const ssrfCases = [
    { url: 'http://127.0.0.1/test.mp3', shouldPass: false, desc: 'IPv4 loopback (127.0.0.1)' },
    { url: 'http://localhost/test.mp3', shouldPass: false, desc: 'Localhost hostname' },
    { url: 'http://169.254.169.254/latest/meta-data/', shouldPass: false, desc: 'AWS/Cloud metadata IP' },
    { url: 'http://10.0.0.1/audio.mp3', shouldPass: false, desc: 'Private Class A (10.0.0.0/8)' },
    { url: 'http://192.168.1.1/audio.mp3', shouldPass: false, desc: 'Private Class C (192.168.0.0/16)' },
    { url: 'http://172.16.0.1/audio.mp3', shouldPass: false, desc: 'Private Class B (172.16.0.0/12)' },
    { url: 'http://[::1]/audio.mp3', shouldPass: false, desc: 'IPv6 loopback (::1)' },
    { url: 'http://[fc00::1]/audio.mp3', shouldPass: false, desc: 'IPv6 Unique Local (fc00::/7)' },
    { url: 'http://[fe80::1]/audio.mp3', shouldPass: false, desc: 'IPv6 Link-Local (fe80::/10)' },
    { url: 'http://attacker.com/exploit.mp3', shouldPass: false, desc: 'Disallowed external domain' },
    { url: 'https://s3.eu-south-1.wasabisys.com/muejam-prod/sample.mp3', shouldPass: true, desc: 'Allowed Wasabi domain' },
    { url: 'https://muejam-assets.s3.amazonaws.com/sample.mp3', shouldPass: true, desc: 'Allowed AWS S3 domain' },
  ];

  for (const c of ssrfCases) {
    const res = await validateUrlForSSRF(c.url);
    const passed = c.shouldPass ? res.valid : !res.valid;
    assert('SSRF Protection', c.desc, passed, res.reason || 'OK');
  }

  // ----------------------------------------------------
  // 2. OTP Security Tests
  // ----------------------------------------------------
  console.log('Running OTP Security Tests...');

  // CSPRNG range & randomness
  let allDigits = true;
  let allInRange = true;
  for (let i = 0; i < 50; i++) {
    const otp = generateSecureOtp();
    if (!/^\d{6}$/.test(otp)) allDigits = false;
    const num = parseInt(otp, 10);
    if (num < 100000 || num > 999999) allInRange = false;
  }
  assert('OTP Security', 'CSPRNG generates valid 6-digit numeric OTP [100000-999999]', allDigits && allInRange, 'Checked 50 iterations');

  // Constant-time compare
  const cmpMatch = timingSafeCompare('123456', '123456');
  const cmpMismatch = timingSafeCompare('123456', '654321');
  const cmpDiffLen = timingSafeCompare('123456', '12345');
  const cmpNull = timingSafeCompare(null, '123456');
  assert('OTP Security', 'Constant-time comparison matches identical strings', cmpMatch, 'Matched');
  assert('OTP Security', 'Constant-time comparison rejects mismatching strings', !cmpMismatch, 'Rejected mismatch');
  assert('OTP Security', 'Constant-time comparison safely handles length mismatch without throwing', !cmpDiffLen, 'Safe with diff length');
  assert('OTP Security', 'Constant-time comparison safely handles null/undefined inputs', !cmpNull, 'Safe with null');

  // Rate Limiting (Send OTP)
  const testEmailKey = `test-email-${Date.now()}`;
  const send1 = checkSendRateLimit(testEmailKey, 3, 60000);
  const send2 = checkSendRateLimit(testEmailKey, 3, 60000);
  const send3 = checkSendRateLimit(testEmailKey, 3, 60000);
  const send4 = checkSendRateLimit(testEmailKey, 3, 60000);
  assert('OTP Security', 'Send-OTP rate limit allows up to max requests', send1.allowed && send2.allowed && send3.allowed, 'Allowed 3 requests');
  assert('OTP Security', 'Send-OTP rate limit rejects requests beyond limit (HTTP 429)', !send4.allowed, `Rejected 4th request with retryAfter=${send4.retryAfterSeconds}s`);

  // Failed Attempts Lockout (Verify OTP)
  const testVerifyKey = `test-verify-${Date.now()}`;
  for (let i = 0; i < 5; i++) {
    recordFailedAttempt(testVerifyKey, 5, 60000);
  }
  const verifyCheck = checkVerifyAttempts(testVerifyKey);
  assert('OTP Security', 'Verify-OTP locks out user/IP after 5 consecutive failed attempts', !verifyCheck.allowed, 'Locked after 5 failures');
  clearFailedAttempts(testVerifyKey);
  const verifyCheckAfterClear = checkVerifyAttempts(testVerifyKey);
  assert('OTP Security', 'Verify-OTP clears lockout upon successful verification', verifyCheckAfterClear.allowed, 'Lockout cleared');

  // ----------------------------------------------------
  // 3. Server Action / Flight Surface Verification
  // ----------------------------------------------------
  console.log('Checking Server Action surfaces...');
  const s3ActionContent = fs.readFileSync(path.resolve('src/lib/s3-url-action.ts'), 'utf8');
  const hasUseServer = s3ActionContent.includes("'use server'") || s3ActionContent.includes('"use server"');
  assert('Surface Elimination', 's3-url-action.ts does not export "use server"', !hasUseServer, 'Removed Flight endpoint');

  // ----------------------------------------------------
  // 4. Client Bundle Secret Scan
  // ----------------------------------------------------
  console.log('Scanning client-side code and build output for secret leaks...');

  const layoutContent = fs.readFileSync(path.resolve('src/app/[locale]/layout.tsx'), 'utf8');
  const layoutExposesAdmin = layoutContent.includes('NEXT_PUBLIC_HASURA_ADMIN_SECRET') || layoutContent.includes('HASURA_ADMIN_SECRET');
  assert('Secret Exposure', 'layout.tsx does not inject HASURA_ADMIN_SECRET into window.__ENV', !layoutExposesAdmin, 'Clean');

  const dockerfileContent = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
  const dockerExposesAdmin = dockerfileContent.includes('NEXT_PUBLIC_HASURA_ADMIN_SECRET');
  assert('Secret Exposure', 'Dockerfile does not declare NEXT_PUBLIC_HASURA_ADMIN_SECRET build ARG/ENV', !dockerExposesAdmin, 'Clean');

  const composeContent = fs.readFileSync(path.resolve('docker-compose.yml'), 'utf8');
  const composeExposesAdmin = composeContent.includes('NEXT_PUBLIC_HASURA_ADMIN_SECRET');
  assert('Secret Exposure', 'docker-compose.yml does not declare NEXT_PUBLIC_HASURA_ADMIN_SECRET', !composeExposesAdmin, 'Clean');

  // Scan .next/static if available
  const staticDir = path.resolve('.next/static');
  if (fs.existsSync(staticDir)) {
    let foundSensitiveInStatic = false;
    const sensitiveTokens = ['HASURA_ADMIN_SECRET', 'NEXT_PUBLIC_HASURA_ADMIN_SECRET', 'PAYMOB_HMAC_SECRET'];
    
    function scanDir(dir: string) {
      const files = fs.readdirSync(dir);
      for (const f of files) {
        const full = path.join(dir, f);
        if (fs.statSync(full).isDirectory()) {
          scanDir(full);
        } else if (f.endsWith('.js')) {
          const content = fs.readFileSync(full, 'utf8');
          for (const token of sensitiveTokens) {
            if (content.includes(token)) {
              foundSensitiveInStatic = true;
              console.error(`[LEAK DETECTED] Found ${token} in ${full}`);
            }
          }
        }
      }
    }
    scanDir(staticDir);
    assert('Secret Exposure', '.next/static client JS bundle contains NO sensitive secret tokens', !foundSensitiveInStatic, foundSensitiveInStatic ? 'FAIL' : 'PASS (NOT FOUND)');
  }
  // ----------------------------------------------------
  // 5. Dependency & Engine Verification
  // ----------------------------------------------------
  console.log('Verifying patched dependency versions...');
  const pkgJson = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  const nextVer = pkgJson.dependencies?.next;
  assert('Dependency Patch', 'Next.js dependency is at security-patched release (^15.5.25)', nextVer === '^15.5.25' || nextVer === '15.5.25', `Configured: ${nextVer}`);
  assert('Dependency Patch', 'fast-xml-parser is overridden to patched version (5.11.1)', pkgJson.overrides?.['fast-xml-parser'] === '5.11.1', `Override: ${pkgJson.overrides?.['fast-xml-parser']}`);

  // ----------------------------------------------------
  // 6. Cookie & Header Security Verification
  // ----------------------------------------------------
  console.log('Verifying auth cookie flags in source code...');
  const authTokenRoute = fs.readFileSync(path.resolve('src/app/api/auth/token/route.ts'), 'utf8');
  const tokenHttpOnly = authTokenRoute.includes('httpOnly: true');
  assert('Cookie Security', 'Authentication cookie enforces httpOnly: true', tokenHttpOnly, 'Protected against XSS');

  const logoutRouteExists = fs.existsSync(path.resolve('src/app/api/auth/logout/route.ts'));
  assert('Cookie Security', 'Dedicated /api/auth/logout endpoint exists for clearing httpOnly cookies', logoutRouteExists, 'Present');

  // ----------------------------------------------------
  // 7. Project Authorization Guard Verification
  // ----------------------------------------------------
  console.log('Verifying project ownership guards across routes...');
  const projectAuthRoutes = [
    'src/app/api/project/manage-assets/route.ts',
    'src/app/api/project/save-editor-blocks/route.ts',
    'src/app/api/project/save-timeline/route.ts',
    'src/app/api/project/save-merged-block/route.ts',
    'src/app/api/projects/update-blocks/route.ts',
    'src/app/api/upload/route.ts',
    'src/app/api/project/upload-asset/route.ts',
    'src/app/api/project/upload-audio/route.ts',
    'src/app/api/render/route.ts',
  ];

  for (const rPath of projectAuthRoutes) {
    const content = fs.readFileSync(path.resolve(rPath), 'utf8');
    const hasOwnership = content.includes('verifyProjectOwnership');
    const hasAuth = content.includes('getUserId') || content.includes('verifyProjectOwnership');
    assert('Authorization Guards', `${rPath} enforces server-side project authorization`, hasOwnership && hasAuth, 'Enforced');
  }
  console.log('\n==================================================');
  console.log('TEST SUMMARY');
  console.log('==================================================\n');

  let passCount = 0;
  let failCount = 0;

  for (const r of results) {
    const mark = r.passed ? '✓ PASS' : '✗ FAIL';
    console.log(`[${mark}] [${r.category}] ${r.name} (${r.detail})`);
    if (r.passed) passCount++;
    else failCount++;
  }

  console.log(`\nTOTAL: ${results.length} | PASSED: ${passCount} | FAILED: ${failCount}`);
  if (failCount > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
