import { defaultLines, type Line } from './timeline';
import type { Project } from './pipeline/content';

export type Script = { episode: string; created: string; model: string; lines: Line[] };
export const openingLimit = 22;
export const closingLimit = 36;

export function localScript(p: Project): Script {
  return {
    episode: p.raw.id,
    created: new Date().toISOString(),
    model: 'character-template',
    lines: defaultLines(p.questions),
  };
}
