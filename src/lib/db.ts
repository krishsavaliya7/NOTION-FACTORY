import path from "node:path";
import fs from "node:fs/promises";
import { open, type Database } from "sqlite";
import sqlite3 from "sqlite3";

export const DB_DIR = path.resolve(process.cwd(), ".data");
export const DB_PATH = path.join(DB_DIR, "factory-state.sqlite");

type SqliteDb = Database<sqlite3.Database, sqlite3.Statement>;

let dbInstance: SqliteDb | null = null;

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS notion_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('idea', 'researching', 'generating', 'published', 'failed')),
    gumroad_link TEXT,
    notion_share_link TEXT,
    next_retry_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    prospects TEXT NOT NULL DEFAULT '[]',
    generated_content TEXT,
    last_successful_step TEXT,
    error_log TEXT
  );
`;

const CREATE_PROSPECTS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS prospects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL REFERENCES notion_templates(id),
    platform TEXT NOT NULL CHECK (platform IN ('twitter', 'reddit')),
    username TEXT NOT NULL,
    post_url TEXT,
    post_context TEXT,
    dm_status TEXT NOT NULL DEFAULT 'queued'
      CHECK (dm_status IN ('queued', 'dm_sent', 'replied', 'negotiating', 'converted', 'rejected', 'skipped')),
    initial_dm_sent_at TEXT,
    last_interaction_at TEXT,
    follow_up_due_at TEXT,
    dm_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

const CREATE_CONVERSATIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prospect_id INTEGER NOT NULL REFERENCES prospects(id),
    direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
    message_body TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

async function ensureGeneratedContentColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>("PRAGMA table_info(notion_templates)");
  const hasGeneratedContent = columns.some((column) => column.name === "generated_content");

  if (!hasGeneratedContent) {
    await db.exec("ALTER TABLE notion_templates ADD COLUMN generated_content TEXT;");
  }
}

async function ensureNextRetryAtColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>("PRAGMA table_info(notion_templates)");
  const hasNextRetryAt = columns.some((column) => column.name === "next_retry_at");

  if (!hasNextRetryAt) {
    await db.exec("ALTER TABLE notion_templates ADD COLUMN next_retry_at TEXT;");
  }
}

async function ensurePriceColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>("PRAGMA table_info(notion_templates)");
  if (!columns.some((column) => column.name === "price")) {
    await db.exec("ALTER TABLE notion_templates ADD COLUMN price REAL DEFAULT 0;");
  }
}

async function ensureProspectsTable(db: SqliteDb): Promise<void> {
  await db.exec(CREATE_PROSPECTS_TABLE_SQL);
}

async function ensureConversationsTable(db: SqliteDb): Promise<void> {
  await db.exec(CREATE_CONVERSATIONS_TABLE_SQL);
}

export async function initDb(): Promise<SqliteDb> {
  if (dbInstance) {
    return dbInstance;
  }

  await fs.mkdir(DB_DIR, { recursive: true });

  const db = await open({
    filename: DB_PATH,
    driver: sqlite3.Database
  });

  await db.exec("PRAGMA journal_mode = WAL;");
  await db.exec("PRAGMA foreign_keys = ON;");
  await db.exec(CREATE_TABLE_SQL);
  await ensureGeneratedContentColumn(db);
  await ensureNextRetryAtColumn(db);
  await ensurePriceColumn(db);
  await ensureProspectsTable(db);
  await ensureConversationsTable(db);

  dbInstance = db;
  return db;
}

export async function getDb(): Promise<SqliteDb> {
  return initDb();
}

export async function closeDb(): Promise<void> {
  if (!dbInstance) {
    return;
  }

  await dbInstance.close();
  dbInstance = null;
}
