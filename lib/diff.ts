import { createHash } from 'node:crypto';

export interface DiffResult {
  baseline: boolean;
  hash: string;
  added: string[];
}

export function normalizeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

export function normalizeText(text: string): string {
  return normalizeLines(text).join('\n');
}

export function hashText(text: string): string {
  return createHash('sha256').update(normalizeText(text), 'utf8').digest('hex');
}

export function diffAdded(prev: string | null | undefined, next: string): DiffResult {
  const hash = hashText(next);

  if (prev === null || prev === undefined) {
    return {
      baseline: true,
      hash,
      added: [],
    };
  }

  const prevSet = new Set(normalizeLines(prev));
  const nextLines = normalizeLines(next);
  const seen = new Set<string>();
  const added: string[] = [];

  for (const line of nextLines) {
    if (!prevSet.has(line) && !seen.has(line)) {
      seen.add(line);
      added.push(line);
    }
  }

  return {
    baseline: false,
    hash,
    added,
  };
}
