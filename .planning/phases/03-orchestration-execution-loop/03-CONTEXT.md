# Phase 3: Orchestration & Execution Loop - Context

**Gathered:** 2026-03-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Wire all existing services (scraper, generator, Notion publisher, prospect discovery, DM sender, negotiation) into a manager layer with two CLI sub-commands that run the end-to-end pipeline autonomously when scheduled via OS cron. Includes owner reporting, post-conversion delivery, and lifecycle management. No new capabilities — only orchestration of what Phase 1 and Phase 2 already built.

</domain>

<decisions>
## Implementation Decisions

### Execution Model
- Two separate CLI sub-commands: `cycle:create` (research + generate + publish) and `cycle:outreach` (discover prospects + send DMs + check replies + negotiate)
- One-shot execution — each command runs once and exits. OS cron handles scheduling.
- 1 template per day for creation sub-command.
- Exit codes: 0 on success, 1 on failure. Logs go to stdout/stderr.
- Append run results to a local JSONL log file (`.data/cycle-log.jsonl`) for history.

### Failure & Recovery
- Creation pipeline: one retry on failure, then exit with code 1. Next cron run resumes.
- `cycle:create` checks `getRecoveryState()` first — resume incomplete work from a previous failed run before starting a new template.
- Outreach pipeline: skip failing prospect and continue. Circuit breaker at 3 consecutive DM failures halts outreach for that run.
- All errors logged to JSONL log file with timestamps and step context.

### Owner Reporting
- Auto-log: each sub-command appends a summary entry to `.data/cycle-log.jsonl` after every run.
- On-demand: `npm run report` CLI command queries the DB and prints a formatted terminal table.
- Report content: full pipeline stats — templates created, DMs sent, replies received, conversions, errors.
- Report scope: all-time totals with today's numbers highlighted.
- Terminal table format (no JSON flag needed for v1).

### Post-Conversion Delivery
- Free templates: send Notion share link directly in the DM conversation.
- Paid templates: send Gumroad link (manually created by owner, stored in DB).
- Default free — opt-in pricing via a `price` column in the DB. If price > 0 and `gumroad_link` is set, send Gumroad link instead of share link.
- Delivery message composed by LLM to match conversation tone (not a fixed template).
- Gumroad product pages created manually by the owner — no API automation for v1.

### DM Budget Allocation
- 15 DMs/day total cap (already enforced in DB).
- Dynamic allocation by queue size — platform with more queued prospects gets more budget.
- Reddit hard cap: max 5 DMs/day (stricter spam detection). Twitter gets up to 10.

### Template Lifecycle
- 7-day active window for outreach after a template is published.
- Only discover new prospects for the most recently published template (not all active ones).
- Existing conversations (replies/negotiations) continue past the 7-day window — don't abandon active negotiations.
- After 7 days with no active conversations, template is effectively retired from the pipeline.

### Concurrency Safety
- Per-command lock files (e.g., `.data/create.lock`, `.data/outreach.lock`).
- `cycle:create` and `cycle:outreach` CAN run simultaneously (different locks).
- Two instances of the SAME sub-command cannot overlap — second instance exits immediately with a log message.
- SQLite WAL mode provides additional safety for concurrent DB access.

### Claude's Discretion
- Lock file implementation details (PID-based, stale lock detection timeout).
- JSONL log entry schema and field names.
- Terminal table formatting library choice (or plain console output).
- Exact circuit breaker reset logic between runs.
- How `npm run report` aggregates "today" vs "all-time" stats.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/services/state.ts`: `getRecoveryState()` — resume incomplete creation work. `generateOwnerReport()` — existing report logic to extend. `getQueuedProspects()`, `updateProspectDmStatus()`, `markConverted()` — outreach state management. `getDmCountToday()` in dm-sender.ts — DM budget tracking.
- `src/services/scraper.ts`: `researchAndStoreTopic()` — full research-to-DB pipeline in one call.
- `src/services/generator.ts`: `generateTemplateContent()` — full generation pipeline.
- `src/services/notion.ts`: `publishGeneratedTemplate()` — publish + get share link.
- `src/services/prospect-discovery.ts`: `discoverProspects()` — multi-platform discovery.
- `src/services/dm-sender.ts`: `sendInitialDM()` — DM sending with rate limiting.
- `src/services/negotiation.ts`: `runNegotiationCycle()` — full reply check + negotiate loop.

### Established Patterns
- Function-per-operation (no class-based services) — maintain this in orchestrator.
- Singleton DB via `getDb()` / `initDb()` — reuse, don't create new connections.
- `buildErrorLog(existing, message)` — append-style error logging pattern.
- Exit-code-based verification scripts in `src/scripts/verify-*.ts` — replicate for orchestrator smoke tests.

### Integration Points
- `package.json` scripts — add `cycle:create`, `cycle:outreach`, `report` commands.
- `src/lib/db.ts` — may need `price` and `gumroad_link` columns on `notion_templates` table.
- `.data/` directory — already in `.gitignore`, use for lock files and JSONL logs.
- Environment variables: no new ones needed (all credentials already configured from Phase 1 + 2).

</code_context>

<specifics>
## Specific Ideas

- Per-command lock files, not a global lock — creation and outreach are independent workflows that should be safe to overlap.
- Reddit max 5 DMs/day is a hard constraint — Reddit is stricter about DM spam than Twitter.
- LLM-composed delivery message should match the conversation tone, not feel like a bot switching to "sales mode".
- Resume incomplete work FIRST before starting new creation cycles — don't orphan half-generated templates.

</specifics>

<deferred>
## Deferred Ideas

- Multi-account rotation (mentioned in Phase 2 deferred) — not in v1 scope.
- Automated Gumroad product page creation via API — v2 feature, manual setup for now.
- Analytics/reporting dashboards (ANLY-01) — v2 feature, CLI report covers v1 needs.
- Multi-platform cross-posting (EXP-02) — v2 scope.

</deferred>

---

*Phase: 03-orchestration-execution-loop*
*Context gathered: 2026-03-17*
