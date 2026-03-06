# Stack Research: Autonomous Agent Company

## Recommended Stack

### Orchestration & LLM Framework
- **LangGraph** or **CrewAI** (Python) / **AI SDK** (TypeScript)
  - *Rationale*: LangGraph provides excellent state management and cyclic execution essential for hierarchical managers and sub-agents. CrewAI is heavily optimized for role-based autonomous workers.
  - *Confidence*: High.
- **Model**: Anthropic Claude 3.5 Sonnet / OpenAI GPT-4o
  - *Rationale*: High reasoning capability needed for negotiation and trend analysis.

### Browser Automation (Zero-cost requirement)
- **Playwright** (Node.js/Python)
  - *Rationale*: Best-in-class browser automation. Essential since APIs are strictly excluded for cost reasons. Handles headless modes and complex interaction.
  - *Confidence*: Very High.
- **playwright-stealth** / **undetected-chromedriver**
  - *Rationale*: Necessary to bypass basic anti-bot detection on social media platforms like Reddit/X.
  - *Confidence*: High.

### Data Storage & Memory
- **SQLite / Postgres (local or free tier like Supabase)**
  - *Rationale*: Simple state tracking for generated templates, prospects DM'd, and conversation history.
  - *Confidence*: High.
- **ChromaDB / Pinecone (Free tier)**
  - *Rationale*: Vector DB for semantic matching (matching prospect queries to templates).

### Content Generation
- **Notion SDK / Markdown to PDF**
  - *Rationale*: Templates need to be generated programmatically. Creating Markdown and syncing to a master Notion template using the Notion API (free integration) is the easiest path.
  - *Confidence*: High.

## What NOT to use
- **Official Twitter/X API & Reddit API**: Expensive and strictly excluded by project constraints.
- **Heavy web frameworks (React/Next.js)**: Not needed for a backend-only agent CLI/daemon.
