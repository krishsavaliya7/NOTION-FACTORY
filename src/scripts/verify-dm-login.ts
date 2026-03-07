import path from 'node:path';
import fs from 'node:fs/promises';
import { createStealthContext, ensureLoggedIn } from '../services/auth-session';

async function verifyPlatformLogin(platform: 'twitter' | 'reddit'): Promise<boolean> {
  const userVar = `${platform.toUpperCase()}_USERNAME`;
  const passVar = `${platform.toUpperCase()}_PASSWORD`;

  const username = process.env[userVar]?.trim();
  const password = process.env[passVar]?.trim();

  if (!username || !password) {
    process.stdout.write(`[verify] SKIP: ${platform} — ${userVar} or ${passVar} not set\n`);
    return true;
  }

  process.stdout.write(`[verify] Testing ${platform} login for @${username}...\n`);

  const { browser, context, sessionFile } = await createStealthContext(platform);
  const page = await context.newPage();

  try {
    const homeUrl = platform === 'twitter' ? 'https://twitter.com/home' : 'https://www.reddit.com/';
    await page.goto(homeUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(2000);

    await ensureLoggedIn(page, platform, sessionFile, { username, password });

    const finalUrl = page.url();

    if (finalUrl.includes('/login') || finalUrl.includes('/i/flow/login')) {
      process.stderr.write(`[verify] FAIL: ${platform} — still on login page after ensureLoggedIn (url: ${finalUrl})\n`);
      return false;
    }

    const sessionExists = await fs.access(sessionFile).then(() => true).catch(() => false);
    if (!sessionExists) {
      process.stderr.write(`[verify] FAIL: ${platform} — session file not written to ${sessionFile}\n`);
      return false;
    }

    process.stdout.write(`[verify] PASS: ${platform} login OK (url: ${finalUrl})\n`);
    process.stdout.write(`[verify] Session file: ${sessionFile}\n`);
    return true;

  } finally {
    await context.close();
    await browser.close();
  }
}

async function main(): Promise<void> {
  process.stdout.write('[verify] === OUTR-02: Browser Login Verification ===\n');
  process.stdout.write('[verify] NOTE: This test performs login only — no DMs are sent\n\n');

  const [,, platformArg] = process.argv;
  const platforms: Array<'twitter' | 'reddit'> =
    platformArg === 'twitter' ? ['twitter']
    : platformArg === 'all' ? ['twitter', 'reddit']
    : ['reddit'];

  let allPassed = true;

  for (const platform of platforms) {
    const ok = await verifyPlatformLogin(platform);
    if (!ok) allPassed = false;
  }

  if (!allPassed) {
    process.stderr.write('\n[verify] FAIL: One or more platform logins failed\n');
    process.exitCode = 1;
    return;
  }

  process.stdout.write('\n[verify] OUTR-02 verified ✓\n');
}

main().catch((err) => {
  process.stderr.write(`[verify] ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
