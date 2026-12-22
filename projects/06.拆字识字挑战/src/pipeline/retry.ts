import { han } from '../character';
import type { Quality } from '../quality';

export type BatchConfig = {
  quality: Quality;
  theme: string | null;
  offline: boolean;
  final: boolean;
};

export type PriorEntry = { id: string; status: string; dir?: string; signature?: string };
export type BatchHistory = { ids: string[]; config: BatchConfig; entries: PriorEntry[] };

export function sameBatchRun(history: BatchHistory | null, ids: readonly string[], config: BatchConfig) {
  if (!Array.isArray(history?.ids) || !Array.isArray(history.entries)) return false;
  const old = history.config;
  return !!old && old.quality === config.quality && old.theme === config.theme &&
    old.offline === config.offline && old.final === config.final &&
    history.ids.length === ids.length && ids.every((id, i) => id === history.ids[i]);
}

/** A prior success is only a candidate, even under the same command line and list. */
export function retryDirectory(history: BatchHistory | null, batch: string, id: string, signature: string) {
  const previous = history?.entries.find((entry) => entry?.id === id);
  if (!previous?.dir || previous.signature !== signature || !['success', 'reused', 'skipped'].includes(previous.status))
    return null;
  const root = `outputs/${batch}/${id}/`;
  return previous.dir.startsWith(root) && /^v\d{3,}$/.test(previous.dir.slice(root.length))
    ? previous.dir
    : null;
}

/** Failed claims don't reserve their otherwise distinct answers for the rest of the batch. */
export function claimAnswers(used: Set<string>, answers: readonly string[]) {
  const current = new Set<string>();
  for (const raw of answers) {
    const answer = han(raw);
    if (current.has(answer) || used.has(answer)) return answer;
    current.add(answer);
  }
  for (const answer of current) used.add(answer);
  return null;
}
