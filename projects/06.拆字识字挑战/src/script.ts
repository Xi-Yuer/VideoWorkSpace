import { defaultLines, type Line } from './timeline';
import type { Project } from './pipeline/content';

export type Script = { episode: string; created: string; model: string; lines: Line[] };
export const openingLimit = 22;
export const closingLimit = 36;

/** Keep the stored wording as written. Length, punctuation, and content are requested in the generation prompt. */
export function hostLine(value: unknown, kind: 'opening' | 'closing') {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return undefined;
  if (typeof value !== 'string') throw Error(`${kind === 'opening' ? '开场白' : '结束语'}须为文字`);
  return value.trim();
}

export function hostLines(questions: Project['questions'], opening?: string, closing?: string): Line[] {
  return [
    ...(opening?.trim() ? [{ kind: 'opening' as const, text: opening.trim() }] : []),
    ...defaultLines(questions),
    ...(closing?.trim() ? [{ kind: 'closing' as const, text: closing.trim() }] : []),
  ];
}

export function localScript(p: Project): Script {
  return {
    episode: p.raw.id,
    created: new Date().toISOString(),
    model: 'character-template',
    lines: hostLines(p.questions, p.raw.opening, p.raw.closing),
  };
}
