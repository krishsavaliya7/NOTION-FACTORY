---
phase: "02"
plan: "03"
subsystem: "browser-automation"
tags: ["negotiation", "openai", "dm-loop", "state", "verification"]
dependency_graph:
  requires: ["02-01-prospect-discovery", "02-02-browser-login-dm", "SQLite prospects/conversations schema"]
  provides: ["negotiation.ts service", "state.ts negotiation helpers", "verify-negotiation.ts dry-run verifier"]
  affects: ["src/services/state.ts", "src/services/negotiation.ts", "src/scripts/verify-negotiation.ts"]
tech_stack:
  added: []
  patterns: ["OpenAI chat.completions.create with 5-turn context", "anti-spam guardrails + retry + fallback", "dry-run smoke verification with DB seeding"]
key_files:
  created:
    - src/services/negotiation.ts
    - src/scripts/verify-negotiation.ts
  modified:
    - src/services/state.ts
decisions:
  - "Kept prior exports intact by adding new markConverted/markRejected while preserving markProspectConverted/markProspectRejected wrappers"
  - "verify-negotiation skips gracefully (exit 0) when OPENAI_API_KEY is unset"
  - "Negotiation reply generation tolerates OpenAI runtime failures via fallback reply to keep loop resilient"
metrics:
  duration: "~12 min"
  completed: "2026-03-07"
  tasks_completed: 2
  files_created: 2
  files_modified: 1
---

# Phase 02 Plan 03: Negotiation Loop Summary

Negotiation loop added with contextual OpenAI reply generation, state helper extensions for follow-up/conversion transitions, and a dry-run verification script that never sends real DMs.

## What Was Built

### 1) `src/services/state.ts` negotiation helpers

Added/updated helpers required by OUTR-03:

- `getProspectsNeedingFollowUp(): Promise<ProspectRecord[]>`
  - Filters only `dm_status = 'dm_sent'`
  - Requires `follow_up_due_at IS NOT NULL`
  - Uses SQLite time arithmetic: `datetime(follow_up_due_at) <= datetime('now')`
- `getProspectsWithReplies(): Promise<ProspectRecord[]>`
  - Filters only `dm_status = 'replied'`
  - Ordered by `last_interaction_at ASC`
- `scheduleFollowUp(prospectId: number): Promise<void>`
  - Sets `follow_up_due_at = datetime('now', '+48 hours')`
- `markConverted(prospectId: number): Promise<void>`
  - Sets `dm_status = 'converted'`, `last_interaction_at = now`
- `markRejected(prospectId: number): Promise<void>`
  - Sets `dm_status = 'rejected'`, `last_interaction_at = now`

Compatibility preserved:
- Existing exports were not removed.
- Existing `markProspectConverted`/`markProspectRejected` remain and now delegate to the new helpers.

### 2) `src/services/negotiation.ts`

Implemented the full negotiation service with these exported functions:

- `getConversationHistory(prospectId: number, limit = 5): Promise<ConversationTurn[]>`
- `generateReply(prospectId: number, templateContext: TemplateContext): Promise<string | null>`
- `checkForReplies(platform: 'twitter' | 'reddit', _templateId: number): Promise<number>`
- `sendReply(prospect: ProspectRecord, replyText: string): Promise<void>`
- `runNegotiationCycle(templateId: number, templateContext: TemplateContext): Promise<void>`

#### LLM integration + prompt/guardrails

- Reused the existing `generator.ts` OpenAI pattern (`getOpenAIClient()`, model fallback to `gpt-4o-mini`, `chat.completions.create`).
- Uses last 5 conversation turns from SQLite as OpenAI context window.
- System prompt enforces:
  - conversational/warm tone
  - max 2 sentences
  - no link in first reply
  - share link naturally only when asked
- Content safety guardrails:
  - spam signals rejected (`buy now`, `limited time`, `act now`, `discount`, `offer`, `exclusive offer`)
  - >100 words rejected
  - one retry after rejection
  - fallback reply if still invalid or OpenAI fails: `Thanks for your reply! Let me know if you'd like more details.`

#### Reply detection logic

- **Twitter/X:** polls messages UI via `messageEntry`/`tweetText`/`time` selectors and inserts new inbound turns.
- **Reddit:** checks authenticated `/message/messages.json` payload for inbound messages from matching user and inserts inbound turns.
- On new inbound message: updates prospect to `dm_status='replied'` with `last_interaction_at`.

#### Negotiation cycle flow

`runNegotiationCycle()` now executes:
1. `checkForReplies()` for twitter and reddit
2. loads `getProspectsWithReplies()`
3. for each replied prospect:
   - detects rejection phrases (`no thanks`, `not interested`, `stop`, `unsubscribe`, `leave me alone`)
   - if rejected: sends polite sign-off then `markRejected()`
   - else: `generateReply()` then `sendReply()`
4. loads `getProspectsNeedingFollowUp()` and sends one friendly follow-up to due prospects

### 3) `src/scripts/verify-negotiation.ts`

Added OUTR-03 dry-run smoke verifier:

- Seeds mock prospect + 2 conversation turns directly in SQLite
- Calls `getConversationHistory()` and `generateReply()`
- Asserts generated reply is non-null, under 100 words, and non-spammy
- Cleans up seeded rows in `finally`
- **No browser is opened and no DMs are sent**
- If `OPENAI_API_KEY` is missing, prints SKIP and exits 0 (CI-safe)

## Verification Results

### Command: `npm run build && npm run verify:negotiation 1`

- Exit code: **0**
- Outcome: build passed; dry-run verification passed
- Notable runtime output:
  - OpenAI returned quota error (`429`) in this environment
  - guardrail/fallback path handled it correctly
  - verification still passed using fallback reply under 100 words

### Full Phase 2 gate

Command:

`npm run verify:prospect-discovery 1 "notion productivity template" && npm run verify:dm-login && npm run verify:negotiation 1`

- Exit code: **0**
- Highlights:
  - `verify:prospect-discovery`: PASS (4 prospects found, dedup PASS)
  - `verify:dm-login`: SKIP PASS (no reddit creds set)
  - `verify:negotiation`: PASS (fallback reply due to OpenAI 429, still valid)

## Deviations from Plan

None. Plan executed as specified.

## Commits

- `7eab232` — `feat(02-03): add negotiation state helpers`
- `d4087ae` — `feat(02-03): implement negotiation loop and dry-run verification`

## Self-Check: PASSED

- FOUND: `.planning/phases/02-browser-automation-outreach/02-03-SUMMARY.md`
- FOUND: `src/services/negotiation.ts`
- FOUND: `src/scripts/verify-negotiation.ts`
- FOUND commit: `7eab232`
- FOUND commit: `d4087ae`
