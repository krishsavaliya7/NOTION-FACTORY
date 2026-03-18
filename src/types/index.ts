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
  price: number;
  gumroad_link: string | null;
  notion_share_link: string | null;
  next_retry_at: string | null;
  created_at: string;
  prospects: string[];
  generated_content: unknown | null;
  last_successful_step: string | null;
  error_log: string | null;
}

export interface NotionPublishInput {
  topicId: number;
  topic: string;
  templateTitle: string;
  generatedAt: string;
  pages: Array<{
    title: string;
    markdown: string;
  }>;
}

export interface NotionPublishSuccess {
  status: "published";
  notionShareLink: string;
}

export interface NotionPublishRetryScheduled {
  status: "retry_scheduled";
  retryAfterHours: 5;
  reason: string;
}

export interface NotionPublishFailed {
  status: "failed";
  reason: string;
}

export type NotionPublishOutcome =
  | NotionPublishSuccess
  | NotionPublishRetryScheduled
  | NotionPublishFailed;

export interface OwnerReport {
  total: number;
  byStatus: Record<NotionTemplateStatus, number>;
  inProgress: number;
  failed: number;
  published: number;
  latestFailure: Pick<NotionTemplateRecord, "id" | "topic" | "error_log"> | null;
}

export const PROSPECT_STATUSES = [
  'queued', 'dm_sent', 'replied', 'negotiating', 'converted', 'rejected', 'skipped'
] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];

export interface ProspectRecord {
  id: number;
  template_id: number;
  platform: 'twitter' | 'reddit';
  username: string;
  post_url: string | null;
  post_context: string | null;
  dm_status: ProspectStatus;
  initial_dm_sent_at: string | null;
  last_interaction_at: string | null;
  follow_up_due_at: string | null;
  dm_count: number;
  created_at: string;
}

export interface ConversationTurn {
  id: number;
  prospect_id: number;
  direction: 'outbound' | 'inbound';
  message_body: string;
  sent_at: string;
}
