'use strict';

const fs = require('fs');
const path = require('path');

function respond(decision, reason) {
  const payload = reason ? { decision, reason } : { decision };
  process.stdout.write(JSON.stringify(payload) + '\n');
  process.exit(0);
}

function normalizePath(rawPath, cwd) {
  if (!rawPath || typeof rawPath !== 'string') return { abs: '', rel: '', base: '' };
  const trimmed = rawPath.trim();
  const expanded = trimmed.startsWith('~/') || trimmed.startsWith('~\\')
    ? path.join(process.env.USERPROFILE || process.env.HOME || '~', trimmed.slice(2))
    : trimmed;
  const repoRoot = cwd ? path.resolve(cwd) : path.resolve(__dirname, '..', '..');
  const absNative = path.isAbsolute(expanded) ? path.normalize(expanded) : path.resolve(repoRoot, expanded);
  const abs = absNative.replace(/\\/g, '/');
  const rootPosix = repoRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const rel = abs.toLowerCase().startsWith(rootPosix.toLowerCase() + '/')
    ? abs.slice(rootPosix.length + 1)
    : trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  const base = path.posix.basename(abs);
  return { abs, rel, base };
}

function checkCommand(commandLine) {
  const cmd = String(commandLine || '').trim();
  if (!cmd) return respond('allow');

  const denyRules = [
    { re: /\bgit\s+reset\b[^\n]*--hard\b/i, reason: 'Blocked destructive git reset --hard to protect uncommitted workspace changes.' },
    { re: /\bgit\s+checkout\s+--(?:\s|$)/i, reason: 'Blocked destructive git checkout -- to protect uncommitted workspace changes.' },
    { re: /\bgit\s+clean\b[^\n]*(?:-[a-z]*f|--force)/i, reason: 'Blocked destructive git clean -f to protect untracked files.' },
    { re: /\bgit\s+stash\s+(?:drop|clear)\b/i, reason: 'Blocked destructive git stash drop/clear.' },
    { re: /(?:^|[\s;|&])rm\s+(?:-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|-r\s+-f|-f\s+-r)(?:\s|$)/i, reason: 'Blocked destructive rm -rf command.' },
    { re: /\bhasura\s+migrate\b/i, reason: 'Blocked Hasura database migration command.' },
    { re: /\bpsql\b/i, reason: 'Blocked direct psql database command.' },
    { re: /\bprisma\s+migrate\b/i, reason: 'Blocked Prisma database migration command.' },
  ];

  for (const rule of denyRules) {
    if (rule.re.test(cmd)) {
      return respond('deny', rule.reason);
    }
  }

  const askRules = [
    { re: /\b(?:npm|pnpm)\s+(?:install|i|add|remove|uninstall|update)\b/i, reason: 'Package installation/mutation requires explicit user approval.' },
    { re: /run-creative-brain-test\.js|run-v4-pro-verification\.js|run-asset-intelligence-phase3\.js|verify-real-/i, reason: 'Live paid external API test runner requires explicit user confirmation.' },
    { re: /\bgit\s+push\b/i, reason: 'Pushing to a remote git repository requires explicit user confirmation.' },
  ];

  for (const rule of askRules) {
    if (rule.re.test(cmd)) {
      return respond('ask', rule.reason);
    }
  }

  return respond('allow');
}

function checkFilePath(rawPath, cwd) {
  const { abs, rel, base } = normalizePath(rawPath, cwd);
  if (!abs && !rel) return respond('allow');

  const protectedRules = [
    { test: () => /(^|\/)src\/app\/([^/]+\/)?admin(\/|$)/i.test(rel), reason: 'Blocked edit inside protected admin routes.' },
    { test: () => /(^|\/)src\/app\/api\/admin(\/|$)/i.test(rel), reason: 'Blocked edit inside protected admin API routes.' },
    { test: () => /(^|\/)src\/app\/api\/payments(\/|$)/i.test(rel), reason: 'Blocked edit inside protected payments API routes.' },
    { test: () => /(^|\/)src\/server\/payments(\/|$)/i.test(rel), reason: 'Blocked edit inside protected server payments module.' },
    { test: () => /(^|\/)src\/components\/payments(\/|$)/i.test(rel), reason: 'Blocked edit inside protected payments UI components.' },
    { test: () => /(^|\/)src\/app\/(\[locale\]|[^/]+)\/checkout(\/|$)/i.test(rel), reason: 'Blocked edit inside protected checkout route.' },
    { test: () => /(^|\/)src\/app\/(\[locale\]|[^/]+)\/payment-success(\/|$)/i.test(rel), reason: 'Blocked edit inside protected payment-success route.' },
    { test: () => /(^|\/)migrations(\/|$)/i.test(rel), reason: 'Blocked edit inside database migrations directory.' },
    { test: () => /^\.env(\.local|\.production(\..+)?)?$/i.test(base), reason: 'Blocked edit to sensitive .env file.' },
    { test: () => /(^|\/)\.gemini\/config\/skills(\/|$)/i.test(abs) || /^~\/\.gemini\/config\/skills(\/|$)/i.test(String(rawPath || '').replace(/\\/g, '/')), reason: 'Blocked edit to global ~/.gemini/config/skills/.' },
  ];

  for (const rule of protectedRules) {
    if (rule.test()) {
      return respond('deny', rule.reason);
    }
  }

  return respond('allow');
}

function main() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    return respond('allow');
  }
  if (!raw || !raw.trim()) return respond('allow');

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return respond('allow');
  }

  const toolName = String(payload?.toolCall?.name || '').toLowerCase();
  const args = payload?.toolCall?.args || {};
  const cwd = payload?.cwd;

  if (toolName === 'run_command') {
    return checkCommand(args.CommandLine ?? args.commandLine ?? '');
  }

  if (toolName === 'write_file' || toolName === 'edit_file') {
    return checkFilePath(args.Path ?? args.path ?? '', cwd);
  }

  return respond('allow');
}

main();
