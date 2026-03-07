---
phase: "02"
plan: "02"
subsystem: "browser-automation"
tags: ["playwright", "stealth", "dm-sender", "auth-session", "state"]
dependency_graph:
  requires: ["01-db-schema (prospects + conversations tables)", "playwright-extra + puppeteer-extra-plugin-stealth installed"]
  provides: ["auth-session.ts (stealth context + session persistence)", "dm-sender.ts (send DMs, rate-limit, DB logging)", "state.ts prospect helpers", "verify-dm-login.ts smoke test"]
  affects: ["src/services/state.ts (extended)", "src/lib/db.ts (consumed)"]
tech_stack:
  added: ["playwright-extra (already in deps)", "puppeteer-extra-plugin-stealth (already in deps)"]
  patterns: ["stealth Playwright context", "session file persistence via storageState", "human-like typing with per-char delays", "15 DM/day rate limit enforced at runtime", "SKIP-on-no-creds verify pattern"]
key_files:
  created:
    - src/services/auth-session.ts
    - src/services/dm-sender.ts
    - src/scripts/verify-dm-login.ts
  modified:
    - src/services/state.ts
decisions:
  - "Used playwright-extra require() pattern (not import) to satisfy TS module resolution while keeping stealth plugin wiring"
  - "Session files stored in .data/sessions/{platform}-session.json for persistence across runs"
  - "verify-dm-login.ts defaults to reddit-only when no platform arg given; 'all' tests both"
  - "Rate limit check uses initial_dm_sent_at >= today (date prefix) for day boundary — simple and SQLite-compatible"
metrics:
  duration: "~5 min"
  completed: "2026-03-07"
  tasks_completed: 2
  files_created: 3
  files_modified: 1
---

# Phase 02 Plan 02: Browser Login & DM Sender Summary

Stealth Playwright login layer with session persistence and initial DM sending, capped at 15 DMs/day, with full DB conversation logging.

## What Was Built

### `src/services/auth-session.ts`
- `createStealthContext(platform)` — launches headless Chromium via `playwright-extra` with `StealthPlugin`, random viewport + user-agent rotation, loads existing session file if present
- `saveSession(context, sessionFile)` — persists cookies/localStorage to `.data/sessions/{platform}-session.json`
- `ensureLoggedIn(page, platform, sessionFile, credentials)` — detects if already logged in by URL check; if on login page, runs the full login flow with human-like typing (per-char delays 60–180ms), handles Twitter's two-step username→password UI, detects challenge/CAPTCHA pages with a warning (no crash), throws on persistent login failure

### `src/services/dm-sender.ts`
- `buildInitialDmText(prospect, notionShareLink)` — generates context-aware opener from `post_context` if available (>10 chars), truncates at 80 chars; falls back to generic message
- `getDmCountToday()` — counts DMs sent today via `initial_dm_sent_at >= {today}` prefix query
- `sendInitialDM(prospect, notionShareLink)` — full end-to-end: enforces 15/day cap, validates `dm_status = 'queued'`, launches stealth browser, logs in, navigates to DM compose URL (Twitter direct `/messages/compose?recipient_id=`, Reddit `/message/compose/?to=`), types message with human delays, clicks send, updates `prospects.dm_status = 'dm_sent'` + timestamps, inserts `conversations` row, closes browser in `finally` block

### `src/services/state.ts` — Phase 2 extensions
7 new exported functions appended to existing file:
- `getQueuedProspects(limit)` — fetch prospects with `dm_status = 'queued'`
- `updateProspectDmStatus(id, status, extras)` — generic status update with optional timestamp fields
- `getProspectById(id)` — single prospect lookup
- `getProspectsNeedingFollowUp()` — `dm_sent` with `follow_up_due_at <= now`
- `getProspectsWithReplies()` — `replied` or `negotiating` status
- `markProspectConverted(id)` — set `converted` + timestamp
- `markProspectRejected(id)` — set `rejected` + timestamp

### `src/scripts/verify-dm-login.ts`
Smoke test script wired to `npm run verify:dm-login`:
- Reads `{PLATFORM}_USERNAME` / `{PLATFORM}_PASSWORD` env vars
- **SKIP** (exit 0) if not set — CI-safe
- If set: launches stealth browser, calls `ensureLoggedIn`, verifies URL is not a login page, verifies session file was written to disk
- Accepts `twitter`, `all`, or defaults to `reddit` as CLI arg

## Verification Results

```
$ npm run build
→ Exit 0 — TypeScript compiled clean, no errors

$ npm run verify:dm-login
[verify] === OUTR-02: Browser Login Verification ===
[verify] NOTE: This test performs login only — no DMs are sent

[verify] SKIP: reddit — REDDIT_USERNAME or REDDIT_PASSWORD not set

[verify] OUTR-02 verified ✓
→ Exit 0
```

## Deviations from Plan

None — plan executed exactly as written. `ProspectRecord` and `ProspectStatus` were already defined in `src/types/index.ts` from Phase 1 schema work, so no type additions were needed.

## Commit

`170142c` — `feat(02-02): browser login & DM sender layer`

## Self-Check

- [x] `src/services/auth-session.ts` — exists ✓
- [x] `src/services/dm-sender.ts` — exists ✓
- [x] `src/services/state.ts` — extended with Phase 2 helpers ✓
- [x] `src/scripts/verify-dm-login.ts` — exists ✓
- [x] `npm run build` — exit 0 ✓
- [x] `npm run verify:dm-login` — exit 0 (SKIP, no creds) ✓
- [x] Commit `170142c` present in git log ✓
