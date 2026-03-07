---
phase: 02-browser-automation-outreach
plan: "01"
subsystem: prospect-discovery
tags: [sqlite, playwright-extra, reddit, scraping, deduplication]
dependency_graph:
  requires: [src/lib/db.ts, src/types/index.ts]
  provides: [discoverProspects, scrapeRedditProspects, scrapeTwitterSearch, prospects table, conversations table]
  affects: [02-02-dm-login, 02-03-negotiation]
tech_stack:
  added: [playwright-extra@4.3.6, puppeteer-extra-plugin-stealth@2.11.2]
  patterns: [reddit-json-api-fallback, browser-launch-guard, sqlite-dedup-by-pk]
key_files:
  created:
    - src/services/prospect-discovery.ts
    - src/scripts/verify-prospect-discovery.ts
    - .gitignore
  modified:
    - src/lib/db.ts
    - src/types/index.ts
    - package.json
decisions:
  - "Browser launch wrapped in try/catch with JSON API fallback to match scraper.ts pattern (chrome-headless-shell ICU fd error on Windows)"
  - "playwright-extra loaded via require() cast for TypeScript strict+CJS compatibility"
  - "Deduplication by template_id+platform+username prevents duplicate prospects across runs"
metrics:
  duration: "~12 minutes"
  completed: "2026-03-07"
  tasks: 2
  files: 6
---

# Phase 02 Plan 01: Prospect Discovery Summary

**One-liner:** Reddit prospect discovery using playwright-extra StealthPlugin with JSON API fallback, persisting deduplicated prospects to SQLite with dedup by template_id+platform+username.

## What Was Built

### New Files

**`src/services/prospect-discovery.ts`** — The prospect discovery service:
- `scrapeRedditProspects(query)` — browser scrape with JSON API fallback when Chrome ICU error occurs
- `scrapeTwitterSearch(query)` — stealth browser search for Twitter/X (browser-only, no fallback)
- `discoverProspects(templateId, query, platforms)` — orchestrates scraping + deduplication + SQLite insert

**`src/scripts/verify-prospect-discovery.ts`** — OUTR-01 smoke test:
- Accepts `templateId` and `query` from CLI args
- Runs `discoverProspects()` once, verifies ≥1 prospect
- Runs it again, verifies 0 duplicates inserted
- Exits 0 on pass, exitCode=1 on fail

**`.gitignore`** — Created with `node_modules/`, `dist/`, `.env`, `.data/sessions/`

### Modified Files

**`src/lib/db.ts`**:
- Added `CREATE_PROSPECTS_TABLE_SQL` constant
- Added `CREATE_CONVERSATIONS_TABLE_SQL` constant
- Added `ensureProspectsTable(db)` migration helper
- Added `ensureConversationsTable(db)` migration helper
- `initDb()` now calls both after `ensureNextRetryAtColumn()`

**`src/types/index.ts`** (appended, no existing exports changed):
- `PROSPECT_STATUSES` — readonly tuple of 7 statuses
- `ProspectStatus` — union type derived from tuple
- `ProspectRecord` — 11-field interface for DB row
- `ConversationTurn` — 5-field interface for DM history

**`package.json`**:
- Added `playwright-extra@4.3.6` to dependencies
- Added `puppeteer-extra-plugin-stealth@2.11.2` to dependencies
- Added scripts: `verify:prospect-discovery`, `verify:dm-login`, `verify:negotiation`

## Exported Functions and Signatures

```typescript
// src/services/prospect-discovery.ts
export interface ProspectCandidate {
  platform: 'twitter' | 'reddit';
  username: string;
  post_url: string | null;
  post_context: string | null;
}

export async function scrapeRedditProspects(query: string): Promise<ProspectCandidate[]>
export async function scrapeTwitterSearch(query: string): Promise<ProspectCandidate[]>
export async function discoverProspects(
  templateId: number,
  query: string,
  platforms?: Array<'twitter' | 'reddit'>  // default: ['reddit']
): Promise<ProspectRecord[]>

// src/types/index.ts (new exports)
export const PROSPECT_STATUSES: readonly ['queued', 'dm_sent', 'replied', 'negotiating', 'converted', 'rejected', 'skipped']
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number]
export interface ProspectRecord { id, template_id, platform, username, post_url, post_context, dm_status, initial_dm_sent_at, last_interaction_at, follow_up_due_at, dm_count, created_at }
export interface ConversationTurn { id, prospect_id, direction, message_body, sent_at }
```

## SQL Tables Created

```sql
CREATE TABLE IF NOT EXISTS prospects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES notion_templates(id),
  platform TEXT NOT NULL CHECK (platform IN ('twitter', 'reddit')),
  username TEXT NOT NULL,
  post_url TEXT,
  post_context TEXT,
  dm_status TEXT NOT NULL DEFAULT 'queued'
    CHECK (dm_status IN ('queued', 'dm_sent', 'replied', 'negotiating', 'converted', 'rejected', 'skipped')),
  initial_dm_sent_at TEXT,
  last_interaction_at TEXT,
  follow_up_due_at TEXT,
  dm_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id),
  direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  message_body TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Browser launch crashes with ICU fd error on Windows**
- **Found during:** Task 2, first verify run
- **Issue:** `chrome-headless-shell.exe` crashes immediately with `[ERROR:base\i18n\icu_util.cc:232] Invalid file descriptor to ICU data received` — even with plain `playwright`, not just `playwright-extra`. This affects ALL browser launches on this Windows system.
- **Fix:** Wrapped `chromium.launch()` in a try/catch. When browser launch fails, `scrapeRedditProspects()` falls back directly to the Reddit JSON API (same pattern as `scraper.ts`'s `scrapeRedditViaJson()`). `scrapeTwitterSearch()` returns `[]` since there's no unauthenticated JSON API for Twitter.
- **Files modified:** `src/services/prospect-discovery.ts`
- **Commit:** `0acd532`

## Verification Result

**`npm run build`** — EXIT 0 ✓ (0 TypeScript errors)

**`npm run verify:prospect-discovery 1 "notion productivity template"`** — EXIT 0 ✓

```
[verify] Running prospect discovery for templateId=1, query="notion productivity template"
[verify] Platform: reddit only (safe, no auth required)
[prospect-discovery] browser launch failed, falling back to Reddit JSON API
[verify] PASS: Discovered 20 prospect(s):
  - reddit:va-connect (...) [queued]
  - reddit:jesuislekun (...) [queued]
  - reddit:ok-commercial-4472 (...) [queued]
  ... (17 more)
[prospect-discovery] browser launch failed, falling back to Reddit JSON API
[verify] PASS: Deduplication working — second run inserted 0 duplicates
[verify] OUTR-01 verified ✓
```

## Self-Check

### Files exist:
- ✓ `src/services/prospect-discovery.ts`
- ✓ `src/scripts/verify-prospect-discovery.ts`
- ✓ `.gitignore`

### Commits exist:
- ✓ `7a6aeb3` — Task 1 (DB schema + types)
- ✓ `0acd532` — Task 2 (service + verify script)
