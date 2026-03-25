import type { NotionPublishInput, NotionPublishOutcome } from "../types";

type NotionTextObject = {
  type: "text";
  text: {
    content: string;
  };
};

type NotionParagraphBlock = {
  object: "block";
  type: "paragraph";
  paragraph: {
    rich_text: NotionTextObject[];
  };
};

type NotionPageResponse = {
  id: string;
  url?: string;
};

type NotionClient = {
  pages: {
    create(args: {
      parent: { page_id: string };
      properties: {
        title: {
          title: NotionTextObject[];
        };
      };
    }): Promise<NotionPageResponse>;
  };
  blocks: {
    children: {
      append(args: {
        block_id: string;
        children: NotionParagraphBlock[];
      }): Promise<unknown>;
    };
  };
};

type NotionClientCtor = new (args: { auth: string }) => NotionClient;

const RETRY_AFTER_HOURS = 5 as const;
const MAX_NOTION_BLOCK_TEXT_LENGTH = 1800;
const MAX_BLOCKS_PER_APPEND = 50;

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function splitTextForNotion(text: string): string[] {
  if (text.length <= MAX_NOTION_BLOCK_TEXT_LENGTH) {
    return [text];
  }

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    chunks.push(text.slice(cursor, cursor + MAX_NOTION_BLOCK_TEXT_LENGTH));
    cursor += MAX_NOTION_BLOCK_TEXT_LENGTH;
  }

  return chunks;
}

function toParagraphBlocks(markdown: string): NotionParagraphBlock[] {
  const normalized = normalizeText(markdown);
  const lines = normalized
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);

  const blocks: NotionParagraphBlock[] = [];
  const source = lines.length > 0 ? lines : ["(empty section)"];

  for (const line of source) {
    for (const chunk of splitTextForNotion(line)) {
      blocks.push({
        object: "block",
        type: "paragraph",
        paragraph: {
          rich_text: [
            {
              type: "text",
              text: {
                content: chunk
              }
            }
          ]
        }
      });
    }
  }

  return blocks;
}

function chunkBlocks(blocks: NotionParagraphBlock[]): NotionParagraphBlock[][] {
  const chunks: NotionParagraphBlock[][] = [];

  for (let index = 0; index < blocks.length; index += MAX_BLOCKS_PER_APPEND) {
    chunks.push(blocks.slice(index, index + MAX_BLOCKS_PER_APPEND));
  }

  return chunks;
}

function getNotionCredentials(): { apiKey: string; masterTemplateId: string } {
  const apiKey = process.env.NOTION_API_KEY?.trim() ?? "";
  const masterTemplateId = process.env.NOTION_MASTER_TEMPLATE_ID?.trim() ?? "";

  return { apiKey, masterTemplateId };
}

function loadNotionClientCtor(): NotionClientCtor {
  const loaded = require("@notionhq/client") as { Client?: NotionClientCtor };
  const Client = loaded.Client;

  if (!Client) {
    throw new Error("@notionhq/client does not expose Client");
  }

  return Client;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function classifyPublishError(error: unknown): NotionPublishOutcome {
  const errorMessage = getErrorMessage(error);
  const message = errorMessage.toLowerCase();

  const errorWithStatus =
    typeof error === "object" && error !== null
      ? (error as { status?: number; code?: string; message?: string })
      : null;

  const status = errorWithStatus?.status;
  const code = errorWithStatus?.code?.toLowerCase();

  const isRetryableStatus = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
  const isRetryableCode =
    code === "rate_limited" ||
    code === "service_unavailable" ||
    code === "internal_server_error" ||
    code === "gateway_timeout" ||
    code === "conflict_error" ||
    code === "timeout";
  const isRetryableMessage =
    message.includes("rate limit") ||
    message.includes("temporar") ||
    message.includes("timeout") ||
    message.includes("timed out");

  if (isRetryableStatus || isRetryableCode || isRetryableMessage) {
    return {
      status: "retry_scheduled",
      retryAfterHours: RETRY_AFTER_HOURS,
      reason: errorMessage
    };
  }

  return {
    status: "failed",
    reason: errorMessage
  };
}

function buildPublishMarkdown(input: NotionPublishInput): string {
  const sections: string[] = [];

  for (const page of input.pages) {
    sections.push(`## ${page.title}`);
    sections.push("");
    sections.push(page.markdown.trim());
    sections.push("");
  }

  return sections.join("\n").trim();
}

export async function publishGeneratedTemplate(input: NotionPublishInput): Promise<NotionPublishOutcome> {
  const { apiKey, masterTemplateId } = getNotionCredentials();

  if (!apiKey || !masterTemplateId) {
    return {
      status: "retry_scheduled",
      retryAfterHours: RETRY_AFTER_HOURS,
      reason: "Notion credentials are missing; set NOTION_API_KEY and NOTION_MASTER_TEMPLATE_ID"
    };
  }

  try {
    const NotionClient = loadNotionClientCtor();
    const notion = new NotionClient({ auth: apiKey });

    const page = await notion.pages.create({
      parent: { page_id: masterTemplateId },
      properties: {
        title: {
          title: [
            {
              type: "text",
              text: {
                content: input.templateTitle
              }
            }
          ]
        }
      }
    });

    const markdown = buildPublishMarkdown(input);
    const blocks = toParagraphBlocks(markdown);
    const chunks = chunkBlocks(blocks);

    for (const children of chunks) {
      await notion.blocks.children.append({
        block_id: page.id,
        children
      });
    }

    return {
      status: "published",
      notionShareLink: page.url ?? `https://www.notion.so/${page.id.replace(/-/g, "")}`
    };
  } catch (error) {
    return classifyPublishError(error);
  }
}
