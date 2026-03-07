# Requirements: FACTORY

**Defined:** 2026-03-06
**Core Value:** A fully automated, zero-cost pipeline for researching, creating, and selling Notion templates through autonomous agent orchestration and browser-based social media outreach.

## v1 Requirements

### Orchestration
- [ ] **ORCH-01**: Implement Manager Orchestration that assigns tasks to specialized logic (Researcher, Creator, Marketer) inspired by installed Claude Code skills.
- [x] **ORCH-02**: Track pipeline progress and prospect interactions using local State Management (e.g., SQLite/JSON).
- [ ] **ORCH-03**: Create a Daily Execution Loop that runs the end-to-end pipeline (Research -> Create -> Outreach) autonomously.

### Creation
- [x] **CREA-01**: Implement Trend Research logic to scrape platforms/identify high-value Notion template topics.
- [x] **CREA-02**: Build Template Generation logic that structures Markdown content for the chosen topics.
- [ ] **CREA-03**: Integrate with Notion to automatically publish the generated template (via free APIs or browser automation).

### Outreach
- [ ] **OUTR-01**: Implement Prospect Discovery logic to find users on social media discussing relevant problems.
- [ ] **OUTR-02**: Use Playwright (Browser Automation) to log into user-provided social accounts to send DMs without official APIs.
- [x] **OUTR-03**: Build Contextual Negotiation logic that converses with users dynamically based on their replies to close sales.

## v2 Requirements

### Analytics & Expansion
- **ANLY-01**: Daily analytics digest summarizing views, DMs sent, and estimated conversion rates.
- **EXP-01**: Expand product creation beyond Notion templates (e.g., PDFs, Obsidian vaults).
- **EXP-02**: Multi-platform cross-posting (creating promotional threads/posts, not just DMs).

## Out of Scope

| Feature | Reason |
|---------|--------|
| Paid API Integrations | Must remain 100% free; relies entirely on browser automation for social media access. |
| Complex App Products | V1 is strictly Notion templates to keep generation logic robust and simple. |
| Building Agents from Scratch | We will extract and adapt logic from already installed Claude Code agent skills rather than reinventing the wheel. |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| ORCH-01 | Phase 3 | Pending |
| ORCH-02 | Phase 1 | Complete |
| ORCH-03 | Phase 3 | Pending |
| CREA-01 | Phase 1 | Complete |
| CREA-02 | Phase 1 | Complete |
| CREA-03 | Phase 1 | Pending |
| OUTR-01 | Phase 2 | Pending |
| OUTR-02 | Phase 2 | Pending |
| OUTR-03 | Phase 2 | Complete |

**Coverage:**
- v1 requirements: 9 total
- Mapped to phases: 9
- Unmapped: 0 ✓

---
*Requirements defined: 2026-03-06*
*Last updated: 2026-03-06 after roadmap creation*
