export const layouts = {
  lr: { label: '左右', count: 2 },
  tb: { label: '上下', count: 2 },
  lr3: { label: '左中右', count: 3 },
  tb3: { label: '上中下', count: 3 },
  'top-two': { label: '上二下一', count: 3 },
  'bottom-two': { label: '上一下二', count: 3 },
} as const;
export type Layout = keyof typeof layouts;
export type Character = {
  answer: string;
  parts: string[];
  layout: Layout;
  pinyin: string;
  meaning: string;
  words?: string[];
  source: string;
};

export const meaningLimit = 36;
export const pendingSource = 'AI 生成，待核字形、读音、释义和组词（常用度、所取字音与义项）';
export const sampleSource = '栏目自拟示例，待核';
export const questionCount = 5;

export function han(value: unknown): string {
  if (typeof value !== 'string') throw Error('请输入一个汉字或汉字部件');
  const clean = value.trim().normalize('NFKC');
  if (!/^\p{Script=Han}$/u.test(clean)) throw Error('请输入一个汉字或汉字部件');
  return clean;
}

export function text(value: unknown, limit: number, label: string) {
  if (typeof value !== 'string') throw Error(`请输入${label}`);
  const clean = value.trim().normalize('NFC');
  if (!clean || [...clean].length > limit || /[\p{C}\p{Zl}\p{Zp}]/u.test(clean))
    throw Error(`${label}须为 1 至 ${limit} 个字符，不能换行`);
  return clean;
}

export function characterWords(value: unknown, answer: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 2) throw Error('组词请填写一至两个二字词，或留空');
  if (value.length === 0) return undefined;
  const words = Array.from(value, (entry: unknown) => {
    const word = typeof entry === 'string' ? entry.trim().normalize('NFKC') : '';
    if (!/^\p{Unified_Ideograph}{2}$/u.test(word)) throw Error('组词须为二字汉语词');
    if (!word.includes(answer)) throw Error('组词必须含答案字');
    return word;
  });
  if (new Set(words).size !== words.length) throw Error('组词不能重复');
  return words;
}

export function character(raw: unknown): Character {
  if (!raw || typeof raw !== 'object') throw Error('题目格式不正确');
  const row = raw as Record<string, unknown>;
  const answer = han(row.answer);
  if (!/^\p{Unified_Ideograph}$/u.test(answer)) throw Error('答案须为单个完整汉字');
  if (typeof row.layout !== 'string' || !Object.hasOwn(layouts, row.layout))
    throw Error('请选择支持的部件结构');
  const layout = row.layout as Layout;
  if (!Array.isArray(row.parts) || row.parts.length !== layouts[layout].count)
    throw Error(`${layouts[layout].label}结构需要 ${layouts[layout].count} 个部件`);
  const parts = row.parts.map(han);
  if (parts.includes(answer)) throw Error('部件不能和完整答案相同');
  const pinyin = text(row.pinyin, 10, '拼音').toLowerCase();
  if (!/^[a-züêāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿ]+$/u.test(pinyin))
    throw Error('请填写单个拼音音节，如 míng');
  const meaning = text(row.meaning, meaningLimit, '释义');
  if (!/\p{Script=Han}/u.test(meaning) || meaning === answer) throw Error('请填写简短的中文释义');
  const words = characterWords(row.words, answer);
  return { answer, parts, layout, pinyin, meaning, ...(words ? { words } : {}), source: text(row.source, 120, '出处或待核说明') };
}

export function clue(item: Character) {
  return `${item.layout}:${item.parts.join('')}`;
}
