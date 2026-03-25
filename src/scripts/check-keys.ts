import "dotenv/config";
import OpenAI from "openai";

interface KeyResult {
  name: string;
  status: "ok" | "missing" | "invalid" | "quota_exceeded";
  detail?: string;
}

async function checkOpenAI(): Promise<KeyResult> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) return { name: "OPENAI_API_KEY", status: "missing" };

  try {
    const client = new OpenAI({ apiKey: key });
    const res = await client.chat.completions.create({
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o",
      messages: [{ role: "user", content: "Say OK" }],
      max_tokens: 5,
    });
    const text = res.choices[0]?.message?.content ?? "";
    return { name: "OPENAI_API_KEY", status: "ok", detail: `Response: "${text.trim()}"` };
  } catch (err: any) {
    if (err?.status === 401) return { name: "OPENAI_API_KEY", status: "invalid", detail: "Bad API key" };
    if (err?.status === 429) return { name: "OPENAI_API_KEY", status: "quota_exceeded", detail: "Billing/credits issue" };
    return { name: "OPENAI_API_KEY", status: "invalid", detail: err?.message ?? String(err) };
  }
}

async function checkNotion(): Promise<KeyResult[]> {
  const key = process.env.NOTION_API_KEY?.trim();
  const pageId = process.env.NOTION_MASTER_TEMPLATE_ID?.trim();

  if (!key) return [{ name: "NOTION_API_KEY", status: "missing" }];
  if (!pageId) return [
    { name: "NOTION_API_KEY", status: "ok", detail: "Key present (not validated without page ID)" },
    { name: "NOTION_MASTER_TEMPLATE_ID", status: "missing" },
  ];

  try {
    const { Client } = require("@notionhq/client");
    const notion = new Client({ auth: key });
    const page = await notion.pages.retrieve({ page_id: pageId });
    return [
      { name: "NOTION_API_KEY", status: "ok" },
      { name: "NOTION_MASTER_TEMPLATE_ID", status: "ok", detail: `Page found: ${(page as any)?.url ?? pageId}` },
    ];
  } catch (err: any) {
    const msg = err?.message ?? String(err);
    if (msg.includes("unauthorized") || msg.includes("API token")) {
      return [{ name: "NOTION_API_KEY", status: "invalid", detail: msg }];
    }
    if (msg.includes("object_not_found") || msg.includes("shared with your integration")) {
      return [
        { name: "NOTION_API_KEY", status: "ok" },
        { name: "NOTION_MASTER_TEMPLATE_ID", status: "invalid", detail: "Page not shared with integration. Go to Notion → page → Share → Invite your integration" },
      ];
    }
    return [{ name: "NOTION_API_KEY", status: "invalid", detail: msg }];
  }
}

function checkEnvVar(name: string): KeyResult {
  const val = process.env[name]?.trim();
  return { name, status: val ? "ok" : "missing", detail: val ? `Set (${val.length} chars)` : undefined };
}

async function main() {
  console.log("\n╔══════════════════════════════════════╗");
  console.log("║     FACTORY — API Key Health Check    ║");
  console.log("╚══════════════════════════════════════╝\n");

  const results: KeyResult[] = [];

  // OpenAI
  console.log("Checking OpenAI...");
  results.push(await checkOpenAI());

  // Notion
  console.log("Checking Notion...");
  results.push(...await checkNotion());

  // Social credentials
  results.push(checkEnvVar("TWITTER_USERNAME"));
  results.push(checkEnvVar("TWITTER_PASSWORD"));
  results.push(checkEnvVar("REDDIT_USERNAME"));
  results.push(checkEnvVar("REDDIT_PASSWORD"));

  // Print report
  console.log("\n── Results ──────────────────────────────\n");
  for (const r of results) {
    const icon = r.status === "ok" ? "✅" : r.status === "missing" ? "⬜" : "❌";
    const line = `${icon} ${r.name}: ${r.status.toUpperCase()}`;
    console.log(r.detail ? `${line}\n   → ${r.detail}` : line);
  }

  const issues = results.filter(r => r.status !== "ok");
  console.log(`\n── Summary: ${results.length - issues.length}/${results.length} keys OK ──\n`);

  if (issues.length > 0) {
    console.log("Action needed:");
    for (const i of issues) {
      if (i.status === "missing") console.log(`  • Set ${i.name} in .env`);
      else if (i.status === "quota_exceeded") console.log(`  • ${i.name}: Top up OpenAI billing at https://platform.openai.com/settings/organization/billing`);
      else console.log(`  • ${i.name}: ${i.detail ?? "Fix the value"}`);
    }
  }
}

main().catch(console.error);
