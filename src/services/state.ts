import { getDb } from "../lib/db";
import type {
  NotionTemplateRecord,
  NotionTemplateStatus,
  OwnerReport,
  ProspectRecord,
  ProspectStatus
} from "../types";

type RawNotionTemplateRow = {
  id: number;
  topic: string;
  status: NotionTemplateStatus;
  gumroad_link: string | null;
  notion_share_link: string | null;
  next_retry_at: string | null;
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
    price: (row as any).price ?? 0,
    gumroad_link: row.gumroad_link,
    notion_share_link: row.notion_share_link,
    next_retry_at: row.next_retry_at,
    created_at: row.created_at,
    prospects: parseProspects(row.prospects),
    generated_content: parseGeneratedContent(row.generated_content),
    last_successful_step: row.last_successful_step,
    error_log: row.error_log
  };
}

function buildErrorLog(existing: string | null | undefined, message: string): string {
  const timestamp = new Date().toISOString();
  return existing ? `${existing}\n[${timestamp}] ${message}` : `[${timestamp}] ${message}`;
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

export async function markPublished(id: number, notionShareLink: string): Promise<void> {
  const db = await getDb();
  const normalizedShareLink = notionShareLink.trim();

  if (!normalizedShareLink) {
    throw new Error("Notion share link must not be empty");
  }

  await db.run(
    `
      UPDATE notion_templates
      SET status = 'published',
          notion_share_link = ?,
          next_retry_at = NULL,
          last_successful_step = ?,
          error_log = NULL
      WHERE id = ?
    `,
    normalizedShareLink,
    "notion-published",
    id
  );
}

export async function schedulePublishRetry(id: number, retryAtIso: string, reason: string): Promise<void> {
  const db = await getDb();
  const normalizedRetryAt = retryAtIso.trim();
  const normalizedReason = reason.trim();

  if (!normalizedRetryAt) {
    throw new Error("Retry timestamp must not be empty");
  }

  if (!normalizedReason) {
    throw new Error("Retry reason must not be empty");
  }

  const existing = await db.get<{ error_log: string | null }>(
    "SELECT error_log FROM notion_templates WHERE id = ?",
    id
  );

  await db.run(
    `
      UPDATE notion_templates
      SET status = 'generating',
          next_retry_at = ?,
          error_log = ?,
          last_successful_step = ?
      WHERE id = ?
    `,
    normalizedRetryAt,
    buildErrorLog(existing?.error_log, `Publish retry scheduled: ${normalizedReason}`),
    "publish-retry-scheduled",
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

  const nextLog = buildErrorLog(existing?.error_log, errorMessage);

  await db.run(
    `
      UPDATE notion_templates
      SET status = 'failed',
          next_retry_at = NULL,
          error_log = ?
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
      ORDER BY
        CASE
          WHEN next_retry_at IS NOT NULL AND datetime(next_retry_at) <= datetime('now') THEN 0
          WHEN next_retry_at IS NOT NULL THEN 1
          ELSE 2
        END ASC,
        COALESCE(next_retry_at, created_at) ASC,
        id ASC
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

export async function updateGumroadLink(id: number, gumroadUrl: string): Promise<void> {
  const db = await getDb();
  const normalizedUrl = gumroadUrl.trim();

  if (!normalizedUrl) {
    throw new Error("Gumroad URL must not be empty");
  }

  await db.run(
    `
      UPDATE notion_templates
      SET gumroad_link = ?,
          last_successful_step = ?
      WHERE id = ?
    `,
    normalizedUrl,
    "gumroad-listed",
    id
  );
}

// --- Phase 2: Prospect state helpers ---

type RawProspectRow = {
  id: number;
  template_id: number;
  platform: string;
  username: string;
  post_url: string | null;
  post_context: string | null;
  dm_status: string;
  initial_dm_sent_at: string | null;
  last_interaction_at: string | null;
  follow_up_due_at: string | null;
  dm_count: number;
  created_at: string;
};

function toProspectRecord(row: RawProspectRow): ProspectRecord {
  return {
    id: row.id,
    template_id: row.template_id,
    platform: row.platform as 'twitter' | 'reddit',
    username: row.username,
    post_url: row.post_url,
    post_context: row.post_context,
    dm_status: row.dm_status as ProspectStatus,
    initial_dm_sent_at: row.initial_dm_sent_at,
    last_interaction_at: row.last_interaction_at,
    follow_up_due_at: row.follow_up_due_at,
    dm_count: row.dm_count,
    created_at: row.created_at,
  };
}

export async function getQueuedProspects(limit = 50): Promise<ProspectRecord[]> {
  const db = await getDb();
  const rows = await db.all<RawProspectRow[]>(
    `SELECT * FROM prospects WHERE dm_status = 'queued' ORDER BY created_at ASC LIMIT ?`,
    limit
  );
  return rows.map(toProspectRecord);
}

export async function updateProspectDmStatus(
  prospectId: number,
  status: ProspectStatus,
  extras: {
    initial_dm_sent_at?: string;
    last_interaction_at?: string;
    follow_up_due_at?: string;
  } = {}
): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE prospects
     SET dm_status = ?,
         initial_dm_sent_at = COALESCE(?, initial_dm_sent_at),
         last_interaction_at = COALESCE(?, last_interaction_at),
         follow_up_due_at = COALESCE(?, follow_up_due_at)
     WHERE id = ?`,
    status,
    extras.initial_dm_sent_at ?? null,
    extras.last_interaction_at ?? null,
    extras.follow_up_due_at ?? null,
    prospectId
  );
}

export async function getProspectById(prospectId: number): Promise<ProspectRecord | null> {
  const db = await getDb();
  const row = await db.get<RawProspectRow>(
    'SELECT * FROM prospects WHERE id = ?',
    prospectId
  );
  return row ? toProspectRecord(row) : null;
}

export async function getProspectsNeedingFollowUp(): Promise<ProspectRecord[]> {
  const db = await getDb();
  const rows = await db.all<RawProspectRow[]>(
    `SELECT * FROM prospects
      WHERE dm_status = 'dm_sent'
      AND follow_up_due_at IS NOT NULL
      AND datetime(follow_up_due_at) <= datetime('now')
      ORDER BY follow_up_due_at ASC`,
  );
  return rows.map(toProspectRecord);
}

export async function getProspectsWithReplies(): Promise<ProspectRecord[]> {
  const db = await getDb();
  const rows = await db.all<RawProspectRow[]>(
    `SELECT * FROM prospects
      WHERE dm_status = 'replied'
      ORDER BY last_interaction_at ASC`
  );
  return rows.map(toProspectRecord);
}

export async function scheduleFollowUp(prospectId: number): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE prospects
     SET follow_up_due_at = datetime('now', '+48 hours')
     WHERE id = ?`,
    prospectId
  );
}

export async function markConverted(prospectId: number): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE prospects
     SET dm_status = 'converted',
         last_interaction_at = ?
     WHERE id = ?`,
    new Date().toISOString(),
    prospectId
  );
}

