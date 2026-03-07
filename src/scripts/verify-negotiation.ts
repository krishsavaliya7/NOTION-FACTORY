import { closeDb, getDb, initDb } from '../lib/db';
import { generateReply, getConversationHistory } from '../services/negotiation';

async function seedMockConversation(templateId = 1): Promise<number> {
  const db = await getDb();

  const result = await db.run(
    `INSERT INTO prospects (template_id, platform, username, post_context, dm_status, initial_dm_sent_at, last_interaction_at)
     VALUES (?, 'reddit', 'verify_test_user_negotiation', 'I struggle to keep my projects organized', 'replied', ?, ?)`,
    templateId,
    new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    new Date().toISOString()
  );

  const prospectId = result.lastID!;

  await db.run(
    `INSERT INTO conversations (prospect_id, direction, message_body, sent_at)
     VALUES (?, 'outbound', ?, ?)`,
    prospectId,
    'Hey! Saw your post about keeping projects organized — I built something that might help. Would you be open to taking a look?',
    new Date(Date.now() - 59 * 60 * 1000).toISOString()
  );

  await db.run(
    `INSERT INTO conversations (prospect_id, direction, message_body, sent_at)
     VALUES (?, 'inbound', ?, ?)`,
    prospectId,
    'Sure, what is it? Is it free?',
    new Date(Date.now() - 10 * 60 * 1000).toISOString()
  );

  return prospectId;
}

async function cleanupMockProspect(prospectId: number): Promise<void> {
  const db = await getDb();
  await db.run('DELETE FROM conversations WHERE prospect_id = ?', prospectId);
  await db.run('DELETE FROM prospects WHERE id = ?', prospectId);
}

async function main(): Promise<void> {
  process.stdout.write('[verify] === OUTR-03: Negotiation Loop Verification ===\n');
  process.stdout.write('[verify] NOTE: This is a dry-run — no real DMs are sent\n\n');

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    process.stdout.write('[verify] SKIP: OPENAI_API_KEY not set — cannot test LLM generation\n');
    process.stdout.write('[verify] Set OPENAI_API_KEY to run full OUTR-03 verification\n');
    return;
  }

  await initDb();

  const [, , rawTemplateId] = process.argv;
  const templateId = Number.parseInt(rawTemplateId ?? '1', 10);
  const prospectId = await seedMockConversation(templateId);

  process.stdout.write(`[verify] Seeded mock prospect id=${prospectId} with 2-turn conversation\n`);

  try {
    const history = await getConversationHistory(prospectId, 5);
    if (history.length < 2) {
      process.stderr.write(`[verify] FAIL: Expected 2 conversation turns, got ${history.length}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`[verify] PASS: Loaded ${history.length} conversation turns\n`);

    const templateContext = {
      topic: 'Notion Productivity System',
      pain_point: 'difficulty keeping projects organized',
      notion_share_link: 'https://notion.so/test-template-verify',
    };

    process.stdout.write('[verify] Calling generateReply()...\n');
    const reply = await generateReply(prospectId, templateContext);

    if (!reply) {
      process.stderr.write('[verify] FAIL: generateReply() returned null\n');
      process.exitCode = 1;
      return;
    }

    const wordCount = reply.trim().split(/\s+/).length;
    process.stdout.write(`[verify] Generated reply (${wordCount} words): "${reply}"\n`);

    if (wordCount > 100) {
      process.stderr.write(`[verify] FAIL: Reply exceeds 100 words (${wordCount})\n`);
      process.exitCode = 1;
      return;
    }

    const spamSignals = ['buy now', 'limited time', 'act now', 'discount', 'offer', 'exclusive offer'];
    const lowerReply = reply.toLowerCase();
    const foundSpam = spamSignals.filter((signal) => lowerReply.includes(signal));
    if (foundSpam.length > 0) {
      process.stderr.write(`[verify] FAIL: Reply contains spam signals: ${foundSpam.join(', ')}\n`);
      process.exitCode = 1;
      return;
    }

    process.stdout.write('[verify] PASS: Reply is under 100 words and spam-free\n');
    process.stdout.write('[verify] OUTR-03 verified ✓\n');
  } finally {
    await cleanupMockProspect(prospectId);
    process.stdout.write(`[verify] Cleaned up mock prospect ${prospectId}\n`);
    await closeDb();
  }
}

main().catch((err) => {
  process.stderr.write(`[verify] ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
