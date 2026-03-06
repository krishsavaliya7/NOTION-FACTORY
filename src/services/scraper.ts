import { chromium, type Browser, type BrowserContext } from "playwright";
import Anthropic from "@anthropic-ai/sdk";
import { createIdea } from "./state";
import type { NotionTemplateRecord } from "../types";

export type SupportedPlatform = "reddit";

export interface ScrapedPost {
  title: string;
  body: string;
  url: string;
}

export interface ScrapeResult {
  platform: SupportedPlatform;
  query: string;
  posts: ScrapedPost[];
  rawText: string;
}

export interface ExtractedTopic {
  topic_name: string;
  target_audience: string;
  pain_point: string;
}

export interface TrendResearchResult {
  extractedTopic: ExtractedTopic;
  idea: NotionTemplateRecord;
  scrape: ScrapeResult;
}

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
] as const;

const DEFAULT_ANTHROPIC_MODELS = [
  "claude-sonnet-4-5",
  "claude-3-7-sonnet-latest",
  "claude-3-5-haiku-20241022"
] as const;

function randomBetween(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function waitRandom(context: BrowserContext): Promise<void> {
  await context.pages()[0]?.waitForTimeout(randomBetween(700, 1900));
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function toRawText(posts: ScrapedPost[]): string {
  return posts
    .map((post, index) => {
      const base = `${index + 1}. ${post.title}`;
      return post.body ? `${base}\n${post.body}` : base;
    })
    .join("\n\n");
}

function ensureValidTopic(topic: ExtractedTopic): ExtractedTopic {
  const normalized = {
    topic_name: normalizeText(topic.topic_name),
    target_audience: normalizeText(topic.target_audience),
    pain_point: normalizeText(topic.pain_point)
  };

  if (!normalized.topic_name || !normalized.target_audience || !normalized.pain_point) {
    throw new Error("Topic extraction returned incomplete fields");
  }

  return normalized;
}

function parseJsonObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] ?? text;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace === -1 || firstBrace >= lastBrace) {
    throw new Error("No JSON object found in topic extraction response");
  }

  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

function fallbackTopicExtraction(rawText: string): ExtractedTopic {
  const lines = rawText
    .split("\n")
    .map((line) => line.replace(/^\d+\.\s*/, "").trim())
    .filter((line) => line.length > 0);
  const topicSeed = lines[0] ?? "Productivity tracker";
  const topicName = topicSeed.length > 80 ? `${topicSeed.slice(0, 77)}...` : topicSeed;

  return {
    topic_name: topicName,
    target_audience: "Busy professionals and creators",
    pain_point: "Scattered workflows and difficulty keeping tasks organized"
  };
}

async function scrapeReddit(query: string): Promise<ScrapeResult> {
  let browser: Browser;

  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    return scrapeRedditViaJson(query);
  }

  try {
    const context = await browser.newContext({
      userAgent: USER_AGENTS[randomBetween(0, USER_AGENTS.length - 1)],
      viewport: { width: 1440, height: 900 },
      locale: "en-US"
    });
    const page = await context.newPage();

    const searchUrl = `https://www.reddit.com/search/?q=${encodeURIComponent(query)}&sort=top&t=month`;
    await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    await waitRandom(context);

    for (let i = 0; i < 4; i += 1) {
      await page.mouse.wheel(0, randomBetween(600, 1200));
      await waitRandom(context);
    }

    let posts = await page.evaluate(() => {
      const containers = Array.from(
        document.querySelectorAll<HTMLElement>("article, [data-testid='post-container']")
      );

      return containers
        .map((container) => {
          const title =
            container.querySelector<HTMLElement>("h3")?.innerText ??
            container.querySelector<HTMLElement>("a[data-click-id='body']")?.innerText ??
            "";

          const body =
            container.querySelector<HTMLElement>("[data-click-id='text']")?.innerText ??
            container.querySelector<HTMLElement>("div[data-testid='post-content']")?.innerText ??
            "";

          const href =
            container.querySelector<HTMLAnchorElement>("a[href*='/r/']")?.href ??
            container.querySelector<HTMLAnchorElement>("a[data-click-id='body']")?.href ??
            "";

          return { title, body, url: href };
        })
        .filter((post) => post.title.trim().length > 0);
    });

    if (posts.length === 0) {
      await page.goto(`https://old.reddit.com/search/?q=${encodeURIComponent(query)}&sort=top&t=month`, {
        waitUntil: "domcontentloaded",
        timeout: 45000
      });
      await waitRandom(context);

      posts = await page.evaluate(() => {
        const results = Array.from(document.querySelectorAll<HTMLElement>(".search-result"));
        return results
          .map((result) => {
            const title = result.querySelector<HTMLElement>(".search-title")?.innerText ?? "";
            const body = result.querySelector<HTMLElement>(".search-expando .md")?.innerText ?? "";
            const url = result.querySelector<HTMLAnchorElement>(".search-title")?.href ?? "";
            return { title, body, url };
          })
          .filter((post) => post.title.trim().length > 0);
      });
    }

    const normalized = posts
      .map((post) => ({
        title: normalizeText(post.title),
        body: normalizeText(post.body),
        url: normalizeText(post.url)
      }))
      .filter((post) => post.title.length > 0)
      .slice(0, 10);

    return {
      platform: "reddit",
      query,
      posts: normalized,
      rawText: toRawText(normalized)
    };
  } finally {
    await browser.close();
  }
}

