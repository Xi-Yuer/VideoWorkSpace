// The server shuffles eligible candidates first. Keep the draw varied even if the
// model groups all its answers of one length together.
type Item = { word: string; entry: { pos: string } };
const slots = [
  { name: '双字词', count: 2, matches: (x: Item) => [...x.word].length === 2 },
  { name: '三字词', count: 1, matches: (x: Item) => [...x.word].length === 3 },
  { name: '四字成语', count: 2, matches: (x: Item) => [...x.word].length === 4 && x.entry.pos === '成语' },
];

export function drawFive<T extends Item>(items: T[]) {
  const groups = slots.map(slot => items.filter(slot.matches).slice(0, slot.count));
  const missing = slots.flatMap((slot, i) => {
    const n = slot.count - groups[i].length;
    return n ? [n + ' 个' + slot.name] : [];
  });
  const chosen = [groups[0][0], groups[2][0], groups[1][0], groups[0][1], groups[2][1]]
    .filter((x): x is T => !!x);
  const fallback = items.filter(x => !chosen.includes(x));
  return { chosen, missing, available: [...chosen, ...fallback].slice(0, 5) };
}
