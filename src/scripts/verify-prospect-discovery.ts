import { initDb, closeDb } from '../lib/db';
import { discoverProspects } from '../services/prospect-discovery';

async function main(): Promise<void> {
  // Use template_id=1 (assumes Phase 1 created at least one record) or accept from CLI
  const [,, rawTemplateId, ...queryParts] = process.argv;
  const templateId = Number.parseInt(rawTemplateId ?? '1', 10);
  const query = queryParts.join(' ').trim() || 'notion template productivity system';

  process.stdout.write(`[verify] Running prospect discovery for templateId=${templateId}, query="${query}"\n`);
  process.stdout.write('[verify] Platform: reddit only (safe, no auth required)\n');

  await initDb();

  const prospects = await discoverProspects(templateId, query, ['reddit']);

  if (prospects.length === 0) {
    process.stderr.write('[verify] FAIL: No prospects discovered. Check network access or query relevance.\n');
    process.exitCode = 1;
    return;
  }

  process.stdout.write(`[verify] PASS: Discovered ${prospects.length} prospect(s):\n`);
  for (const p of prospects) {
    process.stdout.write(`  - ${p.platform}:${p.username} (${p.post_url ?? 'no url'}) [${p.dm_status}]\n`);
  }

  // Verify deduplication: run again, should return 0 new insertions
  const second = await discoverProspects(templateId, query, ['reddit']);
  if (second.length > 0) {
    process.stderr.write(`[verify] FAIL: Deduplication broken — second run inserted ${second.length} duplicate(s)\n`);
    process.exitCode = 1;
    return;
  }

  process.stdout.write('[verify] PASS: Deduplication working — second run inserted 0 duplicates\n');
  process.stdout.write('[verify] OUTR-01 verified ✓\n');

  await closeDb();
}

main().catch((err) => {
  process.stderr.write(`[verify] ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
