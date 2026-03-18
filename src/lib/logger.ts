import fs from 'node:fs/promises';
import path from 'node:path';
import type { CycleLogEntry } from '../types/cycle';

const LOG_PATH = path.resolve(process.cwd(), '.data/cycle-log.jsonl');

export async function appendLog(entry: CycleLogEntry): Promise<void> {
  await fs.mkdir(path.dirname(LOG_PATH), { recursive: true });
  const line = JSON.stringify(entry) + '\n';
  await fs.appendFile(LOG_PATH, line, 'utf-8');
}

export async function readLog(): Promise<CycleLogEntry[]> {
  try {
    const content = await fs.readFile(LOG_PATH, 'utf-8');
    return content.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}
