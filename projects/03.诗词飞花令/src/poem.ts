/** Fixed set size for each episode — short enough for vertical completion. */
export const questionCount = 5;
export const allSlots = () => Array.from({ length: questionCount }, (_, i) => i);

export type Item = {
  id: string;
  poem: string;
  author: string;
  dynasty: string;
  first: string;
  second: string;
  source: string;
  readingNote?: string;
  /** true = show 下句, ask for 上句; false/omit = show 上句, ask for 下句 */
  reverse?: boolean;
};
export const isReverse = (q: Item) => q.reverse === true;
export const visible = (q: Item) => (isReverse(q) ? q.second : q.first);
export const hidden = (q: Item) => (isReverse(q) ? q.first : q.second);
export const han = (s: string) => s.replace(/[^\p{Script=Han}]/gu, '');
export function leaks(text: string, items: Item[]) {
  return items.some((q) => hidden(q) && han(text).includes(hidden(q)));
}
export function validatePair(q: Item, i: number, topic: string) {
  if (typeof q.first !== 'string' || typeof q.second !== 'string')
    throw Error('第' + (i + 1) + '题需要等长五言或七言');
  const first = han(q.first),
    second = han(q.second);
  const verse = /^(?:\p{Script=Han}{5}|\p{Script=Han}{7})$/u;
  // Count Han only so pasted commas, stops and spaces do not fail the check.
  if (!verse.test(first) || !verse.test(second) || first.length !== second.length || first === second)
    throw Error('第' + (i + 1) + '题需要等长五言或七言');
  if (!han(visible(q)).includes(topic))
    throw Error('第' + (i + 1) + '题' + (isReverse(q) ? '下' : '上') + '句缺少令字「' + topic + '」');
  if (
    !/^[\p{Script=Han}·（）一二三四五六七八九十]{1,24}$/u.test(q.poem) ||
    !/^\p{Script=Han}{1,8}$/u.test(q.author) ||
    !/^\p{Script=Han}{1,4}$/u.test(q.dynasty) ||
    ![q.poem, q.author, q.dynasty, q.source].every((v) => typeof v === 'string' && v.trim())
  )
    throw Error('第' + (i + 1) + '题请核对题名（最多24字）、作者、朝代与出处');
}
// Only this projection crosses the boundary to the video renderer.
export function projectQuestion(q: Item, i: number, topic: string, items: Item[]) {
  const line = han(visible(q));
  const answer = han(hidden(q));
  const credit = '《' + q.poem + '》  ' + q.dynasty + ' · ' + q.author;
  const positions = [...line].flatMap((c, k) => (c === topic ? [k] : []));
  let seed = 0;
  for (const c of line + topic + i) seed = (Math.imul(seed, 31) + c.codePointAt(0)!) >>> 0;
  return {
    line,
    answer,
    topic,
    seed,
    anchor: positions[seed % positions.length],
    reverse: isReverse(q),
    credit: leaks(credit, items) ? '' : credit,
  };
}
