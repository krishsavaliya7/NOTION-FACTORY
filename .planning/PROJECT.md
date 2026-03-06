# FACTORY: Autonomous Agent Company

## What This Is

An autonomous hierarchical agent system ("FACTORY") that acts like a company to build and sell Notion templates 24/7. It uses a manager agent to delegate tasks to specialized agents (researchers, creators, marketers) who use 100% free browser automation on provided social media handles to find trending ideas, create templates, identify target customers, and negotiate/close deals via DMs (direct messages).

## Core Value

A fully automated, zero-cost pipeline for researching, creating, and selling digital products (Notion templates) through autonomous agent orchestration and browser-based social media outreach.

## Requirements

### Validated

<!-- Shipped and confirmed valuable. -->

(None yet — ship to validate)

### Active

<!-- Current scope. Building toward these. -->

- [ ] Manager Agent: Orchestrates the workflow and delegates tasks.
- [ ] Researcher Agent: Identifies trending, high-value Notion template ideas.
- [ ] Creator Agent: Generates the content/structure for the Notion templates.
- [ ] Marketer/Sales Agent: Identifies the target audience and target customers.
- [ ] Social Media Automation: Uses Playwright (browser automation) on user-provided handles to DM prospects, negotiate, and share Gumroad/free fulfillment links with zero API costs.
- [ ] Reporting: Daily system status and business progress reports.

### Out of Scope

<!-- Explicit boundaries. Includes reasoning to prevent re-adding. -->

- Paid API Integrations (e.g., official Twitter/Reddit APIs) — Must be 100% free; relies on browser automation to avoid API costs and limits.
- Complex Product Types — V1 focuses exclusively on Notion templates to keep the creation pipeline reliable.
- Paid Advertising — Must use free organic outreach and direct DMs.

## Context

- **Environment:** Node.js, Playwright (for browser automation), AI Agent frameworks.
- **Constraints:** Must operate at zero cost (excluding basic hosting/LLM API costs if any, though the goal is zero platform costs). Social media platforms often actively block bots, so the browser automation must be robust and human-like to avoid account bans on the provided handles.
- **Fulfillment:** Gumroad or similar free platforms for the actual transaction/download.

## Constraints

- **Cost:** Zero platform costs — No paid APIs for social media or trend research.
- **Automation:** Browser-based — Must rely on tools like Playwright to log in and interact with social media (Twitter, Reddit, etc.) acting as a human.
- **Resilience:** Anti-bot measures — Agents must handle captchas or rate limits gracefully when DMing.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Hierarchical Orchestration | A central manager simplifies the control loop and task assignment compared to chaotic peer-to-peer. | — Pending |
| Browser Automation for Socials | 100% free requirement means bypassing official APIs (which are expensive and restrictive). | — Pending |
| Notion Templates | Easy to generate programmatically and sell via links (Gumroad) compared to SaaS or physical goods. | — Pending |

---
*Last updated: 2026-03-06 after initialization*
