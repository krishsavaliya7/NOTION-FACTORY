import { initDb } from '../lib/db';
import { acquireLock, releaseLock, ensureLockCleanup } from '../lib/lock';
import { appendLog } from '../lib/logger';
import {
  getLatestActiveTemplate,
  getQueuedProspects,
  getTemplateById,
  markConverted,
} from '../services/state';
import { discoverProspects } from '../services/prospect-discovery';
import { sendInitialDM, getDmCountToday } from '../services/dm-sender';
import { runNegotiationCycle, generateReply, sendReply, getConversationHistory } from '../services/negotiation';
import type { CycleLogEntry } from '../types/cycle';

const DM_BUDGET = 15;
const REDDIT_CAP = 5;
const TWITTER_CAP = 10;
const CIRCUIT_BREAKER_THRESHOLD = 3;

async function main(): Promise<void> {
  const got = await acquireLock('outreach.lock');
  if (!got) {
    process.stderr.write('[cycle:outreach] Another instance is running — exiting\n');
    return;
  }
  ensureLockCleanup('outreach.lock');

  const startTime = Date.now();
  let dmsSent = 0;
  let repliesFound = 0;
  let conversions = 0;
  let circuitBreakerHit = false;

  try {
    await appendLog({ timestamp: new Date().toISOString(), command: 'cycle-outreach', status: 'started' });
    await initDb();

    // Get active template (published within 7 days)
    const template = await getLatestActiveTemplate();

    if (!template) {
      process.stdout.write('[cycle:outreach] No active template (published within 7 days)\n');
    } else {
      process.stdout.write(`[cycle:outreach] Active template: "${template.topic}" (id: ${template.id})\n`);

      // Discover prospects for latest template
      try {
        await discoverProspects(template.id, template.topic, ['reddit', 'twitter']);
      } catch (err) {
        process.stderr.write(`[cycle:outreach] Discovery failed: ${err instanceof Error ? err.message : String(err)}\n`);
      }

      // DM sending with budget allocation
      const todayCount = await getDmCountToday();
      const remaining = Math.max(0, DM_BUDGET - todayCount);
      const prospects = await getQueuedProspects(remaining);

      let redditSent = 0;
      let twitterSent = 0;
      let consecutiveFailures = 0;

      for (const prospect of prospects) {
        if (prospect.platform === 'reddit' && redditSent >= REDDIT_CAP) continue;
        if (prospect.platform === 'twitter' && twitterSent >= TWITTER_CAP) continue;

        try {
          await sendInitialDM(prospect, template.notion_share_link ?? '');
          if (prospect.platform === 'reddit') redditSent++;
          else twitterSent++;
          dmsSent++;
          consecutiveFailures = 0;
        } catch (err) {
          consecutiveFailures++;
          process.stderr.write(
            `[cycle:outreach] DM failed (${consecutiveFailures}/${CIRCUIT_BREAKER_THRESHOLD}): ${err instanceof Error ? err.message : String(err)}\n`
          );
          if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
            process.stderr.write('[cycle:outreach] Circuit breaker triggered — halting DM sending\n');
            circuitBreakerHit = true;
            break;
          }
        }
      }

      // Run negotiation cycle
      try {
        await runNegotiationCycle(template.id, {
          topic: template.topic,
          pain_point: template.topic,
          notion_share_link: template.notion_share_link ?? '',
        });
      } catch (err) {
        process.stderr.write(`[cycle:outreach] Negotiation failed: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    }

    process.stdout.write(`[cycle:outreach] Complete — DMs: ${dmsSent}, Circuit breaker: ${circuitBreakerHit}\n`);

    await appendLog({
      timestamp: new Date().toISOString(),
      command: 'cycle-outreach',
      status: 'completed',
      duration_ms: Date.now() - startTime,
      details: { dms_sent: dmsSent, replies_found: repliesFound, conversions, circuit_breaker_hit: circuitBreakerHit },
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await appendLog({
      timestamp: new Date().toISOString(),
      command: 'cycle-outreach',
      status: 'failed',
      duration_ms: Date.now() - startTime,
      details: { dms_sent: dmsSent, error: errorMsg, circuit_breaker_hit: circuitBreakerHit },
    });
    throw err;
  } finally {
    await releaseLock('outreach.lock');
  }
}

if (require.main === module) {
  main()
    .then(() => { process.exitCode = 0; })
    .catch((err) => {
      process.stderr.write(`cycle:outreach failed: ${err.message}\n`);
      process.exitCode = 1;
    });
}
