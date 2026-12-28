const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

function findLocalChromiumExecutable() {
  const explicit = (process.env.VIDEO_LAB_BROWSER_PATH || process.env.CHROME_PATH || '').trim();
  if (explicit && fs.existsSync(explicit)) {
    return { executablePath: explicit, kind: 'env_override' };
  }

  const localAppData = process.env.LOCALAPPDATA || '';
  const pwRoot = path.join(localAppData, 'ms-playwright');
  if (localAppData && fs.existsSync(pwRoot)) {
    const dirs = fs.readdirSync(pwRoot).sort().reverse();
    // Prefer full chrome.exe over headless shell (full chrome has broader WebCodecs/Canvas codec support)
    for (const d of dirs) {
      if (d.startsWith('chromium-')) {
        const candidate = path.join(pwRoot, d, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(candidate)) {
          return { executablePath: candidate, kind: `ms-playwright:${d}` };
        }
      }
    }
    for (const d of dirs) {
      if (d.startsWith('chromium_headless_shell-')) {
        const candidate = path.join(pwRoot, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
        if (fs.existsSync(candidate)) {
          return { executablePath: candidate, kind: `ms-playwright-headless:${d}` };
        }
      }
    }
  }

  const systemCandidates = [
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  for (const c of systemCandidates) {
    if (c && fs.existsSync(c)) {
      return { executablePath: c, kind: 'system_browser' };
    }
  }

  throw new Error(
    'No local Chromium/Edge executable found. Checked ms-playwright cache and system Chrome/Edge paths.'
  );
}

/**
 * Launches cached Chromium in headless mode and attaches a strict offline network guard
 * blocking any request outside 127.0.0.1 / localhost / data: / blob:.
 */
async function launchOfflineLabBrowser(options = {}) {
  const located = findLocalChromiumExecutable();
  const blockedUrls = [];

  const browser = await chromium.launch({
    executablePath: located.executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--autoplay-policy=no-user-gesture-required',
      '--enable-features=WebCodecs',
      ...(Array.isArray(options.extraArgs) ? options.extraArgs : []),
    ],
  });

  const context = await browser.newContext({
    viewport: options.viewport || { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });

  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    try {
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }
      const parsed = new URL(reqUrl);
      const host = parsed.hostname.toLowerCase();
      if (host === '127.0.0.1' || host === 'localhost' || host === '::1') {
        return route.continue();
      }
    } catch {}
    blockedUrls.push(reqUrl);
    return route.abort('blockedbyclient');
  });

  return {
    browser,
    context,
    browserInfo: located,
    blockedUrls,
    async close() {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}

module.exports = {
  findLocalChromiumExecutable,
  launchOfflineLabBrowser,
};
