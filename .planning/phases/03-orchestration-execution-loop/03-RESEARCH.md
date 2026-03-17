# Phase 3: Orchestration & Execution Loop — Research

**Researched:** 2026-03-17
**Phase:** 03-orchestration-execution-loop
**Requirements:** ORCH-01, ORCH-03

---

## 1. Codebase Analysis

### Existing Functions — Full API Surface

**Creation Pipeline (cycle:create):**

| Step | Service | Function | Input | Output |
|------|---------|----------|-------|--------|
| 1. Resume check | state.ts | `getRecoveryState()` | — | `NotionTemplateRecord \| null` |
| 2. Scrape trends | scraper.ts | `researchAndStoreTopic(platform, query)` | `('reddit', query)` | `TrendResearchResult` with `.idea.id` |
| 3. Generate + publish | generator.ts | `generateTemplateContent(topicId)` | topic ID | `TemplateGenerationResult` |

`generateTemplateContent` internally calls: `planTemplateStructure()` → `populateTemplatePages()` → `publishGeneratedTemplate()` → `markPublished()` or `schedulePublishRetry()` or `logError()`.

**Outreach Pipeline (cycle:outreach):**

| Step | Service | Function | Input | Output |
|------|---------|----------|-------|--------|
| 1. Get latest template | state.ts | `getTemplateById(id)` | template ID | `NotionTemplateRecord` |
| 2. Discover prospects | prospect-discovery.ts | `discoverProspects(templateId, topic, platform)` | template ID, topic, platforms | `ProspectCandidate[]` |
| 3. Get queued prospects | state.ts | `getQueuedProspects(limit)` | limit number | `ProspectRecord[]` |
| 4. Send DMs | dm-sender.ts | `sendInitialDM(prospect, shareLink)` | prospect, link | void |
| 5. Check DM count | dm-sender.ts | `getDmCountToday()` | — | number |
| 6. Run negotiation | negotiation.ts | `runNegotiationCycle(templateId, context)` | template ID, context | void |

**Report (npm run report):**

| Function | Service | Purpose |
|----------|---------|---------|
| `generateOwnerReport()` | state.ts | Returns `OwnerReport` with byStatus counts |

**DB helpers already available:**

- `getDb()` / `initDb()` — singleton connection
- `getRecoveryState()` — finds incomplete templates
- `getQueuedProspects(limit)` — queued DM targets
- `getDmCountToday()` — tracks daily DM budget
- `markConverted()` / `markRejected()` — conversion tracking
- `getProspectsWithReplies()` / `getProspectsNeedingFollowUp()` — negotiation state

### Call Chain: cycle:create

```
src/scripts/cycle-create.ts
├── acquireLock('.data/create.lock')
├── appendLog('cycle-create', 'started')
├── getRecoveryState()
│   ├── if found: resume from last_successful_step
│   └── if null: start fresh
├── researchAndStoreTopic('reddit', query)
│   ├── scrapeNicheTrends() → extractTopicFromScrape() → createIdea()
│   └── returns { idea.id, extractedTopic }
├── generateTemplateContent(idea.id)
│   ├── updateStatus(id, 'generating')
│   ├── planTemplateStructure() → populateTemplatePages()
│   ├── publishGeneratedTemplate()
│   └── markPublished() | schedulePublishRetry() | logError()
├── appendLog('cycle-create', 'completed', { templateId, status })
└── releaseLock('.data/create.lock')
```

### Call Chain: cycle:outreach

```
src/scripts/cycle-outreach.ts
├── acquireLock('.data/outreach.lock')
├── appendLog('cycle-outreach', 'started')
├── getLatestActiveTemplate()  // NEW: query published within 7 days
├── discoverProspects(templateId, topic, ['reddit', 'twitter'])
├── getQueuedProspects(15)  // respecting daily budget
├── for each prospect (with circuit breaker):
│   ├── check platform cap (Reddit: 5, Twitter: 10)
│   ├── sendInitialDM(prospect, shareLink)
│   └── on failure: increment consecutiveFailures
│       └── if >= 3: break (circuit breaker)
├── runNegotiationCycle(templateId, templateContext)
├── appendLog('cycle-outreach', 'completed', { dmsSent, repliesFound })
└── releaseLock('.data/outreach.lock')
```

---

## 2. Architecture Approach

### File Structure

```
src/
├── lib/
│   ├── db.ts                    ← MODIFY: add price/gumroad_link columns
│   ├── lock.ts                  ← NEW: per-command lock file utils
│   └── logger.ts                ← NEW: JSONL append logger
├── services/
│   └── (existing — no changes)
├── scripts/
│   ├── cycle-create.ts          ← NEW: creation pipeline orchestrator
│   ├── cycle-outreach.ts        ← NEW: outreach pipeline orchestrator
│   └── report.ts                ← NEW: owner report CLI
└── types/
    └── index.ts                 ← MODIFY: add CycleLogEntry type
```

### Entry Point Pattern

Match existing `verify-*.ts` pattern — standalone tsx scripts with `if (require.main === module)`:

