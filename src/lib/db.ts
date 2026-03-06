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
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    prospects TEXT NOT NULL DEFAULT '[]',
    generated_content TEXT,
    last_successful_step TEXT,
    error_log TEXT
  );
`;

async function ensureGeneratedContentColumn(db: SqliteDb): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>("PRAGMA table_info(notion_templates)");
  const hasGeneratedContent = columns.some((column) => column.name === "generated_content");

  if (!hasGeneratedContent) {
    await db.exec("ALTER TABLE notion_templates ADD COLUMN generated_content TEXT;");
  }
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
