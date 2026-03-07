import path from 'node:path';
import fs from 'node:fs/promises';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { chromium } = require('playwright-extra') as typeof import('playwright-extra');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { chromium: pwChromium } = require('playwright') as typeof import('playwright');
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { getDb } from '../lib/db';
import type { ProspectRecord } from '../types';

// NOTE: playwright-extra types don't fully extend playwright's chromium type in strict mode.
// Use the require() cast above (as recommended in Plan 02) — this compiles cleanly with
// "strict": true + "module": "CommonJS" (which is what tsconfig.json specifies).
chromium.use(StealthPlugin());

// On Windows, playwright-extra defaults to chromium_headless_shell which has an ICU
// file-descriptor bug. We resolve the regular chrome.exe path from playwright's chromium
// and pass it as executablePath to all launches.
function getChromiumExecutablePath(): string {
  try {
    return pwChromium.executablePath();
  } catch {
    return '';
  }
}

// --- Reuse scraper patterns ---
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

export interface ProspectCandidate {
  platform: 'twitter' | 'reddit';
  username: string;
  post_url: string | null;
  post_context: string | null;
}

// --- Reddit JSON API fallback (used when browser launch fails) ---
async function scrapeRedditProspectsViaJson(query: string): Promise<ProspectCandidate[]> {
  const candidates: ProspectCandidate[] = [];
  const endpoint = `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=new&t=week&limit=25`;
  const resp = await fetch(endpoint, {
    headers: { 'user-agent': USER_AGENTS[randomBetween(0, USER_AGENTS.length - 1)] }
  });
  if (!resp.ok) {
    throw new Error(`Reddit JSON API returned ${resp.status}`);
  }
  const payload = await resp.json() as {
    data?: { children?: Array<{ data?: { author?: string; permalink?: string; selftext?: string } }> };
  };
  for (const child of payload.data?.children ?? []) {
    const author = child.data?.author;
    const permalink = child.data?.permalink;
    const selftext = child.data?.selftext ?? '';
    if (author && author !== '[deleted]' && author !== 'AutoModerator') {
      candidates.push({
        platform: 'reddit',
        username: author,
        post_url: permalink ? `https://www.reddit.com${permalink}` : null,
        post_context: selftext.slice(0, 300) || null,
      });
    }
  }
  return candidates;
}

// --- Reddit: Extract usernames from post listings via browser (with JSON fallback) ---
export async function scrapeRedditProspects(query: string): Promise<ProspectCandidate[]> {
  const executablePath = getChromiumExecutablePath();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

  // If browser launch fails (e.g. ICU error on Windows), fall back to JSON API
  try {
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  } catch {
    process.stderr.write('[prospect-discovery] browser launch failed, falling back to Reddit JSON API\n');
    return scrapeRedditProspectsViaJson(query);
  }

  const candidates: ProspectCandidate[] = [];

  try {
    const context = await browser.newContext({
      userAgent: USER_AGENTS[randomBetween(0, USER_AGENTS.length - 1)],
      viewport: VIEWPORTS[randomBetween(0, VIEWPORTS.length - 1)],
      locale: 'en-US',
      timezoneId: 'America/New_York',
    });
    const page = await context.newPage();

    const searchUrl = `https://www.reddit.com/search/?q=${encodeURIComponent(query)}&sort=new&t=week`;
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1200, 2500));

    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, randomBetween(600, 1200));
      await page.waitForTimeout(randomBetween(700, 1500));
    }

    // Extract username + post context from search results
    // Use data attributes and ARIA roles — not CSS classes
    const extracted = await page.evaluate(() => {
      const results: Array<{ username: string; post_url: string; post_context: string }> = [];
      // Reddit new UI: each post is an article or shreddit-post element
      const posts = Array.from(document.querySelectorAll<HTMLElement>(
        'article, shreddit-post, [data-testid="post-container"]'
      ));

      for (const post of posts) {
        // Author link: typically contains /user/xxx
        const authorLink = post.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
        const titleLink = post.querySelector<HTMLAnchorElement>('a[href*="/r/"]');
        const bodyEl = post.querySelector<HTMLElement>(
          '[data-click-id="text"], [slot="text-body"]'
        );

        const username = authorLink?.href?.match(/\/user\/([^/?]+)/)?.[1] ?? '';
        const post_url = titleLink?.href ?? '';
        const post_context = bodyEl?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 300) ?? '';

        if (username) {
          results.push({ username, post_url, post_context });
        }
      }
      return results;
    });

    for (const item of extracted) {
      candidates.push({
        platform: 'reddit',
        username: item.username,
        post_url: item.post_url || null,
        post_context: item.post_context || null,
      });
    }

    // Fallback: Reddit JSON API to get author usernames if browser extraction returned nothing
    if (candidates.length === 0) {
      const jsonCandidates = await scrapeRedditProspectsViaJson(query);
      candidates.push(...jsonCandidates);
    }
  } finally {
    await browser.close();
  }

  return candidates;
}

