import { getDb } from "../lib/db";
import type {
  NotionTemplateRecord,
  NotionTemplateStatus,
  OwnerReport
} from "../types";

type RawNotionTemplateRow = {
  id: number;
  topic: string;
  status: NotionTemplateStatus;
  gumroad_link: string | null;
  notion_share_link: string | null;
  created_at: string;
  prospects: string;
  generated_content: string | null;
  last_successful_step: string | null;
  error_log: string | null;
};

function parseProspects(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseGeneratedContent(raw: string | null): unknown | null {
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function toRecord(row: RawNotionTemplateRow): NotionTemplateRecord {
  return {
    id: row.id,
    topic: row.topic,
    status: row.status,
    gumroad_link: row.gumroad_link,
    notion_share_link: row.notion_share_link,
    created_at: row.created_at,
    prospects: parseProspects(row.prospects),
    generated_content: parseGeneratedContent(row.generated_content),
    last_successful_step: row.last_successful_step,
    error_log: row.error_log
  };
}

export async function getTemplateById(id: number): Promise<NotionTemplateRecord | null> {
  const db = await getDb();
  const row = await db.get<RawNotionTemplateRow>(
    "SELECT * FROM notion_templates WHERE id = ?",
    id
  );

  return row ? toRecord(row) : null;
}

export async function createIdea(topic: string): Promise<NotionTemplateRecord> {
  const db = await getDb();
  const trimmedTopic = topic.trim();

  if (!trimmedTopic) {
    throw new Error("Topic must not be empty");
  }

  const insert = await db.run(
    `
      INSERT INTO notion_templates (topic, status, prospects)
      VALUES (?, 'idea', '[]')
    `,
    trimmedTopic
  );

  const row = await db.get<RawNotionTemplateRow>(
    "SELECT * FROM notion_templates WHERE id = ?",
    insert.lastID
  );

  if (!row) {
    throw new Error("Failed to read inserted idea");
  }

  return toRecord(row);
}

export async function updateStatus(id: number, status: NotionTemplateStatus): Promise<void> {
  const db = await getDb();
  await db.run(
    `
      UPDATE notion_templates
      SET status = ?
      WHERE id = ?
    `,
    status,
    id
  );
}

export async function recordSuccess(id: number, step: string): Promise<void> {
  const db = await getDb();
  const normalizedStep = step.trim();

  if (!normalizedStep) {
    throw new Error("Step must not be empty");
  }

  await db.run(
    `
      UPDATE notion_templates
      SET last_successful_step = ?, error_log = NULL
      WHERE id = ?
    `,
    normalizedStep,
    id
  );
}

export async function storeGeneratedContent(id: number, payload: unknown): Promise<void> {
  const db = await getDb();
  const serialized = JSON.stringify(payload);

  await db.run(
    `
      UPDATE notion_templates
      SET generated_content = ?, last_successful_step = ?, error_log = NULL
      WHERE id = ?
    `,
    serialized,
    "template-content-generated",
    id
  );
}

export async function logError(id: number, error: string): Promise<void> {
  const db = await getDb();
  const errorMessage = error.trim();

  if (!errorMessage) {
    throw new Error("Error message must not be empty");
  }

  const existing = await db.get<{ error_log: string | null }>(
    "SELECT error_log FROM notion_templates WHERE id = ?",
    id
  );

  const timestamp = new Date().toISOString();
  const nextLog = existing?.error_log
    ? `${existing.error_log}\n[${timestamp}] ${errorMessage}`
    : `[${timestamp}] ${errorMessage}`;

  await db.run(
    `
      UPDATE notion_templates
      SET status = 'failed', error_log = ?
      WHERE id = ?
    `,
    nextLog,
    id
  );
}

export async function getRecoveryState(): Promise<NotionTemplateRecord | null> {
  const db = await getDb();
  const row = await db.get<RawNotionTemplateRow>(
    `
      SELECT *
      FROM notion_templates
      WHERE status != 'published'
      ORDER BY id ASC
      LIMIT 1
    `
  );

  return row ? toRecord(row) : null;
}

export async function generateOwnerReport(): Promise<OwnerReport> {
  const db = await getDb();

  const counts = await db.all<{ status: NotionTemplateStatus; count: number }[]>(
    `
      SELECT status, COUNT(*) AS count
      FROM notion_templates
      GROUP BY status
    `
  );

  const byStatus: OwnerReport["byStatus"] = {
    idea: 0,
    researching: 0,
    generating: 0,
    published: 0,
    failed: 0
  };

  for (const row of counts) {
    byStatus[row.status] = row.count;
  }

  const latestFailureRow = await db.get<RawNotionTemplateRow>(
    `
      SELECT *
      FROM notion_templates
      WHERE status = 'failed'
      ORDER BY id DESC
      LIMIT 1
    `
  );

  const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);
  const inProgress = byStatus.idea + byStatus.researching + byStatus.generating;

  return {
    total,
    byStatus,
    inProgress,
    failed: byStatus.failed,
    published: byStatus.published,
    latestFailure: latestFailureRow
      ? {
          id: latestFailureRow.id,
          topic: latestFailureRow.topic,
          error_log: latestFailureRow.error_log
        }
      : null
  };
}
