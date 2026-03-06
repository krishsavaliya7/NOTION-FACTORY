import Anthropic from "@anthropic-ai/sdk";

export interface PlannerInput {
  topic: string;
  target_audience: string;
  pain_point: string;
}

export interface PlannedDatabase {
  name: string;
  purpose: string;
  properties: Array<{
    name: string;
    type: string;
    description: string;
  }>;
}

export interface PlannedPage {
  id: string;
  title: string;
  goal: string;
  sections: string[];
}

export interface PlannedTemplate {
  template_title: string;
  template_purpose: string;
  datasets: PlannedDatabase[];
  pages: PlannedPage[];
}

const PLANNER_SYSTEM_PROMPT =
  "You are a Notion template planner agent. Return strict JSON only with keys template_title, template_purpose, datasets, pages. " +
  "Create flexible, niche-specific structure based on the provided pain point. Avoid generic boilerplate layouts.";

const DEFAULT_ANTHROPIC_MODELS = [
  "claude-sonnet-4-5",
  "claude-3-7-sonnet-latest",
  "claude-3-5-haiku-20241022"
] as const;

export function getAnthropicClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  return new Anthropic({ apiKey });
}

export function getCandidateModels(): string[] {
  return [process.env.ANTHROPIC_MODEL?.trim(), ...DEFAULT_ANTHROPIC_MODELS].filter(
    (value, index, array): value is string => !!value && array.indexOf(value) === index
  );
}

function parseJsonObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] ?? text;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace === -1 || firstBrace >= lastBrace) {
    throw new Error("No JSON object found in planner output");
  }

  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function fallbackPlannedTemplate(input: PlannerInput): PlannedTemplate {
  return {
    template_title: `${input.topic} OS`,
    template_purpose: `System to help ${input.target_audience} solve: ${input.pain_point}`,
    datasets: [
      {
        name: "Core Workflow",
        purpose: "Track high-impact actions and outcomes",
        properties: [
          { name: "Task", type: "title", description: "Action to complete" },
          { name: "Priority", type: "select", description: "Execution importance" },
          { name: "Owner", type: "text", description: "Who executes the task" },
          { name: "Status", type: "select", description: "Current progress state" }
        ]
      }
    ],
    pages: [
      {
        id: "overview",
        title: "Overview",
        goal: "Define goals and operating cadence",
        sections: ["Problem framing", "Weekly rhythm", "Operating rules"]
      },
      {
        id: "execution-playbook",
        title: "Execution Playbook",
        goal: "Document repeatable process steps",
        sections: ["Setup", "Core workflow", "Review checklist"]
      }
    ]
  };
}

function toPlannedTemplate(value: unknown, fallback: PlannerInput): PlannedTemplate {
  if (!value || typeof value !== "object") {
    return fallbackPlannedTemplate(fallback);
  }

  const candidate = value as Partial<PlannedTemplate>;
  const template_title = normalizeText(candidate.template_title) || `${fallback.topic} OS`;
  const template_purpose =
    normalizeText(candidate.template_purpose) ||
    `System to help ${fallback.target_audience} solve: ${fallback.pain_point}`;

  const datasets = Array.isArray(candidate.datasets)
    ? candidate.datasets
        .map((dataset) => {
          if (!dataset || typeof dataset !== "object") {
            return null;
          }

          const entry = dataset as Partial<PlannedDatabase>;
          const properties = Array.isArray(entry.properties)
            ? entry.properties
                .map((property) => {
                  if (!property || typeof property !== "object") {
                    return null;
                  }

                  const row = property as { name?: string; type?: string; description?: string };
                  const name = normalizeText(row.name);
                  const type = normalizeText(row.type);
                  const description = normalizeText(row.description);

                  if (!name || !type || !description) {
                    return null;
                  }

                  return { name, type, description };
                })
                .filter((item): item is PlannedDatabase["properties"][number] => item !== null)
            : [];

          const name = normalizeText(entry.name);
          const purpose = normalizeText(entry.purpose);

          if (!name || !purpose || properties.length === 0) {
            return null;
          }

          return { name, purpose, properties };
        })
        .filter((item): item is PlannedDatabase => item !== null)
    : [];

  const pages = Array.isArray(candidate.pages)
    ? candidate.pages
        .map((page) => {
          if (!page || typeof page !== "object") {
            return null;
          }

          const entry = page as Partial<PlannedPage>;
          const id = normalizeText(entry.id);
          const title = normalizeText(entry.title);
          const goal = normalizeText(entry.goal);
          const sections = Array.isArray(entry.sections)
            ? entry.sections.map((section) => normalizeText(section)).filter((section) => section.length > 0)
            : [];

          if (!id || !title || !goal || sections.length === 0) {
            return null;
          }

          return { id, title, goal, sections };
        })
        .filter((item): item is PlannedPage => item !== null)
    : [];

  if (datasets.length === 0 || pages.length === 0) {
    return fallbackPlannedTemplate(fallback);
  }

  return {
    template_title,
    template_purpose,
    datasets,
    pages
  };
}

async function runAgent(systemPrompt: string, userPrompt: string): Promise<string | null> {
  const anthropic = getAnthropicClient();
  if (!anthropic) {
    return null;
  }

  let lastError: Error | null = null;
  for (const model of getCandidateModels()) {
    try {
      const response = await anthropic.messages.create({
        model,
        max_tokens: 1200,
        temperature: 0.3,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }]
      });

      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .trim();

      if (text) {
        return text;
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  if (lastError) {
    return null;
  }

  return null;
}

export async function planTemplateStructure(input: PlannerInput): Promise<PlannedTemplate> {
  const userPrompt =
    `Topic: ${input.topic}\n` +
    `Target audience: ${input.target_audience}\n` +
    `Pain point: ${input.pain_point}\n\n` +
    "Return strict JSON with flexible Notion structure. Include at least one database and two pages. " +
    "Each page needs id, title, goal, and sections array.";

  const raw = await runAgent(PLANNER_SYSTEM_PROMPT, userPrompt);
  if (!raw) {
    return fallbackPlannedTemplate(input);
  }

  try {
    const parsed = parseJsonObject(raw);
    return toPlannedTemplate(parsed, input);
  } catch {
    return fallbackPlannedTemplate(input);
  }
}