// --- Twitter/X: Stealth search for keyword, extract tweet authors ---
export async function scrapeTwitterSearch(query: string): Promise<ProspectCandidate[]> {
  const executablePath = getChromiumExecutablePath();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

  try {
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  } catch {
    process.stderr.write('[prospect-discovery] Twitter browser launch failed, returning empty\n');
    return [];
  }

  const candidates: ProspectCandidate[] = [];

  try {
    const context = await browser.newContext({
      userAgent: USER_AGENTS[randomBetween(0, USER_AGENTS.length - 1)],
      viewport: VIEWPORTS[randomBetween(0, VIEWPORTS.length - 1)],
      locale: 'en-US',
      timezoneId: 'America/New_York',
    });
    const page = await context.newPage();

    const searchUrl = `https://twitter.com/search?q=${encodeURIComponent(query)}&f=live`;
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(2000, 3500));

    // Scroll to load more tweets
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, randomBetween(600, 1200));
      await page.waitForTimeout(randomBetween(800, 1800));
    }

    // Extract authors using data-testid attributes ONLY (CSS classes are unstable)
    const extracted = await page.evaluate(() => {
      const results: Array<{ username: string; post_url: string; post_context: string }> = [];
      const tweets = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="tweet"]'));

      for (const tweet of tweets) {
        // Username element: data-testid="User-Name" > span that contains @handle
        const userNameEl = tweet.querySelector<HTMLElement>('[data-testid="User-Name"]');
        // The actual @handle is in a span containing "@"
        const handleSpans = userNameEl ? Array.from(userNameEl.querySelectorAll<HTMLElement>('span')) : [];
        const handleSpan = handleSpans.find(s => s.innerText?.startsWith('@'));
        const username = handleSpan?.innerText?.replace('@', '').trim() ?? '';

        // Tweet text: data-testid="tweetText"
        const textEl = tweet.querySelector<HTMLElement>('[data-testid="tweetText"]');
        const post_context = textEl?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 300) ?? '';

        // Tweet link: find <a> with href matching /status/
        const statusLink = tweet.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
        const post_url = statusLink?.href ?? '';

        if (username) {
          results.push({ username, post_url, post_context });
        }
      }
      return results;
    });

    for (const item of extracted) {
      candidates.push({
        platform: 'twitter',
        username: item.username,
        post_url: item.post_url || null,
        post_context: item.post_context || null,
      });
    }
  } finally {
    await browser.close();
  }

  return candidates;
}

// --- Main: discover + persist prospects for a template ---
export async function discoverProspects(
  templateId: number,
  query: string,
  platforms: Array<'twitter' | 'reddit'> = ['reddit']
): Promise<ProspectRecord[]> {
  const db = await getDb();
  const allCandidates: ProspectCandidate[] = [];

  for (const platform of platforms) {
    try {
      const candidates = platform === 'reddit'
        ? await scrapeRedditProspects(query)
        : await scrapeTwitterSearch(query);
      allCandidates.push(...candidates);
    } catch (err) {
      // Log but continue — one platform failure should not block the other
      process.stderr.write(`[prospect-discovery] ${platform} scrape failed: ${err instanceof Error ? err.message : String(err)}\n`);
    }
  }

  // Deduplicate candidates by username+platform before insert
  const seen = new Set<string>();
  const unique = allCandidates.filter(c => {
    const key = `${c.platform}:${c.username.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const inserted: ProspectRecord[] = [];

  for (const candidate of unique) {
    // Check for existing row (dedup by template_id + platform + username)
    const existing = await db.get<{ id: number }>(
      'SELECT id FROM prospects WHERE template_id = ? AND platform = ? AND username = ?',
      templateId,
      candidate.platform,
      candidate.username.toLowerCase()
    );

    if (existing) continue;

    const result = await db.run(
      `INSERT INTO prospects (template_id, platform, username, post_url, post_context, dm_status)
       VALUES (?, ?, ?, ?, ?, 'queued')`,
      templateId,
      candidate.platform,
      candidate.username.toLowerCase(),
      candidate.post_url,
      candidate.post_context
    );

    const row = await db.get<ProspectRecord>(
      'SELECT * FROM prospects WHERE id = ?',
      result.lastID
    );

    if (row) inserted.push(row);
  }

  return inserted;
}

// Suppress unused import warnings for path/fs (reserved for session persistence in later plans)
void path;
void fs;
