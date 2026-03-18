import { initDb } from '../lib/db';
import { getReportStats } from '../services/state';
import { readLog } from '../lib/logger';

function pad(str: string, len: number): string {
  return str.padEnd(len);
}

async function main(): Promise<void> {
  await initDb();
  const stats = await getReportStats();
  const logs = await readLog();

  const allT: Record<string, number> = {};
  const todayT: Record<string, number> = {};
  for (const row of stats.templates) {
    if (row.is_today) todayT[row.status] = row.count;
    else allT[row.status] = row.count;
  }

  const allO: Record<string, number> = {};
  const todayO: Record<string, number> = {};
  for (const row of stats.outreach) {
    if (row.is_today) todayO[row.dm_status] = row.count;
    else allO[row.dm_status] = row.count;
  }

  const line = '='.repeat(47);
  console.log('');
  console.log(`  FACTORY Status Report`);
  console.log(`  ${line}`);
  console.log('');
  console.log(`  ${pad('Templates', 20)} ${pad('All-Time', 12)} ${pad('Today', 8)}`);
  console.log(`  ${pad('---------', 20)} ${pad('--------', 12)} ${pad('-----', 8)}`);
  for (const s of ['idea', 'researching', 'generating', 'published', 'failed']) {
    console.log(`  ${pad(s.charAt(0).toUpperCase() + s.slice(1), 20)} ${pad(String(allT[s] ?? 0), 12)} ${pad(String(todayT[s] ?? 0), 8)}`);
  }
  console.log('');
  console.log(`  ${pad('Outreach', 20)} ${pad('All-Time', 12)} ${pad('Today', 8)}`);
  console.log(`  ${pad('--------', 20)} ${pad('--------', 12)} ${pad('-----', 8)}`);
  for (const [label, key] of [['DMs Sent', 'dm_sent'], ['Replies', 'replied'], ['Negotiating', 'negotiating'], ['Conversions', 'converted'], ['Rejections', 'rejected']]) {
    console.log(`  ${pad(label, 20)} ${pad(String(allO[key] ?? 0), 12)} ${pad(String(todayO[key] ?? 0), 8)}`);
  }
  console.log('');
  if (stats.last_error) {
    const truncated = stats.last_error.length > 60 ? stats.last_error.slice(0, 60) + '...' : stats.last_error;
    console.log(`  Last Error: ${truncated}`);
  }
  console.log(`  Recent runs: ${logs.length}`);
  console.log(`  ${line}`);
  console.log('');
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(`report failed: ${err.message}\n`);
    process.exitCode = 1;
  });
}
