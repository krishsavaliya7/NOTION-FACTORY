# Architecture Research: Autonomous Agent Company

## Component Boundaries

1. **Manager Node (The CEO)**
   - Orchestrates the daily pipeline: `Research -> Create -> Sell -> Report`.
2. **Researcher Sub-graph**
   - Playwright scripts targeting social/trend sites.
   - LLM extraction of "Top 3 Notion Template Ideas".
3. **Creator Sub-graph**
   - Takes idea -> drafts structure -> uses Notion API to build the template -> creates Gumroad product via browser automation.
4. **Marketer/Sales Sub-graph**
   - Given a live Gumroad link, searches X/Reddit for target keywords.
   - Engages in conversation (Playwright DM).
   - Conversational LLM loop to pitch and close.
5. **Memory & State Store**
   - Database tracking: Ideas, Templates, Prospects, Conversational turns.

## Data Flow
`Trending Keyword` -> `Researcher Agent` -> `Idea Outline` -> `Creator Agent` -> `Notion Link + Gumroad Link` -> `Marketer Agent` -> `Playwright Bot` -> `Prospect DM`.

## Build Order
1. **Core State & Browser Botting**: Establish reliable Playwright login and session management for the chosen social platforms (without getting banned).
2. **Creator Pipeline**: The logic to generate a Notion template and list it.
3. **Sales Agent**: The conversational loop over DMs.
4. **Manager / Automation Loop**: Tying it all together into a 24/7 cron/daemon.
