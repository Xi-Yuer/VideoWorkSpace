import type { Line } from './timeline';

export type Script = {
  episode: string;
  model: string;
  created: string;
  lines: Line[];
  usage?: { input: number; output: number };
};

export const openingLimit = 22;
export const closingLimit = 36;
