import type { NotionTemplateRecord } from "../types";
import { getTemplateById, updateGumroadLink } from "./state";

export interface GumroadProductInput {
  topicId: number;
  name: string;
  description: string;
  price: number;           // in USD (e.g. 5.99)
  notionShareLink: string;
  tags?: string[];
}

export interface GumroadProductResult {
  status: "listed" | "failed";
  gumroadUrl?: string;
  productId?: string;
  reason?: string;
}

interface GumroadApiProduct {
  id: string;
  short_url: string;
  name: string;
  price: number;
  published: boolean;
}

interface GumroadApiResponse {
  success: boolean;
  product?: GumroadApiProduct;
  message?: string;
}

const GUMROAD_API_BASE = "https://api.gumroad.com/v2";

function getAccessToken(): string {
  const token = process.env.GUMROAD_ACCESS_TOKEN?.trim() ?? "";
  return token;
}

async function gumroadPost(endpoint: string, body: Record<string, string>): Promise<GumroadApiResponse> {
  const token = getAccessToken();
  if (!token) {
    throw new Error("GUMROAD_ACCESS_TOKEN not set in .env");
  }

  const formData = new URLSearchParams({ ...body, access_token: token });

  const response = await fetch(`${GUMROAD_API_BASE}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formData.toString(),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gumroad API ${response.status}: ${text}`);
  }

  return response.json() as Promise<GumroadApiResponse>;
}

async function gumroadGet(endpoint: string): Promise<GumroadApiResponse> {
  const token = getAccessToken();
  if (!token) {
    throw new Error("GUMROAD_ACCESS_TOKEN not set in .env");
  }

  const response = await fetch(
    `${GUMROAD_API_BASE}${endpoint}?access_token=${encodeURIComponent(token)}`
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gumroad API ${response.status}: ${text}`);
  }

  return response.json() as Promise<GumroadApiResponse>;
}

function buildDescription(input: GumroadProductInput): string {
  return [
    input.description,
    "",
    "What you get:",
    "- Ready-to-use Notion template",
    "- Duplicate directly to your Notion workspace",
    "- Lifetime access — no subscription",
    "",
    "After purchase, you'll receive a Notion share link to duplicate the template.",
  ].join("\n");
}

function suggestPrice(topic: string): number {
  const lower = topic.toLowerCase();

  // Premium niches
  if (lower.includes("business") || lower.includes("startup") || lower.includes("crm"))
    return 12;
  if (lower.includes("finance") || lower.includes("budget") || lower.includes("invoice"))
    return 9;
  if (lower.includes("project") || lower.includes("management"))
    return 9;

  // Standard niches
  if (lower.includes("habit") || lower.includes("journal") || lower.includes("planner"))
    return 5;
  if (lower.includes("student") || lower.includes("study"))
    return 4;

  // Default
  return 5;
}

export async function listOnGumroad(input: GumroadProductInput): Promise<GumroadProductResult> {
  const token = getAccessToken();

  if (!token) {
    return {
      status: "failed",
      reason: "GUMROAD_ACCESS_TOKEN not set. Get it from: Gumroad → Settings → Advanced → Applications → Create Application",
    };
  }

  try {
    const priceInCents = Math.round(input.price * 100);

    const body: Record<string, string> = {
      name: input.name,
      price: String(priceInCents),
      description: buildDescription(input),
      url: input.notionShareLink,       // content URL delivered after purchase
      preview_url: input.notionShareLink,
      published: "true",
    };

    if (input.tags && input.tags.length > 0) {
      body.tags = input.tags.join(",");
    }

    const result = await gumroadPost("/products", body);

    if (!result.success || !result.product) {
      return {
        status: "failed",
        reason: result.message ?? "Gumroad returned success=false",
      };
    }

    // Store the Gumroad link in our DB
    await updateGumroadLink(input.topicId, result.product.short_url);

    return {
      status: "listed",
      gumroadUrl: result.product.short_url,
      productId: result.product.id,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: "failed", reason: message };
  }
}

export async function listTemplateOnGumroad(topicId: number): Promise<GumroadProductResult> {
  const record = await getTemplateById(topicId);

  if (!record) {
    return { status: "failed", reason: `Template ${topicId} not found` };
  }

  if (record.status !== "published") {
    return { status: "failed", reason: `Template ${topicId} is "${record.status}", must be "published" first` };
  }

  if (!record.notion_share_link) {
    return { status: "failed", reason: `Template ${topicId} has no Notion share link` };
  }

  if (record.gumroad_link) {
    return { status: "listed", gumroadUrl: record.gumroad_link, reason: "Already listed" };
  }

  const price = record.price > 0 ? record.price : suggestPrice(record.topic);

  return listOnGumroad({
    topicId,
    name: `${record.topic} — Notion Template`,
    description: `A ready-to-use Notion template for ${record.topic}. Duplicate to your workspace and start using immediately.`,
    price,
    notionShareLink: record.notion_share_link,
    tags: ["notion", "template", "productivity"],
  });
}

// ── CLI ──────────────────────────────────────────────────────────────────

async function runFromCli(): Promise<void> {
  const [, , rawTopicId] = process.argv;
  const topicId = Number.parseInt(rawTopicId ?? "", 10);

  if (!Number.isInteger(topicId) || topicId <= 0) {
    throw new Error("Usage: tsx src/services/gumroad.ts <topicId>");
  }

  const { initDb, closeDb } = require("../lib/db");
  await initDb();

  const result = await listTemplateOnGumroad(topicId);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);

  await closeDb();
}

if (require.main === module) {
  runFromCli().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`gumroad:list failed: ${message}\n`);
    process.exitCode = 1;
  });
}
