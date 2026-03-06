# Features Research: Autonomous Agent Company

## Table Stakes (Must Have)
- **Agent Orchestration**: A central manager that spins up/directs specialized agents.
- **Trend Scraping**: Automated browsing of platforms (ProductHunt, Gumroad, Reddit, X) to identify hot topics.
- **Template Generation**: Automated creation of Notion templates (structured Markdown/JSON pushed to Notion).
- **Prospect Discovery**: Finding users on social media asking for help related to the template topics.
- **Automated Outreach**: Sending direct messages (DMs) using Playwright.
- **State Management**: Remembering who was contacted to avoid spamming the same user twice.

## Differentiators (Competitive Advantage)
- **Contextual Negotiation**: An agent capable of having a back-and-forth conversation in DMs to close a deal rather than just dropping a link.
- **Evasion Tactics**: Advanced browser stealth profiles, rotating IPs, and human-like delays to prevent account bans.
- **Dynamic Pricing**: Adjusting Gumroad offers based on the negotiation context.
- **Daily Analytics Digest**: Aggregated reports of templates created, messages sent, and estimated conversions.

## Anti-features (Do NOT Build)
- **Official API Syncing**: No paid APIs.
- **Complex UI/Dashboard**: Stick to CLI/Logs or simple Markdown reports for the owner.
- **Multi-product fulfillment**: Stick to Notion templates initially to avoid complex delivery logic.
