import { chromium, type BrowserContext } from "playwright";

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

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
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

async function scrapeReddit(query: string): Promise<ScrapeResult> {
  const browser = await chromium.launch({ headless: true });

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

async function runFromCli(): Promise<void> {
  const [, , platformArg = "reddit", ...queryParts] = process.argv;
  const query = queryParts.join(" ").trim() || "how to organize";
  const platform = platformArg as SupportedPlatform;

  const result = await scrapeNicheTrends(platform, query);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (require.main === module) {
  runFromCli().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`scrape:trends failed: ${message}\n`);
    process.exitCode = 1;
  });
}
