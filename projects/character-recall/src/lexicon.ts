export type Entry = { pos: string; examples: [string, string]; english: string };
export type Citation = { quote: string; source: string; url: string };
export function validEntry(word: string, e: Entry) {
  return (
    !!e &&
    typeof e.pos === 'string' &&
    /^(?:成语|(?:名|动|形容|副|数量|量|代|连|介|拟声|叹)词(兼(名|动|形容|副)词)?)$/.test(e.pos) &&
    Array.isArray(e.examples) &&
    e.examples.length === 2 &&
    e.examples.every(
      (v, i) =>
        typeof v === 'string' &&
        v.includes(word) &&
        v !== word &&
        [...v].length <= (i ? 19 : 9) &&
        /^[\p{Script=Han}，。；、！？“”]+$/u.test(v),
    ) &&
    e.examples[0] !== e.examples[1] &&
    typeof e.english === 'string' &&
    /^[a-zA-Z][A-Za-z ;,'-]{0,31}$/.test(e.english)
  );
}
