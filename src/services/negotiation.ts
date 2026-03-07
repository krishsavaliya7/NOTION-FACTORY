import OpenAI from 'openai';
import { getDb } from '../lib/db';
import { createStealthContext, ensureLoggedIn } from './auth-session';
import {
  getProspectsNeedingFollowUp,
  getProspectsWithReplies,
  markRejected,
  updateProspectDmStatus,
} from './state';
import type { ConversationTurn, ProspectRecord } from '../types';

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const MAX_REPLY_WORDS = 100;
const SPAM_SIGNALS = ['buy now', 'limited time', 'act now', 'discount', 'offer', 'exclusive offer'];
const FALLBACK_REPLY = "Thanks for your reply! Let me know if you'd like more details.";

export interface TemplateContext {
  topic: string;
  pain_point: string;
  notion_share_link: string;
}

function getOpenAIClient(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  return new OpenAI({ apiKey });
}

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

function isSpammy(text: string): boolean {
  const lower = text.toLowerCase();
  return SPAM_SIGNALS.some((signal) => lower.includes(signal));
}

function isTooLong(text: string): boolean {
  return text.trim().split(/\s+/).length > MAX_REPLY_WORDS;
}

function normalizeReply(text: string | null | undefined): string | null {
  const normalized = text?.trim();
  return normalized ? normalized : null;
}

async function callOpenAI(
  client: OpenAI,
  systemPrompt: string,
  messages: Array<{ role: 'assistant' | 'user'; content: string }>
): Promise<string | null> {
  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;

  try {
    const response = await client.chat.completions.create({
      model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages,
        { role: 'user', content: 'Reply in max 2 sentences, warm and natural.' },
      ],
    });

    return normalizeReply(response.choices[0]?.message?.content);
  } catch (err) {
    process.stderr.write(`[negotiation] OpenAI call failed: ${err instanceof Error ? err.message : String(err)}\n`);
    return null;
  }
}

export async function getConversationHistory(
  prospectId: number,
  limit = 5
): Promise<ConversationTurn[]> {
  const db = await getDb();
  const rows = await db.all<ConversationTurn[]>(
    `SELECT * FROM conversations
     WHERE prospect_id = ?
     ORDER BY sent_at DESC
     LIMIT ?`,
    prospectId,
    limit
  );

  return rows;
}

export async function generateReply(
  prospectId: number,
  templateContext: TemplateContext
): Promise<string | null> {
  const client = getOpenAIClient();
  if (!client) {
    process.stdout.write('[negotiation] OPENAI_API_KEY not set — skipping reply generation\n');
    return null;
  }

  const history = await getConversationHistory(prospectId, 5);
  const messages: Array<{ role: 'assistant' | 'user'; content: string }> = [...history]
    .reverse()
    .map((turn) => ({
      role: turn.direction === 'outbound' ? 'assistant' : 'user',
      content: turn.message_body,
    }));

  const systemPrompt = [
    'You are a helpful person recommending a Notion template.',
    `You sent an initial message about a template that solves: ${templateContext.pain_point}.`,
    `The template is available at: ${templateContext.notion_share_link}.`,
    'Rules:',
    '- Be conversational, warm, NOT salesy',
    '- Max 2 sentences per reply',
    '- Never send the link in the first message',
    '- If they ask for the link, share it naturally',
    '- If they say no thanks, wish them well and stop',
    '- If they have not replied after 2 days, send one friendly follow-up',
  ].join('\n');

  let reply = await callOpenAI(client, systemPrompt, messages);

  if (reply && (isSpammy(reply) || isTooLong(reply))) {
    process.stderr.write('[negotiation] Reply failed guardrails, retrying once\n');
    reply = await callOpenAI(client, systemPrompt, messages);
  }

  if (!reply || isSpammy(reply) || isTooLong(reply)) {
    return FALLBACK_REPLY;
  }

  return reply;
}

