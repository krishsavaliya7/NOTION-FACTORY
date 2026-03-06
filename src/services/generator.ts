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