async function scrapeRedditViaJson(query: string): Promise<ScrapeResult> {
  const endpoint = `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=top&t=month&limit=10`;
  const response = await fetch(endpoint, {
    headers: {
      "user-agent": USER_AGENTS[randomBetween(0, USER_AGENTS.length - 1)]
    }
  });

  if (!response.ok) {
    throw new Error(`Reddit fallback request failed with status ${response.status}`);
  }

  const payload = (await response.json()) as {
    data?: {
      children?: Array<{
        data?: {
          title?: string;
          selftext?: string;
          permalink?: string;
        };
      }>;
    };
  };

  const posts = (payload.data?.children ?? [])
    .map((child) => {
      const title = normalizeText(child.data?.title);
      const body = normalizeText(child.data?.selftext);
      const permalink = normalizeText(child.data?.permalink);
      const url = permalink ? `https://www.reddit.com${permalink}` : "";
      return { title, body, url };
    })
    .filter((post) => post.title.length > 0)
    .slice(0, 10);

  return {
    platform: "reddit",
    query,
    posts,
    rawText: toRawText(posts)
  };
}

export async function scrapeNicheTrends(
  platform: SupportedPlatform,
  query: string
): Promise<ScrapeResult> {
  const normalizedQuery = query.trim();

  if (!normalizedQuery) {
    throw new Error("Query must not be empty");
  }

  if (platform !== "reddit") {
    throw new Error(`Unsupported platform: ${platform}`);
  }

  return scrapeReddit(normalizedQuery);
}

export async function extractTopicFromScrape(rawText: string): Promise<ExtractedTopic> {
  const normalizedRawText = rawText.trim();

  if (!normalizedRawText) {
    throw new Error("Cannot extract topic from empty scrape output");
  }

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();

  if (!apiKey) {
    return fallbackTopicExtraction(normalizedRawText);
  }

  const anthropic = new Anthropic({ apiKey });
  const candidateModels = [process.env.ANTHROPIC_MODEL?.trim(), ...DEFAULT_ANTHROPIC_MODELS].filter(
    (value, index, array): value is string => !!value && array.indexOf(value) === index
  );

  let response: Awaited<ReturnType<typeof anthropic.messages.create>> | null = null;
  let lastError: Error | null = null;

  for (const model of candidateModels) {
    try {
      response = await anthropic.messages.create({
        model,
        max_tokens: 400,
        temperature: 0.2,
        system:
          "You analyze social media pain points and return JSON only. Output keys must be topic_name, target_audience, pain_point.",
        messages: [
          {
            role: "user",
            content:
              `You are given social media posts. Identify one high-value Notion template opportunity. ` +
              `Return strictly valid JSON with these keys: topic_name, target_audience, pain_point.\n\n` +
              `Posts:\n${normalizedRawText}`
          }
        ]
      });
      break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  if (!response) {
    if (lastError) {
      return fallbackTopicExtraction(normalizedRawText);
    }

    throw new Error("Failed to extract topic via LLM");
  }

  const text = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();

  const parsed = parseJsonObject(text);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Topic extraction response is not an object");
  }

  const extracted = parsed as Partial<ExtractedTopic>;
  return ensureValidTopic({
    topic_name: extracted.topic_name ?? "",
    target_audience: extracted.target_audience ?? "",
    pain_point: extracted.pain_point ?? ""
  });
}

export async function researchAndStoreTopic(
  platform: SupportedPlatform,
  query: string
): Promise<TrendResearchResult> {
  const scrape = await scrapeNicheTrends(platform, query);
  const extractedTopic = await extractTopicFromScrape(scrape.rawText);
  const idea = await createIdea(extractedTopic.topic_name);

  return {
    extractedTopic,
    idea,
    scrape
  };
}

async function runFromCli(): Promise<void> {
  const [, , platformArg = "reddit", ...queryParts] = process.argv;
  const query = queryParts.join(" ").trim() || "how to organize";
  const platform = platformArg as SupportedPlatform;

  const result = await researchAndStoreTopic(platform, query);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (require.main === module) {
  runFromCli().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`scrape:trends failed: ${message}\n`);
    process.exitCode = 1;
  });
}
