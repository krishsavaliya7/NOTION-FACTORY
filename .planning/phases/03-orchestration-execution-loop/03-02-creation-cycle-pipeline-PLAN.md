---
phase: 3
plan: 02
title: "Creation Cycle Pipeline"
wave: 2
depends_on: [01]
requirements: [ORCH-01, ORCH-03]
files_modified:
  - src/scripts/cycle-create.ts
  - package.json
autonomous: true
estimated_tasks: 4
---

# Plan 03-02: Creation Cycle Pipeline

## Objective
Build the `cycle:create` CLI script that runs the full creation pipeline — recovery check, trend research, template generation, Notion publishing — in a single one-shot execution suitable for OS cron scheduling. This implements the "Research -> Create" delegation path of manager orchestration (ORCH-01) and half of the daily execution loop (ORCH-03).

## Context
Per CONTEXT.md: one-shot execution, 1 template/day, exit codes 0/1, resume incomplete work first, one retry on failure. Uses `acquireLock`/`releaseLock` from Plan 01 and `appendLog` from Plan 01. All service functions already exist from Phase 1: `getRecoveryState()`, `researchAndStoreTopic()`, `generateTemplateContent()`. Entry point pattern matches existing `verify-*.ts` scripts with `require.main === module`.

## Tasks

<tasks>
<task id="1" title="Create cycle-create.ts entry point">
Create `src/scripts/cycle-create.ts` following the existing verify-*.ts pattern:

```typescript
async function main(): Promise<void> { /* ... */ }

if (require.main === module) {
  main()
    .then(() => { process.exitCode = 0; })
    .catch((err) => {
      process.stderr.write(`cycle:create failed: ${err.message}\n`);
      process.exitCode = 1;
    });
}
```

The `main()` function implements the full pipeline in this order:
1. Acquire lock (`create.lock`) — if fails, log "Another cycle:create is running" to stderr and exit 0 (not an error).
2. Record start time for duration tracking.
3. Append "started" log entry.
4. Call `initDb()` to ensure DB is ready.
5. Run pipeline (see task 2).
6. Append "completed" log entry with duration and template details.
7. Release lock in a `finally` block.

Register `ensureLockCleanup('create.lock')` immediately after acquiring the lock.
</task>

<task id="2" title="Implement creation pipeline logic">
Inside `main()`, after lock acquisition:

**Recovery check:**
```typescript
const recovery = await getRecoveryState();
```
If `recovery` is not null, the template was left in an incomplete state. Check if it's been retried too many times (parse `error_log` for retry count — if > 2 retries logged, skip this template by logging a warning and proceeding to create a new one).

**If recovery exists and is retryable:**
Call `generateTemplateContent(recovery.topic_id)` to resume from where it left off (the function internally checks `last_successful_step` and resumes).

**If no recovery (normal path):**
1. Call `researchAndStoreTopic('reddit', 'notion template')` — the query can be the default topic or a rotation. For v1, use a static query string.
2. Extract `result.idea.id` from the returned `TrendResearchResult`.
3. Call `generateTemplateContent(result.idea.id)` — this internally plans, generates, publishes, and updates state.

**One retry on failure:**
Wrap the pipeline call in a try/catch. On first failure, log the error and retry once. On second failure, throw to let the outer handler catch and exit with code 1.

Store the resulting template ID and status for the log entry.
</task>

<task id="3" title="Add error context and logging integration">
After pipeline completes (success or failure), build the `CycleLogEntry` details:

```typescript
const logEntry: CycleLogEntry = {
  timestamp: new Date().toISOString(),
  command: 'cycle-create',
  status: success ? 'completed' : 'failed',
  duration_ms: Date.now() - startTime,
  details: {
    template_id: templateId,
    template_topic: topicName,
    template_status: templateStatus,
    error: errorMessage || undefined,
  },
};
await appendLog(logEntry);
```

On the error path, still append a "failed" log entry before re-throwing so the JSONL history captures every run.
</task>

<task id="4" title="Add package.json script entry">
Add to `package.json` scripts:

```json
"cycle:create": "tsx src/scripts/cycle-create.ts"
```

Keep existing scripts intact. This matches the `tsx` runner pattern used by verify-* scripts.
</task>
</tasks>

## Verification
- `npm run cycle:create` runs without errors in a test environment (with valid NOTION_TOKEN and OPENAI_API_KEY or mocked). Exits 0 on success.
- Running `npm run cycle:create` twice simultaneously: second instance detects lock and exits immediately with a message.
- After a successful run, `.data/cycle-log.jsonl` contains a "completed" entry with `template_id` populated.
- Recovery path: manually set a template to `status = 'generating'`, run `cycle:create`, verify it resumes that template instead of creating a new one.
- TypeScript compilation: `npx tsc --noEmit` passes.

## must_haves
- Manager orchestration delegates "Research -> Create" task to existing creation logic (ORCH-01)
- Pipeline runs as a one-shot command suitable for OS cron scheduling
- Recovery state is checked first — incomplete templates are resumed before starting new work
- One retry on failure before exiting with code 1
- Lock file prevents concurrent creation runs
