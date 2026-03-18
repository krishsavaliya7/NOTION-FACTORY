---
phase: 3
plan: 03
title: "Outreach Cycle & Reporting"
wave: 2
depends_on: [01]
requirements: [ORCH-01, ORCH-03]
files_modified:
  - src/scripts/cycle-outreach.ts
  - src/scripts/report.ts
  - src/services/state.ts
  - src/services/negotiation.ts
  - package.json
autonomous: true
estimated_tasks: 6
---

# Plan 03-03: Outreach Cycle & Reporting

## Objective
Build the `cycle:outreach` CLI script (prospect discovery, DM sending with budget allocation, negotiation, delivery) and the `report` CLI for owner visibility. This completes the full autonomous loop: after `cycle:create` publishes a template, `cycle:outreach` finds prospects and drives them to conversion — fulfilling ORCH-01 manager orchestration and ORCH-03 daily execution loop.

## Context
Per CONTEXT.md: 15 DMs/day cap (Reddit max 5, Twitter max 10), circuit breaker at 3 consecutive failures, 7-day active window for templates, delivery via Notion share link (free) or Gumroad link (paid). Report shows terminal table with all-time + today stats. All outreach services exist from Phase 2: `discoverProspects()`, `sendInitialDM()`, `getDmCountToday()`, `runNegotiationCycle()`, `getQueuedProspects()`, `markConverted()`.

## Tasks

<tasks>
<task id="1" title="Add getLatestActiveTemplate to state.ts">
Add a new function to `src/services/state.ts`:

```typescript
export async function getLatestActiveTemplate(): Promise<NotionTemplateRecord | null> {
  const db = await getDb();
  const row = await db.get(
    `SELECT * FROM notion_templates
     WHERE status = 'published'
       AND datetime(created_at) >= datetime('now', '-7 days')
     ORDER BY created_at DESC
     LIMIT 1`
  );
  return row ? mapRowToRecord(row) : null;
}
```

This returns the most recently published template within the 7-day active window, or null if none are active. Reuse the existing `mapRowToRecord` helper (or the existing row mapping pattern in state.ts).

Also add `getReportStats()` function for the report:

```typescript
export async function getReportStats(): Promise<{
  templates: { status: string; count: number; is_today: boolean }[];
  outreach: { dm_status: string; count: number; is_today: boolean }[];
  last_error: string | null;
}> {
  const db = await getDb();
  const allTemplates = await db.all("SELECT status, COUNT(*) as count FROM notion_templates GROUP BY status");
  const todayTemplates = await db.all("SELECT status, COUNT(*) as count FROM notion_templates WHERE date(created_at) = date('now') GROUP BY status");
  const allOutreach = await db.all("SELECT dm_status, COUNT(*) as count FROM prospects GROUP BY dm_status");
  const todayOutreach = await db.all("SELECT dm_status, COUNT(*) as count FROM prospects WHERE date(initial_dm_sent_at) = date('now') GROUP BY dm_status");
  const lastError = await db.get("SELECT error_log FROM notion_templates WHERE error_log IS NOT NULL ORDER BY updated_at DESC LIMIT 1");

  return {
    templates: [
      ...allTemplates.map((r: any) => ({ ...r, is_today: false })),
      ...todayTemplates.map((r: any) => ({ ...r, is_today: true })),
    ],
    outreach: [
      ...allOutreach.map((r: any) => ({ ...r, is_today: false })),
      ...todayOutreach.map((r: any) => ({ ...r, is_today: true })),
    ],
    last_error: lastError?.error_log || null,
  };
}
```
</task>

<task id="2" title="Add delivery message to negotiation.ts">
Extend `src/services/negotiation.ts` to support delivery mode. Add a helper:

```typescript
export async function sendDeliveryMessage(
  prospect: ProspectRecord,
  template: NotionTemplateRecord
): Promise<void> {
  const deliveryLink = (template.price > 0 && template.gumroad_link)
    ? template.gumroad_link
    : template.notion_share_link;

  if (!deliveryLink) {
    throw new Error(`No delivery link available for template ${template.id}`);
  }

  // Use the existing generateReply/OpenAI infrastructure to compose a natural delivery message
  // Add a delivery-mode system prompt that instructs:
  // "The prospect agreed to receive the template. Share this link naturally: {deliveryLink}. Thank them warmly. Ask if they have questions. Max 3 sentences."
  const deliveryMessage = await generateDeliveryReply(prospect, deliveryLink);
  await sendReply(prospect, deliveryMessage);
  await markConverted(prospect.id);
}
```

`generateDeliveryReply` should use the same OpenAI call pattern as `generateReply` but with a delivery-focused system prompt. If OpenAI is unavailable, fall back to a simple message: `"Here's your template: {deliveryLink} — let me know if you have any questions!"`.
</task>

<task id="3" title="Create cycle-outreach.ts entry point">
Create `src/scripts/cycle-outreach.ts` with the same entry point pattern as cycle-create.ts:

```typescript
async function main(): Promise<void> { /* ... */ }

if (require.main === module) {
  main()
    .then(() => { process.exitCode = 0; })
    .catch((err) => {
      process.stderr.write(`cycle:outreach failed: ${err.message}\n`);
      process.exitCode = 1;
    });
}
```

