export type Entry = { pos: string; examples: [string, string]; english: string };
export type Citation = { quote: string; source: string; url: string };
export function validEntry(word: string, e: Entry) {
  return (
    !!e &&
    typeof e.pos === 'string' &&
    e.pos.trim().length > 0 &&
    Array.isArray(e.examples) &&
    e.examples.length === 2 &&
    e.examples.every((v) => typeof v === 'string' && v.trim().length > 0) &&
    typeof e.english === 'string'
  );
}