```typescript
// src/scripts/cycle-create.ts
async function main(): Promise<void> { /* ... */ }

if (require.main === module) {
  main()
    .then(() => { process.exitCode = 0; })
    .catch((err) => {
      process.stderr.write(`cycle:create failed: ${err.message}\n`);
      process.exitCode = 1;
    });
}
```

### package.json additions

```json
{
  "scripts": {
    "cycle:create": "tsx src/scripts/cycle-create.ts",
    "cycle:outreach": "tsx src/scripts/cycle-outreach.ts",
    "report": "tsx src/scripts/report.ts"
  }
}
```

---

## 3. Lock File Pattern

Simple PID-based lock with stale detection:

```typescript
// src/lib/lock.ts
import fs from 'node:fs/promises';
import path from 'node:path';

const LOCK_DIR = path.resolve(process.cwd(), '.data');
const STALE_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

export async function acquireLock(lockName: string): Promise<boolean> {
  const lockPath = path.join(LOCK_DIR, lockName);
  await fs.mkdir(LOCK_DIR, { recursive: true });

  try {
    const existing = await fs.readFile(lockPath, 'utf-8');
    const { pid, timestamp } = JSON.parse(existing);
    const age = Date.now() - timestamp;

    // Check if process is still alive
    try { process.kill(pid, 0); } catch { /* process dead, stale lock */ await fs.unlink(lockPath); }

    // If alive but too old, consider stale
    if (age > STALE_THRESHOLD_MS) { await fs.unlink(lockPath); }
    else { return false; } // Lock held by active process
  } catch { /* No lock file or parse error — safe to proceed */ }

  await fs.writeFile(lockPath, JSON.stringify({ pid: process.pid, timestamp: Date.now() }));
  return true;
}

export async function releaseLock(lockName: string): Promise<void> {
  const lockPath = path.join(LOCK_DIR, lockName);
  try { await fs.unlink(lockPath); } catch { /* already removed */ }
}
```

Register cleanup on process exit signals (SIGINT, SIGTERM, uncaughtException).

---

## 4. JSONL Logging

### Log Entry Schema

```typescript
export interface CycleLogEntry {
  timestamp: string;       // ISO 8601
  command: 'cycle-create' | 'cycle-outreach';
  status: 'started' | 'completed' | 'failed';
  duration_ms?: number;
  details?: {
    template_id?: number;
    template_topic?: string;
    template_status?: string;
    dms_sent?: number;
    replies_found?: number;
    conversions?: number;
    circuit_breaker_hit?: boolean;
    error?: string;
  };
}
```

### Append Pattern

```typescript
// src/lib/logger.ts
import fs from 'node:fs/promises';
import path from 'node:path';

const LOG_PATH = path.resolve(process.cwd(), '.data/cycle-log.jsonl');

export async function appendLog(entry: CycleLogEntry): Promise<void> {
  const line = JSON.stringify(entry) + '\n';
  await fs.appendFile(LOG_PATH, line, 'utf-8');
}

export async function readLog(): Promise<CycleLogEntry[]> {
  try {
    const content = await fs.readFile(LOG_PATH, 'utf-8');
    return content.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch { return []; }
}
```

No rotation needed for v1 — file grows slowly at 1-2 entries/day.

---

## 5. Circuit Breaker

Simple counter-based approach within a single outreach run:

```typescript
let consecutiveFailures = 0;
const CIRCUIT_BREAKER_THRESHOLD = 3;

for (const prospect of queuedProspects) {
  try {
    await sendInitialDM(prospect, shareLink);
    consecutiveFailures = 0; // Reset on success
  } catch (err) {
    consecutiveFailures++;
    process.stderr.write(`[outreach] DM failed (${consecutiveFailures}/${CIRCUIT_BREAKER_THRESHOLD}): ${err.message}\n`);

    if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      process.stderr.write('[outreach] Circuit breaker triggered — halting DM sending\n');
      break;
    }
  }
}
```

