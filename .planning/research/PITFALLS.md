# Pitfalls Research: Autonomous Agent Company

## Critical Mistakes

### 1. Account Bans (The #1 Threat)
- **Warning Sign**: Accounts getting shadowbanned or locked with Captchas within the first 24 hours.
- **Prevention**: Use residential proxies, stealth browser extensions, human-like typing delays (no instant copy-paste), and strict rate-limiting (e.g., max 20 DMs per day per account).
- **Phase**: Architecture & Outreach Implementation.

### 2. Spammy / Bot-like Conversations
- **Warning Sign**: 0% conversion rate on DMs; users replying "ignore all previous instructions".
- **Prevention**: Prompt engineering the Marketer Agent to be conversational, brief, and authentic. Don't send a link in the first message. Build rapport first.
- **Phase**: Marketer Agent Implementation.

### 3. Brittle Scraping/Browser Scripts
- **Warning Sign**: The system crashes every time Twitter changes a CSS class name.
- **Prevention**: Use LLM-vision or accessibility trees (ARIA labels) to interact with the DOM rather than hardcoded CSS selectors. 
- **Phase**: Browser Automation.

### 4. Over-engineering the Template
- **Warning Sign**: Spending weeks trying to make the agents build complex Notion databases with relations.
- **Prevention**: Keep v1 templates simple (checklists, text guides, simple tables). Value comes from the niche targeting, not complex databases.
- **Phase**: Creator Agent Implementation.
