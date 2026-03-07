# Roadmap: FACTORY

## Proposed Roadmap

**3 phases** | **9 requirements mapped** | All v1 requirements covered ✓

| # | Phase | Goal | Requirements | Success Criteria |
|---|-------|------|--------------|------------------|
| 1 | Core Foundation & Creation Logic | Build the state tracking, trend research, and programmatic Notion template generation capabilities. | ORCH-02, CREA-01, CREA-02, CREA-03 | 3 |
| 2 | Browser Automation & Outreach | Implement the Playwright-based system for social account login, prospect discovery, and conversational DMs. | OUTR-01, OUTR-02, OUTR-03 | 3 |
| 3 | Orchestration & Execution Loop | Tie the pipeline together with a manager layer that runs the end-to-end loop autonomously 24/7. | ORCH-01, ORCH-03 | 2 |

### Phase Details

### Phase 1: Core Foundation & Creation Logic
Goal: Build the state tracking, trend research, and programmatic Notion template generation capabilities using existing agent skills logic.
Requirements: ORCH-02, CREA-01, CREA-02, CREA-03
Success criteria:
1. System can scrape trend data and output a structured Notion template topic idea.
2. Template content is generated via LLM and successfully published/integrated into Notion.
3. System state (e.g. SQLite database) records the newly created template.

### Phase 2: Browser Automation & Outreach
Goal: Implement the Playwright-based system for social account login, prospect discovery, and conversational DMs without hitting paid APIs.
Requirements: OUTR-01, OUTR-02, OUTR-03
Success criteria:
1. Playwright successfully logs into a provided social media account without immediate bans.
2. System identifies at least one target prospect based on a keyword search.
3. Conversational negotiation logic sends an initial DM and processes a simulated reply appropriately.

### Phase 3: Orchestration & Execution Loop
Goal: Tie the pipeline together with a manager layer that runs the end-to-end loop autonomously 24/7.
Requirements: ORCH-01, ORCH-03
Success criteria:
1. Manager agent successfully delegates the "Research -> Create" task to the creation logic.
2. Manager seamlessly triggers the "Outreach" logic after a template is published, completing a full autonomous loop cycle.

### Phase 2 Plans

**Plans:** 3 plans (3 sequential waves)

Plans:
- [x] 02-01-prospect-discovery-PLAN.md — Extend DB schema, add ProspectRecord types, build prospect discovery service (Reddit + Twitter/X stealth search)
- [x] 02-02-browser-login-dm-PLAN.md — Stealth Playwright login/session management, initial DM sending with rate limiting
- [x] 02-03-negotiation-loop-PLAN.md — OpenAI-driven conversation loop, reply polling, follow-up scheduling, converted/rejected tracking

## Plan Progress

| Phase | Plans Complete | Total Plans | Status | Last Update |
|-------|----------------|-------------|--------|-------------|
| 01-core-foundation-creation-logic | 4 | 4 | Complete | 2026-03-06 |
| 02-browser-automation-outreach | 3 | 3 | Complete | 2026-03-07 |
