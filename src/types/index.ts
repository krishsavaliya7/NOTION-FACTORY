export const NOTION_TEMPLATE_STATUSES = [
  "idea",
  "researching",
  "generating",
  "published",
  "failed"
] as const;

export type NotionTemplateStatus = (typeof NOTION_TEMPLATE_STATUSES)[number];

export interface NotionTemplateRecord {
  id: number;
  topic: string;
  status: NotionTemplateStatus;
  gumroad_link: string | null;
  notion_share_link: string | null;
  created_at: string;
  prospects: string[];
  generated_content: unknown | null;
  last_successful_step: string | null;
  error_log: string | null;
}

export interface OwnerReport {
  total: number;
  byStatus: Record<NotionTemplateStatus, number>;
  inProgress: number;
  failed: number;
  published: number;
  latestFailure: Pick<NotionTemplateRecord, "id" | "topic" | "error_log"> | null;
}
