import { createStealthContext, ensureLoggedIn } from './auth-session';
import { getDb } from '../lib/db';
import type { ProspectRecord } from '../types';

const MAX_DMS_PER_DAY = 15;

function randomBetween(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function humanType(locator: any, text: string): Promise<void> {
  await locator.click();
  for (const char of text) {
    await locator.pressSequentially(char, { delay: randomBetween(60, 180) });
  }
  if (text.length > 50 && Math.random() > 0.7) {
    await locator.page().waitForTimeout(randomBetween(800, 2000));
  }
}

export function buildInitialDmText(
  prospect: ProspectRecord,
  _notionShareLink: string
): string {
  const context = prospect.post_context?.trim();

  if (context && context.length > 10) {
    const trimmedContext = context.length > 80 ? `${context.slice(0, 77)}...` : context;
    return `Hey! Saw your post about "${trimmedContext}" — I've been working on exactly this problem and have something that might help. Mind if I share?`;
  }

  return `Hey! I noticed you've been discussing productivity and organization — I built something that might be useful. Would you be open to taking a look?`;
}

export async function getDmCountToday(): Promise<number> {
  const db = await getDb();
  const today = new Date().toISOString().slice(0, 10);
  const result = await db.get<{ count: number }>(
    `SELECT COUNT(*) as count FROM prospects
     WHERE dm_status != 'queued'
     AND initial_dm_sent_at >= ?`,
    today
  );
  return result?.count ?? 0;
}

export async function sendInitialDM(
  prospect: ProspectRecord,
  notionShareLink: string
): Promise<void> {
  const todayCount = await getDmCountToday();
  if (todayCount >= MAX_DMS_PER_DAY) {
    throw new Error(`DM daily limit reached (${MAX_DMS_PER_DAY}/day). Current: ${todayCount}. Try again tomorrow.`);
  }

  if (prospect.dm_status !== 'queued') {
    throw new Error(`Prospect ${prospect.id} is not in 'queued' status (current: ${prospect.dm_status})`);
  }

  const platform = prospect.platform;
  const credentials = platform === 'twitter'
    ? { username: process.env.TWITTER_USERNAME ?? '', password: process.env.TWITTER_PASSWORD ?? '' }
    : { username: process.env.REDDIT_USERNAME ?? '', password: process.env.REDDIT_PASSWORD ?? '' };

  if (!credentials.username || !credentials.password) {
    throw new Error(`Missing credentials for ${platform}. Set ${platform.toUpperCase()}_USERNAME and ${platform.toUpperCase()}_PASSWORD env vars.`);
  }

  const { browser, context, sessionFile } = await createStealthContext(platform);
  const page = await context.newPage();
  const db = await getDb();

  try {
    const homeUrl = platform === 'twitter' ? 'https://twitter.com/home' : 'https://www.reddit.com/';
    await page.goto(homeUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1500, 2500));
    await ensureLoggedIn(page, platform, sessionFile, credentials);

    const messageText = buildInitialDmText(prospect, notionShareLink);

    if (platform === 'twitter') {
      const dmUrl = `https://twitter.com/messages/compose?recipient_id=${encodeURIComponent(prospect.username)}`;
      await page.goto(dmUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(randomBetween(2000, 3500));

      const composerSelector = '[data-testid="dmComposerInput"]';
      await page.waitForSelector(composerSelector, { timeout: 15000 });

      const composerLocator = page.locator(composerSelector);
      await humanType(composerLocator, messageText);
      await page.waitForTimeout(randomBetween(500, 1200));

      const sendBtn = page.getByRole('button', { name: /send/i });
      if (await sendBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await sendBtn.click();
      } else {
        await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(randomBetween(2000, 3500));

    } else {
      const dmUrl = `https://www.reddit.com/message/compose/?to=${encodeURIComponent(prospect.username)}`;
      await page.goto(dmUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(randomBetween(2000, 3000));

      const subjectLocator = page.locator('input[name="subject"], #subject');
      await humanType(subjectLocator, 'Quick question about organization systems');
      await page.waitForTimeout(randomBetween(400, 800));

      const bodyLocator = page.locator('textarea[name="message"], #message, [name="text"]');
      await humanType(bodyLocator, messageText);
      await page.waitForTimeout(randomBetween(600, 1200));

      await page.getByRole('button', { name: /send/i }).click();
      await page.waitForTimeout(randomBetween(2000, 4000));
    }

    const now = new Date().toISOString();
    const followUpDue = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    await db.run(
      `UPDATE prospects
       SET dm_status = 'dm_sent',
           initial_dm_sent_at = ?,
           last_interaction_at = ?,
           follow_up_due_at = ?,
           dm_count = dm_count + 1
       WHERE id = ?`,
      now, now, followUpDue, prospect.id
    );

    await db.run(
      `INSERT INTO conversations (prospect_id, direction, message_body, sent_at)
       VALUES (?, 'outbound', ?, ?)`,
      prospect.id, messageText, now
    );

    process.stdout.write(`[dm-sender] DM sent to ${platform}:${prospect.username} (prospect ${prospect.id})\n`);
    process.stdout.write(`[dm-sender] Daily DM count: ${todayCount + 1}/${MAX_DMS_PER_DAY}\n`);

  } finally {
    await context.close();
    await browser.close();
  }
}