export async function checkForReplies(platform: 'twitter' | 'reddit', _templateId: number): Promise<number> {
  const credentials = platform === 'twitter'
    ? { username: process.env.TWITTER_USERNAME ?? '', password: process.env.TWITTER_PASSWORD ?? '' }
    : { username: process.env.REDDIT_USERNAME ?? '', password: process.env.REDDIT_PASSWORD ?? '' };

  if (!credentials.username || !credentials.password) {
    process.stdout.write(`[negotiation] ${platform} credentials missing, skipping inbox poll\n`);
    return 0;
  }

  const db = await getDb();
  const { browser, context, sessionFile } = await createStealthContext(platform);
  const page = await context.newPage();
  let repliesFound = 0;

  try {
    const homeUrl = platform === 'twitter' ? 'https://twitter.com/home' : 'https://www.reddit.com/';
    await page.goto(homeUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1500, 2500));
    await ensureLoggedIn(page, platform, sessionFile, credentials);

    const inboxUrl = platform === 'twitter'
      ? 'https://twitter.com/messages'
      : 'https://www.reddit.com/message/messages/';
    await page.goto(inboxUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1500, 3000));

    const prospects = await db.all<Array<{ id: number; username: string }>>(
      `SELECT id, username FROM prospects
       WHERE platform = ? AND dm_status IN ('dm_sent', 'negotiating')`,
      platform
    );

    for (const prospect of prospects) {
      const lastInbound = await db.get<{ sent_at: string }>(
        `SELECT sent_at FROM conversations
         WHERE prospect_id = ? AND direction = 'inbound'
         ORDER BY sent_at DESC LIMIT 1`,
        prospect.id
      );

      const threadUrl = platform === 'twitter'
        ? `https://twitter.com/messages/compose?recipient_id=${encodeURIComponent(prospect.username)}`
        : 'https://www.reddit.com/message/messages/';
      await page.goto(threadUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(randomBetween(1200, 2200));

      if (platform === 'twitter') {
        const inboundMessages = await page.evaluate(() => {
          const entries = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="messageEntry"]'));
          return entries
            .filter((entry) => !entry.querySelector('[data-testid="tweetText"]')?.closest('[data-testid="DM_Conversation_Avatar"]'))
            .map((entry) => ({
              text: entry.querySelector<HTMLElement>('[data-testid="tweetText"]')?.innerText?.trim() ?? '',
              timestamp: entry.querySelector<HTMLElement>('time')?.getAttribute('datetime') ?? '',
            }))
            .filter((m) => m.text.length > 0);
        });

        for (const msg of inboundMessages) {
          if (!msg.text || !msg.timestamp) continue;
          if (lastInbound && msg.timestamp <= lastInbound.sent_at) continue;

          await db.run(
            `INSERT INTO conversations (prospect_id, direction, message_body, sent_at)
             VALUES (?, 'inbound', ?, ?)`,
            prospect.id,
            msg.text,
            msg.timestamp
          );
          await updateProspectDmStatus(prospect.id, 'replied', { last_interaction_at: new Date().toISOString() });
          repliesFound++;
        }
      } else {
        const inboundMessages = await page.evaluate(async (targetUsername: string) => {
          try {
            const response = await fetch('https://www.reddit.com/message/messages.json?limit=25', {
              credentials: 'include',
            });
            if (!response.ok) {
              return [] as Array<{ text: string; timestamp: string }>;
            }

            const data = await response.json() as {
              data?: {
                children?: Array<{ data?: { author?: string; body?: string; created_utc?: number } }>;
              };
            };

            return (data.data?.children ?? [])
              .filter((child) => child.data?.author?.toLowerCase() === targetUsername.toLowerCase())
              .map((child) => ({
                text: child.data?.body?.trim() ?? '',
                timestamp: child.data?.created_utc ? new Date(child.data.created_utc * 1000).toISOString() : '',
              }))
              .filter((m) => m.text.length > 0);
          } catch {
            return [] as Array<{ text: string; timestamp: string }>;
          }
        }, prospect.username);

        for (const msg of inboundMessages) {
          if (!msg.text) continue;
          if (lastInbound && msg.timestamp && msg.timestamp <= lastInbound.sent_at) continue;

          await db.run(
            `INSERT INTO conversations (prospect_id, direction, message_body, sent_at)
             VALUES (?, 'inbound', ?, ?)`,
            prospect.id,
            msg.text,
            msg.timestamp || new Date().toISOString()
          );
          await updateProspectDmStatus(prospect.id, 'replied', { last_interaction_at: new Date().toISOString() });
          repliesFound++;
        }
      }
    }
  } finally {
    await context.close();
    await browser.close();
  }

  return repliesFound;
}