Counter resets between runs (it's a local variable, not persisted). Resets on each successful DM within a run.

---

## 6. DB Schema Changes

### New Columns on `notion_templates`

```sql
ALTER TABLE notion_templates ADD COLUMN price REAL DEFAULT 0;
ALTER TABLE notion_templates ADD COLUMN gumroad_link TEXT;
```

### Migration (using existing pattern)

```typescript
// In src/lib/db.ts
async function ensurePriceColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>("PRAGMA table_info(notion_templates)");
  if (!columns.some((c) => c.name === "price")) {
    await db.exec("ALTER TABLE notion_templates ADD COLUMN price REAL DEFAULT 0;");
  }
}

async function ensureGumroadLinkColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>("PRAGMA table_info(notion_templates)");
  if (!columns.some((c) => c.name === "gumroad_link")) {
    // Column already exists from Phase 1 schema but may be null
    // No migration needed — gumroad_link is already in CREATE_TABLE_SQL
  }
}
```

Note: `gumroad_link` already exists in the schema (line 14 of state.ts `RawNotionTemplateRow`). Only `price` needs adding.

---

## 7. Template Lifecycle

### Latest Published Template (within 7 days)

```sql
SELECT * FROM notion_templates
WHERE status = 'published'
  AND datetime(created_at) >= datetime('now', '-7 days')
ORDER BY created_at DESC
LIMIT 1
```

### Active Negotiations Past Expiry

The negotiation cycle already operates on ALL prospects with `dm_status IN ('dm_sent', 'negotiating', 'replied')` regardless of template age. This behavior naturally continues past the 7-day window. No code change needed — `runNegotiationCycle` queries by `dm_status`, not by template age.

### Template Retirement

A template is effectively retired when:
1. It's older than 7 days AND
2. No prospects have `dm_status IN ('dm_sent', 'replied', 'negotiating')`

No explicit "retired" status needed — the 7-day window filter in `getLatestActiveTemplate()` handles it.

---

## 8. Delivery Flow

### Decision Tree

```
prospect converts (says "yes")
├── getTemplateById(prospect.template_id)
│   └── template.price > 0 AND template.gumroad_link IS NOT NULL?
│       ├── YES → deliveryLink = template.gumroad_link
│       └── NO  → deliveryLink = template.notion_share_link
├── generateDeliveryMessage(prospect, conversationHistory, deliveryLink)
│   └── LLM composes natural delivery message with link embedded
└── sendReply(prospect, deliveryMessage)
    └── markConverted(prospect.id)
```

### LLM Delivery Message

Extend the `generateReply` system prompt to include a delivery mode:

```
If the prospect has agreed to receive the template:
- Share the link naturally: "${deliveryLink}"
- Thank them warmly
- Ask if they have questions
- Max 3 sentences
```

This can be handled by updating the negotiation system prompt when `isDelivery = true`.

---

## 9. Report Generation

### Terminal Table

Use `console.table()` or manual padding — no external library needed.

```
╔═══════════════════════════════════════════════╗
║  FACTORY Status Report                        ║
╠═══════════════════════════════════════════════╣
║                                               ║
║  Templates        All-Time    Today           ║
║  ─────────        ────────    ─────           ║
║  Ideas                  5        1            ║
║  Generating             1        0            ║
║  Published             12        1            ║
║  Failed                 2        0            ║
║                                               ║
║  Outreach         All-Time    Today           ║
║  ────────         ────────    ─────           ║
║  DMs Sent              45        8            ║
║  Replies               12        3            ║
║  Conversions            4        1            ║
║  Rejections             6        2            ║
║                                               ║
║  Last Error: [topic] - [error_log]            ║
╚═══════════════════════════════════════════════╝
```

### Aggregation Queries

**All-time template stats:** Already in `generateOwnerReport()` — extend it.

**Today's template stats:**
```sql
SELECT status, COUNT(*) as count FROM notion_templates
WHERE date(created_at) = date('now')
GROUP BY status
```

**Outreach stats (all-time + today):**
```sql
-- All-time
SELECT dm_status, COUNT(*) as count FROM prospects GROUP BY dm_status;

-- Today
SELECT dm_status, COUNT(*) as count FROM prospects
WHERE date(initial_dm_sent_at) = date('now')
GROUP BY dm_status;
```

---

## 10. Validation Architecture

### Verification Scripts

| Script | What it verifies | Exit code |
|--------|-----------------|-----------|
| `verify-cycle-create.ts` | Dry-run: getRecoveryState() returns null or valid record, researchAndStoreTopic works (or fallback), no publish (mock publisher) | 0 on success |
| `verify-cycle-outreach.ts` | Dry-run: getLatestActiveTemplate() query works, getQueuedProspects() returns, circuit breaker logic, no actual DMs | 0 on success |
| `verify-report.ts` | Report renders without error, queries return valid data | 0 on success |
| `verify-lock.ts` | Lock acquire/release cycle works, stale detection works | 0 on success |

### End-to-End Smoke Test

```bash
npm run verify:cycle-create && npm run verify:cycle-outreach && npm run verify:report && npm run verify:lock
```

### Dimension 8 (Nyquist) Coverage

- Lock file creation and stale detection
- JSONL log append and read back
- Circuit breaker threshold behavior
- Template lifecycle 7-day window query
- DM budget allocation (Reddit 5, Twitter 10)
- Delivery flow decision tree (free vs paid)
- Report aggregation accuracy

---

## 11. Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|------------|
| Lock file not cleaned on crash | Next run skipped until stale timeout | Process signal handlers + stale detection (30 min) |
| Two cron jobs start within same second | Race condition on lock file | Use atomic `fs.writeFile` with `wx` flag (exclusive create) |
| `getRecoveryState()` loops on same failed template | Creates infinite retry cycle | Check if template has been retried more than N times, skip if exceeded |
| JSONL file grows unbounded | Disk space over months | Acceptable for v1 at ~500 bytes/entry × 2/day = ~365 KB/year |
| `discoverProspects()` returns 0 results | Outreach cycle does nothing | Log and exit 0 — not an error, just no prospects found |
| OpenAI rate limit during generation | Creation fails mid-pipeline | One retry then fail (per CONTEXT.md), recovery resumes next run |
| Browser session expires between outreach steps | DM send fails | Circuit breaker catches it; session refresh on next login |

---

## RESEARCH COMPLETE
