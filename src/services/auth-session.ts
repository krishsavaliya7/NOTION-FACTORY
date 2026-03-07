import path from 'node:path';
import fs from 'node:fs/promises';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { chromium } = require('playwright-extra') as typeof import('playwright-extra');
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { Browser, BrowserContext, Page } from 'playwright';

chromium.use(StealthPlugin());

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
] as const;

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

function randomBetween(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function humanType(page: Page, selector: string, text: string): Promise<void> {
  const locator = page.locator(selector);
  await locator.click();
  for (const char of text) {
    await locator.pressSequentially(char, { delay: randomBetween(60, 180) });
  }
  if (text.length > 20 && Math.random() > 0.7) {
    await page.waitForTimeout(randomBetween(400, 900));
  }
}

export interface StealthContextResult {
  browser: Browser;
  context: BrowserContext;
  sessionFile: string;
}

export async function createStealthContext(
  platform: 'twitter' | 'reddit'
): Promise<StealthContextResult> {
  const sessionDir = path.resolve(process.cwd(), '.data', 'sessions');
  await fs.mkdir(sessionDir, { recursive: true });
  const sessionFile = path.join(sessionDir, `${platform}-session.json`);

  const hasSession = await fs.access(sessionFile).then(() => true).catch(() => false);
  const viewport = VIEWPORTS[randomBetween(0, VIEWPORTS.length - 1)];
  const userAgent = USER_AGENTS[randomBetween(0, USER_AGENTS.length - 1)];

  const browser = await (chromium as any).launch({ headless: true });
  const context = await browser.newContext({
    userAgent,
    viewport,
    locale: 'en-US',
    timezoneId: 'America/New_York',
    ...(hasSession ? { storageState: sessionFile } : {}),
  });

  return { browser, context, sessionFile };
}

export async function saveSession(
  context: BrowserContext,
  sessionFile: string
): Promise<void> {
  await context.storageState({ path: sessionFile });
}

export async function ensureLoggedIn(
  page: Page,
  platform: 'twitter' | 'reddit',
  sessionFile: string,
  credentials: { username: string; password: string }
): Promise<void> {
  const currentUrl = page.url();

  const isLoginPage =
    currentUrl.includes('/login') ||
    currentUrl.includes('/i/flow/login') ||
    currentUrl === 'about:blank' ||
    currentUrl === '';

  if (!isLoginPage) {
    process.stdout.write(`[auth-session] Session valid for ${platform} (url: ${currentUrl})\n`);
    return;
  }

  await fs.unlink(sessionFile).catch(() => {});

  process.stdout.write(`[auth-session] Logging in to ${platform}...\n`);

  if (platform === 'twitter') {
    await page.goto('https://twitter.com/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1500, 2500));

    await humanType(page, '[autocomplete="username"], input[name="text"]', credentials.username);
    await page.waitForTimeout(randomBetween(500, 900));
    await page.keyboard.press('Tab');
    await page.waitForTimeout(randomBetween(300, 700));

    const nextBtn = page.getByRole('button', { name: /next/i });
    if (await nextBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await nextBtn.click();
      await page.waitForTimeout(randomBetween(1000, 2000));
    }

    await humanType(page, 'input[name="password"], [autocomplete="current-password"]', credentials.password);
    await page.waitForTimeout(randomBetween(500, 800));
    await page.getByRole('button', { name: /log in/i }).click();
    await page.waitForTimeout(randomBetween(3000, 5000));

  } else {
    await page.goto('https://www.reddit.com/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1500, 2500));

    await humanType(page, '#loginUsername, input[name="username"]', credentials.username);
    await page.waitForTimeout(randomBetween(400, 800));
    await humanType(page, '#loginPassword, input[name="password"]', credentials.password);
    await page.waitForTimeout(randomBetween(400, 700));

    await page.click('[type="submit"], button[class*="login"]');
    await page.waitForTimeout(randomBetween(3000, 5000));
  }

  const postLoginUrl = page.url();
  if (postLoginUrl.includes('/challenge') || postLoginUrl.includes('/i/flow/consent')) {
    process.stderr.write(
      `[auth-session] WARNING: ${platform} login hit a challenge/CAPTCHA at ${postLoginUrl}. ` +
      `Manual verification required. Skipping session save.\n`
    );
    return;
  }

  if (postLoginUrl.includes('/login') || postLoginUrl.includes('/i/flow/login')) {
    throw new Error(
      `[auth-session] Login failed for ${platform} — still on login page after submit (url: ${postLoginUrl}). ` +
      `Check ${platform.toUpperCase()}_USERNAME/PASSWORD env vars.`
    );
  }

  process.stdout.write(`[auth-session] Login successful for ${platform} (url: ${postLoginUrl})\n`);

  await page.mouse.wheel(0, randomBetween(300, 700));
  await page.waitForTimeout(randomBetween(1500, 3000));

  await saveSession(page.context(), sessionFile);
  process.stdout.write(`[auth-session] Session saved to ${sessionFile}\n`);
}
