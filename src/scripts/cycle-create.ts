import { initDb } from '../lib/db';
import { acquireLock, releaseLock, ensureLockCleanup } from '../lib/lock';
import { appendLog } from '../lib/logger';
import { getRecoveryState } from '../services/state';
import { researchAndStoreTopic } from '../services/scraper';
import { generateTemplateContent } from '../services/generator';
import type { CycleLogEntry } from '../types/cycle';

async function main(): Promise<void> {
  const got = await acquireLock('create.lock');
  if (!got) {
    process.stderr.write('[cycle:create] Another instance is running — exiting\n');
    return;
  }
  ensureLockCleanup('create.lock');

  const startTime = Date.now();
  let templateId: number | undefined;
  let topicName: string | undefined;
  let templateStatus: string | undefined;

  try {
    await appendLog({ timestamp: new Date().toISOString(), command: 'cycle-create', status: 'started' });
    await initDb();

    // Recovery check
    const recovery = await getRecoveryState();
    let targetId: number;

    if (recovery && recovery.status !== 'failed') {
      // Resume incomplete work
      process.stdout.write(`[cycle:create] Resuming template ${recovery.id}: "${recovery.topic}"\n`);
      targetId = recovery.id;
      topicName = recovery.topic;
    } else {
      // Fresh creation
      process.stdout.write('[cycle:create] Starting fresh creation cycle\n');
      const result = await researchAndStoreTopic('reddit', 'notion template');
      targetId = result.idea.id;
      topicName = result.extractedTopic?.topic_name ?? result.idea.topic;
      process.stdout.write(`[cycle:create] Researched topic: "${topicName}" (id: ${targetId})\n`);
    }

    templateId = targetId;

    // Generate + publish with one retry
    let lastError: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await generateTemplateContent(targetId);
        templateStatus = 'published';
        lastError = undefined;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt === 0) {
          process.stderr.write(`[cycle:create] Generation failed, retrying: ${lastError}\n`);
        }
      }
    }

    if (lastError) {
      throw new Error(lastError);
    }

    process.stdout.write(`[cycle:create] Template ${targetId} completed successfully\n`);

    await appendLog({
      timestamp: new Date().toISOString(),
      command: 'cycle-create',
      status: 'completed',
      duration_ms: Date.now() - startTime,
      details: { template_id: templateId, template_topic: topicName, template_status: templateStatus },
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await appendLog({
      timestamp: new Date().toISOString(),
      command: 'cycle-create',
      status: 'failed',
      duration_ms: Date.now() - startTime,
      details: { template_id: templateId, template_topic: topicName, error: errorMsg },
    });
    throw err;
  } finally {
    await releaseLock('create.lock');
  }
}

if (require.main === module) {
  main()
    .then(() => { process.exitCode = 0; })
    .catch((err) => {
      process.stderr.write(`cycle:create failed: ${err.message}\n`);
      process.exitCode = 1;
    });
}
