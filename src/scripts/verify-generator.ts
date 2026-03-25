import { closeDb, initDb } from "../lib/db";
import { createIdea, getTemplateById } from "../services/state";
import { generateTemplateContent } from "../services/generator";

async function runVerification(): Promise<void> {
  await initDb();

  const idea = await createIdea(`generator-verification-${Date.now()}`);
  const generated = await generateTemplateContent(idea.id);
  const stored = await getTemplateById(idea.id);

  if (!stored) {
    throw new Error("Generated record not found");
  }

  if (stored.status !== "generating" && stored.status !== "published") {
    throw new Error(`Expected status generating or published, received ${stored.status}`);
  }

  if (!stored.generated_content || typeof stored.generated_content !== "object") {
    throw new Error("Generated content was not persisted");
  }

  if (generated.pages.length === 0) {
    throw new Error("No generated worker pages returned");
  }

  process.stdout.write("GENERATOR_VERIFICATION_OK\n");
  process.stdout.write(
    `${JSON.stringify({ topicId: idea.id, pages: generated.pages.length, status: stored.status }, null, 2)}\n`
  );

  await closeDb();
}

runVerification().catch(async (error) => {
  await closeDb();
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write("GENERATOR_VERIFICATION_FAILED\n");
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
