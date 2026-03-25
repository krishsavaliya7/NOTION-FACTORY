# PENDING TASKS — FACTORY cycle gaps

## 1. Inbound DM reply polling (critical — loop is broken without this)

**File:** `src/services/negotiation.ts` (new function) + `src/scripts/cycle-outreach.ts`

The outreach cycle calls `runNegotiationCycle()` but there is no code that reads
incoming DMs from Twitter or Reddit. Nothing sets `dm_status = 'replied'`, so
`getProspectsWithReplies()` always returns an empty array and the negotiation
loop never fires on real conversations.

**What to add:**
- A `pollInboundDMs(platform, page)` Playwright function that navigates to the
  platform inbox, matches messages to known prospects by username, stores new
  turns in the `conversations` table, and flips `dm_status` to `'replied'`.
- Call it inside `cycle-outreach.ts` before `runNegotiationCycle()`.

---

## 2. dm_count never incremented

**File:** `src/services/dm-sender.ts`

After a successful `sendInitialDM()`, `dm_count` stays at 0. The follow-up
scheduling logic depends on knowing how many DMs have been sent per prospect.

**What to add:**
```sql
UPDATE prospects SET dm_count = dm_count + 1 WHERE id = ?
```
Run this inside `dm-sender.ts` immediately after a confirmed send.

---

## 3. No cron setup

**File:** `CRON_SETUP.md` (new file, or append to README)

Phase 3 context says "OS cron handles scheduling" but there are no cron lines,
systemd units, or instructions anywhere. The pipeline will not run autonomously
without this.

**Suggested cron entries:**
```
# Run creation cycle once per day at 06:00
0 6 * * * cd /path/to/factory && npm run cycle:create >> .data/cron.log 2>&1

# Run outreach cycle every 4 hours
0 */4 * * * cd /path/to/factory && npm run cycle:outreach >> .data/cron.log 2>&1
```

---

## 4. .env credentials are all empty

**File:** `.env`

Every key is blank. The test run in cycle-log.jsonl used a verify-script stub
(`generator-verification-*`), not a real OpenAI call. Nothing in the real
pipeline will execute until these are filled in.

**Keys required before first real run:**
- `OPENAI_API_KEY` — template generation + negotiation replies
- `NOTION_API_KEY` + `NOTION_MASTER_TEMPLATE_ID` — publish step
- `TWITTER_USERNAME` + `TWITTER_PASSWORD` — DM sending + auth session
- `REDDIT_USERNAME` + `REDDIT_PASSWORD` — prospect discovery + DM sending
- `GUMROAD_ACCESS_TOKEN` — optional for v1 (manual pricing), required for v2

---

## 5. RawNotionTemplateRow missing price field

**File:** `src/services/state.ts`

The `toRecord()` function casts `(row as any).price ?? 0` because `price` is
not declared on `RawNotionTemplateRow`. The migration `ensurePriceColumn` adds
the column at runtime, but the type is never updated.

**What to fix:**
```ts
// Add to RawNotionTemplateRow:
price: number | null;

// Remove the any cast in toRecord():
price: row.price ?? 0,
```

---

## 6. No --dry-run flag on cycle-outreach

**File:** `src/scripts/cycle-outreach.ts`

There is no safe way to test outreach logic once real credentials are set without
actually sending DMs. A dry-run flag would skip `sendInitialDM()` and log what
would have been sent instead.

**What to add:**
```ts
const DRY_RUN = process.argv.includes('--dry-run');
// then inside the DM loop:
if (DRY_RUN) {
  process.stdout.write(`[dry-run] Would DM @${prospect.username} on ${prospect.platform}\n`);
} else {
  await sendInitialDM(prospect, template.notion_share_link ?? '');
}
```

---

## Priority order

| # | Task | Blocks |
|---|------|--------|
| 1 | Fill `.env` credentials | Everything |
| 2 | Inbound DM polling | Full negotiation loop |
| 3 | Increment `dm_count` | Follow-up scheduling |
| 4 | Add cron setup | Autonomous 24/7 operation |
| 5 | Fix `RawNotionTemplateRow` type | TypeScript correctness |
| 6 | Add `--dry-run` flag | Safe credential testing |
