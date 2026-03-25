import { closeDb, initDb } from "../lib/db";
import { generateTemplateContent } from "../services/generator";
import { createIdea, getTemplateById } from "../services/state";

async function runVerification(): Promise<void> {
  await initDb();

  const publishedIdea = await createIdea(`publish-ok-${Date.now()}`);
  await generateTemplateContent(publishedIdea.id, {
    publisher: async () => ({
      status: "published",
      notionShareLink: `https://notion.so/mock/${publishedIdea.id}`
    })
  });

  const publishedRecord = await getTemplateById(publishedIdea.id);
  if (!publishedRecord) {
    throw new Error("Published verification record not found");
  }

  if (publishedRecord.status !== "published") {
    throw new Error(`Expected published status, received ${publishedRecord.status}`);
  }

  if (!publishedRecord.notion_share_link) {
    throw new Error("Expected notion share link to be persisted");
  }

  const retryIdea = await createIdea(`publish-retry-${Date.now()}`);
  await generateTemplateContent(retryIdea.id, {
    publisher: async () => ({
      status: "retry_scheduled",
      retryAfterHours: 5,
      reason: "Simulated rate limit"
    })
  });

  const retryRecord = await getTemplateById(retryIdea.id);
  if (!retryRecord) {
    throw new Error("Retry verification record not found");
  }

  if (retryRecord.status !== "generating") {
    throw new Error(`Expected generating status for retry, received ${retryRecord.status}`);
  }

  if (!retryRecord.next_retry_at) {
    throw new Error("Expected next_retry_at to be set for retry scheduling");
  }

  const retryMs = new Date(retryRecord.next_retry_at).getTime() - Date.now();
  const toleranceMs = 5 * 60 * 1000;
  const expectedMs = 5 * 60 * 60 * 1000;

  if (Math.abs(retryMs - expectedMs) > toleranceMs) {
    throw new Error(
      `Expected next retry about 5h out, got ${(retryMs / (60 * 60 * 1000)).toFixed(2)}h from now`
    );
  }

  process.stdout.write("PUBLISH_VERIFICATION_OK\n");
  process.stdout.write(
    `${JSON.stringify(
      {
        publishedTopicId: publishedIdea.id,
        publishedStatus: publishedRecord.status,
        publishedLink: publishedRecord.notion_share_link,
        retryTopicId: retryIdea.id,
        retryStatus: retryRecord.status,
        nextRetryAt: retryRecord.next_retry_at
      },
      null,
      2
    )}\n`
  );

  await closeDb();
}

runVerification().catch(async (error) => {
  await closeDb();
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write("PUBLISH_VERIFICATION_FAILED\n");
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
