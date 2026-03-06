import fs from "node:fs";
import { closeDb, DB_PATH, getDb, initDb } from "../lib/db";
import { createIdea, generateOwnerReport } from "../services/state";

async function runVerification(): Promise<void> {
  await initDb();

  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`Database file was not created at ${DB_PATH}`);
  }

  const db = await getDb();
  const tableExists = await db.get<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notion_templates'"
  );

  if (!tableExists) {
    throw new Error("Table notion_templates does not exist");
  }

  const topic = `verification-topic-${Date.now()}`;
  const created = await createIdea(topic);
  const fetched = await db.get<{ id: number; topic: string }>(
    "SELECT id, topic FROM notion_templates WHERE id = ?",
    created.id
  );

  if (!fetched || fetched.topic !== topic) {
    throw new Error("Insert/read verification failed");
  }

  const report = await generateOwnerReport();
  if (
    typeof report.total !== "number" ||
    !report.byStatus ||
    typeof report.byStatus.idea !== "number"
  ) {
    throw new Error("Owner report has invalid shape");
  }

  console.log("STATE_VERIFICATION_OK");
  console.log(
    JSON.stringify(
      {
        dbPath: DB_PATH,
        insertedId: created.id,
        report
      },
      null,
      2
    )
  );

  await closeDb();
}

runVerification().catch(async (error) => {
  await closeDb();
  const message = error instanceof Error ? error.message : String(error);
  console.error("STATE_VERIFICATION_FAILED");
  console.error(message);
  process.exit(1);
});
