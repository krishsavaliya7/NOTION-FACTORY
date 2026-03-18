---
phase: 3
plan: 01
title: "Pipeline Infrastructure"
wave: 1
depends_on: []
requirements: [ORCH-01]
files_modified:
  - src/lib/lock.ts
  - src/lib/logger.ts
  - src/lib/db.ts
  - src/types/index.ts
autonomous: true
estimated_tasks: 4
---

# Plan 03-01: Pipeline Infrastructure

## Objective
Create the shared utilities required by both cycle pipelines — PID-based lock files for concurrency safety, JSONL append logging for run history, CycleLogEntry types, and the `price` column migration on `notion_templates`. These are foundational pieces both `cycle:create` and `cycle:outreach` depend on.

## Context
Per CONTEXT.md: per-command lock files (`.data/create.lock`, `.data/outreach.lock`), stale lock detection at 30 min, JSONL log at `.data/cycle-log.jsonl`. DB already has `gumroad_link` — only `price REAL DEFAULT 0` needs adding. Existing patterns: function-per-operation, singleton `getDb()`, `buildErrorLog()` append-style. `.data/` is already in `.gitignore`.

## Tasks

<tasks>
<task id="1" title="Create CycleLogEntry type and extend types">
Add to `src/types/index.ts`:

```typescript
export interface CycleLogEntry {
  timestamp: string;       // ISO 8601
  command: 'cycle-create' | 'cycle-outreach';
  status: 'started' | 'completed' | 'failed';
  duration_ms?: number;
  details?: {
    template_id?: number;
    template_topic?: string;
    template_status?: string;
    dms_sent?: number;
    replies_found?: number;
    conversions?: number;
    circuit_breaker_hit?: boolean;
    error?: string;
  };
}
```

Keep existing types untouched. Append at the end of the file.
</task>

<task id="2" title="Create lock file utility">
Create `src/lib/lock.ts` with:

- `acquireLock(lockName: string): Promise<boolean>` — reads `.data/{lockName}`, checks if PID is alive via `process.kill(pid, 0)`, checks stale threshold (30 minutes). If stale or dead process, unlinks and creates new lock. Returns `false` if lock held by active process.
- `releaseLock(lockName: string): Promise<void>` — unlinks lock file, swallows ENOENT.
- Lock file content: `{ pid: number, timestamp: number }` as JSON.
- `ensureLockCleanup(lockName: string): void` — registers `process.on('exit')`, `SIGINT`, `SIGTERM` handlers to release lock on unexpected exit. Use a Set to track registered lock names and avoid duplicate handlers.
- Create `.data/` directory with `recursive: true` if it doesn't exist.
- Use `fs.writeFile` with `{ flag: 'wx' }` for atomic creation when no existing lock.
</task>

<task id="3" title="Create JSONL logger">
Create `src/lib/logger.ts` with:

- `appendLog(entry: CycleLogEntry): Promise<void>` — JSON.stringify + newline, `fs.appendFile` to `.data/cycle-log.jsonl`. Ensure `.data/` directory exists with `mkdir recursive`.
- `readLog(): Promise<CycleLogEntry[]>` — reads file, splits by newline, filters empty, parses JSON. Returns `[]` on ENOENT.
- Import `CycleLogEntry` from `../types/index`.
- Log path: `path.resolve(process.cwd(), '.data/cycle-log.jsonl')`.
</task>

<task id="4" title="Add price column migration to db.ts">
In `src/lib/db.ts`, add `ensurePriceColumn()` helper using the existing PRAGMA table_info pattern:

```typescript
async function ensurePriceColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all("PRAGMA table_info(notion_templates)");
  if (!columns.some((c: any) => c.name === "price")) {
    await db.exec("ALTER TABLE notion_templates ADD COLUMN price REAL DEFAULT 0;");
  }
}
```

Call `ensurePriceColumn(db)` inside the existing `initDb()` function after other migrations. Also add `price` and `gumroad_link` to the `NotionTemplateRecord` type if not already present (check `RawNotionTemplateRow`).
</task>
</tasks>

## Verification
- `npx tsx -e "import { acquireLock, releaseLock } from './src/lib/lock'; (async () => { const got = await acquireLock('test.lock'); console.log('acquired:', got); await releaseLock('test.lock'); console.log('released'); })()"` exits 0 with `acquired: true`.
- `npx tsx -e "import { appendLog, readLog } from './src/lib/logger'; (async () => { await appendLog({ timestamp: new Date().toISOString(), command: 'cycle-create', status: 'started' }); const entries = await readLog(); console.log('entries:', entries.length); })()"` exits 0 with `entries: 1`.
- `npx tsx -e "import { initDb } from './src/lib/db'; (async () => { const db = await initDb(); const cols = await db.all('PRAGMA table_info(notion_templates)'); console.log('has price:', cols.some((c: any) => c.name === 'price')); })()"` exits 0 with `has price: true`.
- TypeScript compilation: `npx tsc --noEmit` passes.

## must_haves
- Lock file utility prevents concurrent execution of the same pipeline command
- Stale lock detection at 30 minutes prevents permanent deadlock after crashes
- JSONL logger appends structured run history for reporting and debugging
- DB price column exists so delivery flow can distinguish free vs paid templates
- All utilities follow existing function-per-operation pattern with no class wrappers