export async function sendReply(prospect: ProspectRecord, replyText: string): Promise<void> {
  const credentials = prospect.platform === 'twitter'
    ? { username: process.env.TWITTER_USERNAME ?? '', password: process.env.TWITTER_PASSWORD ?? '' }
    : { username: process.env.REDDIT_USERNAME ?? '', password: process.env.REDDIT_PASSWORD ?? '' };

  if (!credentials.username || !credentials.password) {
    throw new Error(`Missing credentials for ${prospect.platform}`);
  }

  const db = await getDb();
  const { browser, context, sessionFile } = await createStealthContext(prospect.platform);
  const page = await context.newPage();

  try {
    const homeUrl = prospect.platform === 'twitter' ? 'https://twitter.com/home' : 'https://www.reddit.com/';
    await page.goto(homeUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(randomBetween(1500, 2500));
    await ensureLoggedIn(page, prospect.platform, sessionFile, credentials);

    if (prospect.platform === 'twitter') {
      const threadUrl = `https://twitter.com/messages/compose?recipient_id=${encodeURIComponent(prospect.username)}`;
      await page.goto(threadUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(randomBetween(1800, 2600));

      await page.waitForSelector('[data-testid="dmComposerInput"]', { timeout: 15000 });
      const composer = page.locator('[data-testid="dmComposerInput"]');
      await humanType(composer, replyText);
      await page.waitForTimeout(randomBetween(500, 1200));

      const sendBtn = page.getByRole('button', { name: /send/i });
      if (await sendBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await sendBtn.click();
      } else {
        await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(randomBetween(1200, 2200));
    } else {
      const replyUrl = `https://www.reddit.com/message/compose/?to=${encodeURIComponent(prospect.username)}`;
      await page.goto(replyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(randomBetween(1600, 2400));

      const subjectLocator = page.locator('input[name="subject"], #subject');
      await humanType(subjectLocator, 'Re: your question');
      await page.waitForTimeout(randomBetween(400, 700));

      const bodyLocator = page.locator('textarea[name="message"], #message, [name="text"]');
      await humanType(bodyLocator, replyText);
      await page.waitForTimeout(randomBetween(500, 900));
      await page.getByRole('button', { name: /send/i }).click();
      await page.waitForTimeout(randomBetween(1200, 2200));
    }

    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO conversations (prospect_id, direction, message_body, sent_at)
       VALUES (?, 'outbound', ?, ?)`,
      prospect.id,
      replyText,
      now
    );
    await updateProspectDmStatus(prospect.id, 'negotiating', { last_interaction_at: now });
  } finally {
    await context.close();
    await browser.close();
  }
}

export async function runNegotiationCycle(templateId: number, templateContext: TemplateContext): Promise<void> {
  process.stdout.write('[negotiation] Starting negotiation cycle\n');

  for (const platform of ['twitter', 'reddit'] as const) {
    try {
      const found = await checkForReplies(platform, templateId);
      process.stdout.write(`[negotiation] ${platform}: found ${found} new replies\n`);
    } catch (err) {
      process.stderr.write(
        `[negotiation] ${platform} reply check failed: ${err instanceof Error ? err.message : String(err)}\n`
      );
    }
  }

  const repliedProspects = await getProspectsWithReplies();
  for (const prospect of repliedProspects) {
    try {
      const lastInbound = await getConversationHistory(prospect.id, 1);
      const inboundText = lastInbound[0]?.message_body?.toLowerCase() ?? '';
      const rejected = ['no thanks', 'not interested', 'stop', 'unsubscribe', 'leave me alone'].some((signal) =>
        inboundText.includes(signal)
      );

      if (rejected) {
        await sendReply(prospect, 'No worries at all — thanks for the reply, and have a great day!');
        await markRejected(prospect.id);
        continue;
      }

      const reply = await generateReply(prospect.id, templateContext);
      if (!reply) {
        continue;
      }

      await sendReply(prospect, reply);
    } catch (err) {
      process.stderr.write(
        `[negotiation] Failed processing prospect ${prospect.id}: ${err instanceof Error ? err.message : String(err)}\n`
      );
    }
  }

  const followUps = await getProspectsNeedingFollowUp();
  const db = await getDb();
  for (const prospect of followUps) {
    try {
      await sendReply(
        prospect,
        'Hey, just checking in on my earlier message — happy to share more details if useful.'
      );
      await db.run(
        `UPDATE prospects
         SET dm_status = 'negotiating',
             follow_up_due_at = NULL,
             last_interaction_at = ?
         WHERE id = ?`,
        new Date().toISOString(),
        prospect.id
      );
    } catch (err) {
      process.stderr.write(
        `[negotiation] Follow-up failed for prospect ${prospect.id}: ${err instanceof Error ? err.message : String(err)}\n`
      );
    }
  }

  process.stdout.write('[negotiation] Negotiation cycle complete\n');
}