Lock name: `outreach.lock`. Same acquire/release/cleanup pattern as cycle-create.
</task>

<task id="4" title="Implement outreach pipeline logic" depends_on="1,2,3">
Inside `main()` of cycle-outreach.ts, after lock acquisition and initDb():

**Step 1 — Get active template:**
```typescript
const template = await getLatestActiveTemplate();
if (!template) {
  process.stderr.write('[outreach] No active template (published within 7 days). Skipping.\n');
  // Still run negotiation for existing conversations
  await runNegotiationCycle();
  return;
}
```

**Step 2 — Discover prospects (only for latest template):**
```typescript
await discoverProspects(template.id, template.topic_name, ['reddit', 'twitter']);
```

**Step 3 — DM sending with budget allocation:**
```typescript
const dmBudget = 15;
const todayCount = await getDmCountToday();
const remaining = Math.max(0, dmBudget - todayCount);
const prospects = await getQueuedProspects(remaining);

// Dynamic allocation: count by platform, cap Reddit at 5
let redditSent = 0;
let twitterSent = 0;
let consecutiveFailures = 0;
const CIRCUIT_BREAKER = 3;

for (const prospect of prospects) {
  if (prospect.platform === 'reddit' && redditSent >= 5) continue;
  if (prospect.platform === 'twitter' && twitterSent >= 10) continue;

  try {
    await sendInitialDM(prospect, template.notion_share_link);
    if (prospect.platform === 'reddit') redditSent++;
    else twitterSent++;
    consecutiveFailures = 0;
  } catch (err) {
    consecutiveFailures++;
    process.stderr.write(`[outreach] DM failed (${consecutiveFailures}/${CIRCUIT_BREAKER}): ${err.message}\n`);
    if (consecutiveFailures >= CIRCUIT_BREAKER) {
      process.stderr.write('[outreach] Circuit breaker triggered\n');
      break;
    }
  }
}
```

**Step 4 — Run negotiation cycle:**
```typescript
await runNegotiationCycle(template.id, { template, deliveryHandler: sendDeliveryMessage });
```

**Step 5 — Log results:**
Append completed/failed log entry with dmsSent, repliesFound, conversions, circuit_breaker_hit.
</task>

<task id="5" title="Create report.ts CLI">
Create `src/scripts/report.ts`:

```typescript
import { initDb } from '../lib/db';
import { getReportStats } from '../services/state';

async function main(): Promise<void> {
  await initDb();
  const stats = await getReportStats();

  // Build terminal table
  const allTemplates: Record<string, number> = {};
  const todayTemplates: Record<string, number> = {};
  for (const row of stats.templates) {
    if (row.is_today) todayTemplates[row.status] = row.count;
    else allTemplates[row.status] = row.count;
  }

  const allOutreach: Record<string, number> = {};
  const todayOutreach: Record<string, number> = {};
  for (const row of stats.outreach) {
    if (row.is_today) todayOutreach[row.dm_status] = row.count;
    else allOutreach[row.dm_status] = row.count;
  }

  // Print formatted report using console.log with manual padding
  // Match the format from research: Templates section (Ideas, Generating, Published, Failed)
  // and Outreach section (DMs Sent, Replies, Conversions, Rejections)
  // Show all-time and today columns side by side
  // Include last error if present

  console.log('');
  console.log('  FACTORY Status Report');
  console.log('  ' + '='.repeat(45));
  console.log('');
  // ... format and print template stats and outreach stats
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(`report failed: ${err.message}\n`);
    process.exitCode = 1;
  });
}
```

Use `String.padEnd()` for column alignment. No external libraries.
</task>

<task id="6" title="Add package.json script entries" depends_on="3,5">
Add to `package.json` scripts:

```json
"cycle:outreach": "tsx src/scripts/cycle-outreach.ts",
"report": "tsx src/scripts/report.ts"
```

Keep all existing scripts intact.
</task>
</tasks>

## Verification
- `npm run cycle:outreach` runs without errors when a published template exists within 7 days. Exits 0.
- When no active template exists, outreach logs "No active template" and still runs negotiation, exits 0.
- Running `npm run cycle:outreach` twice simultaneously: second instance exits with lock message.
- Circuit breaker: after 3 consecutive DM failures, DM loop halts (visible in log).
- DM budget: Reddit prospects capped at 5, total capped at 15 per day.
- `npm run report` displays formatted terminal table with template and outreach stats, exits 0.
- After a successful creation + outreach cycle, `.data/cycle-log.jsonl` contains entries from both commands.
- TypeScript compilation: `npx tsc --noEmit` passes.

## must_haves
- Manager triggers outreach logic after template is published, completing a full autonomous loop (ORCH-01)
- Daily execution loop runs end-to-end: discovery, DMs, negotiation, delivery (ORCH-03)
- DM budget allocation enforces Reddit max 5 and total 15 per day
- Circuit breaker halts DM sending at 3 consecutive failures
- 7-day template lifecycle window — only discover prospects for recently published templates
- Delivery flow sends Notion share link (free) or Gumroad link (paid) based on template price
- Owner can see pipeline stats via `npm run report`