export async function markRejected(prospectId: number): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE prospects
     SET dm_status = 'rejected',
         last_interaction_at = ?
     WHERE id = ?`,
    new Date().toISOString(),
    prospectId
  );
}

export async function markProspectConverted(prospectId: number): Promise<void> {
  await markConverted(prospectId);
}

export async function markProspectRejected(prospectId: number): Promise<void> {
  await markRejected(prospectId);
}

// --- Phase 3: Orchestration helpers ---

export async function getLatestActiveTemplate(): Promise<NotionTemplateRecord | null> {
  const db = await getDb();
  const row = await db.get<RawNotionTemplateRow>(
    `SELECT * FROM notion_templates
     WHERE status = 'published'
       AND datetime(created_at) >= datetime('now', '-7 days')
     ORDER BY created_at DESC
     LIMIT 1`
  );
  return row ? toRecord(row) : null;
}

export async function getReportStats(): Promise<{
  templates: { status: string; count: number; is_today: boolean }[];
  outreach: { dm_status: string; count: number; is_today: boolean }[];
  last_error: string | null;
}> {
  const db = await getDb();
  const allTemplates = await db.all<{ status: string; count: number }[]>(
    "SELECT status, COUNT(*) as count FROM notion_templates GROUP BY status"
  );
  const todayTemplates = await db.all<{ status: string; count: number }[]>(
    "SELECT status, COUNT(*) as count FROM notion_templates WHERE date(created_at) = date('now') GROUP BY status"
  );
  const allOutreach = await db.all<{ dm_status: string; count: number }[]>(
    "SELECT dm_status, COUNT(*) as count FROM prospects GROUP BY dm_status"
  );
  const todayOutreach = await db.all<{ dm_status: string; count: number }[]>(
    "SELECT dm_status, COUNT(*) as count FROM prospects WHERE date(initial_dm_sent_at) = date('now') GROUP BY dm_status"
  );
  const lastError = await db.get<{ error_log: string | null }>(
    "SELECT error_log FROM notion_templates WHERE error_log IS NOT NULL ORDER BY created_at DESC LIMIT 1"
  );

  return {
    templates: [
      ...allTemplates.map((r) => ({ ...r, is_today: false })),
      ...todayTemplates.map((r) => ({ ...r, is_today: true })),
    ],
    outreach: [
      ...allOutreach.map((r) => ({ ...r, is_today: false })),
      ...todayOutreach.map((r) => ({ ...r, is_today: true })),
    ],
    last_error: lastError?.error_log ?? null,
  };
}
