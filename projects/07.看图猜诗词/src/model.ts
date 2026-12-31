export const styles = [
  '东方电影质感，写实古装，自然光与空气透视',
  '新中式水墨，宣纸渗墨，疏密留白',
  '国风工笔重彩，精细勾线，矿物色',
  '青绿山水，石青石绿，层峦叠嶂',
  '国风绘本，温暖柔和，手绘肌理',
  '古典写意厚涂，光影与笔触',
];
export const positions = ['下方居中', '上方居中', '中部偏下', '左右竖排'];
export function blank(i: number) {
  return {
    id: 'q' + (i + 1),
    first: '',
    second: '',
    title: '',
    author: '',
    dynasty: '',
    full: '',
    source: '',
    context: '',
    story: '',
    scene: '',
    avoid: '',
    explain: '',
    reason: '',
    tags: '',
    difficulty: i < 2 ? '简单' : i < 4 ? '中等' : '挑战',
    hints: [] as number[],
    progressive: i === 2 || i === 3,
    seconds: [4, 4, 5, 5, 6][i] || 5,
    layout: positions[0],
    offset: 0,
    size: 90,
    gap: 12,
    spacing: 24,
    color: '#fff7df',
    shade: 48,
    zoom: 100,
    x: 50,
    y: 50,
    image: '',
    imageOK: false,
    imageLocked: false,
    locked: false,
    reading: '',
    voiceTake: 0,
  };
}
export type Question = ReturnType<typeof blank>;
export const defaultTitle = (number: string) => '看图猜诗词 · 第' + number + '期';
export function fresh(id: string) {
  return {
    id,
    number: id.slice(7),
    title: defaultTitle(id.slice(7)),
    audience: '大众及亲子',
    topic: '',
    review: 'draft',
    reviewNote: '',
    revision: 0,
    items: Array.from({ length: 5 }, (_, i) => blank(i)),
    style: styles[0],
    openingTake: 0,
    closingTake: 0,
    opening: '看图猜诗词，你能猜对几道？',
    closing: '你在哪一题停下来的？',
    blog: '小山芝士',
    logo: 'brand/xiaoshan-zhishi.png',
    logoWidth: 132,
    logoX: 32,
    logoY: 48,
    opacity: 100,
    credit: false,
    explanation: false,
    tick: 15,
    volume: 95,
    cover: 0,
    limit: 5,
    skip: [] as string[],
    avoidRecent: true,
  };
}
export type Episode = ReturnType<typeof fresh>;
export const norm = (s: string) => s.normalize('NFKC').replace(/[^\p{Script=Han}]/gu, '');
export const lines = (q: Question) => [norm(q.first), norm(q.second)].filter(Boolean);
export const verse = (q: Question) => lines(q).join('，');
export const workKey = (q: Question) => norm(q.author) + '·' + norm(q.title);
export const chars = (q: Question) => [...lines(q).join('')];
export function valid(q: Question) {
  return (
    [5, 7].includes([...q.first].length) &&
    q.first === norm(q.first) &&
    (!q.second ||
      (norm(q.second) === q.second && [...q.second].length === [...q.first].length && q.first !== q.second))
  );
}
export function hintPositions(q: Question, i: number) {
  const n = chars(q).length;
  const validHints = [...new Set(q.hints.filter((x) => Number.isInteger(x) && x >= 0 && x < n))];
  return (validHints.length ? validHints : [0, n - 1]).slice(0, i === 4 ? 1 : 2);
}
export const negative = '题字、诗文、书法、印章、水印、拼音、可读文字、现代物件、拼贴、多余肢体';
export function prompt(e: Episode, q: Question) {
  return [
    '9:16 全屏竖构图，' + e.style,
    '仅作语境参考，任何文字都不得画入图中。' +
      q.dynasty +
      q.author +
      '《' +
      q.title +
      '》' +
      (q.full || verse(q)),
    '本幕聚焦「' + verse(q) + '」',
    q.context,
    q.story,
    q.scene.trim() || '根据本幕诗句中的景物、人物与动作构图，突出最能辨认诗意的具体线索。',
    '用一幕讲清动作与因果，符合时代。顶部留品牌空间，' +
      q.layout +
      '留低对比区域放后期文字，避开人物面部与核心线索。',
  ]
    .filter(Boolean)
    .join('\n');
}
export function take(e: Episode, i: number) {
  return i === 0 ? e.openingTake : i === e.items.length + 1 ? e.closingTake : e.items[i - 1].voiceTake;
}
export function script(e: Episode) {
  return [
    e.opening,
    ...e.items.map((q) =>
      [
        q.reading || verse(q),
        e.credit ? q.dynasty + '，' + q.author + '，《' + q.title + '》' : '',
        e.explanation ? q.explain : '',
      ]
        .filter(Boolean)
        .join('。'),
    ),
    e.closing,
  ];
}
export function check(e: Episode, final = false) {
  if (
    !e.title.trim() ||
    !e.opening.trim() ||
    !e.closing.trim() ||
    e.closing.length > 42 ||
    e.blog.length > 18
  )
    throw Error('请补全标题与首尾台词，收尾最多42字，博客名最多18字');
  const seen = new Set<string>();
  e.items.forEach((q, i) => {
    const fail = (why: string) => {
      throw Error('第' + (i + 1) + '题：' + why);
    };
    if (!valid(q) || ![q.author, q.title, q.dynasty].every((s) => s.trim()))
      fail('请填写五言或七言原句、诗名及署名');
    if ([...q.title].length > 24 || [...(q.author + q.dynasty)].length > 20)
      fail('长题名或署名超出版式，请核对');
    if (
      !q.hints.length ||
      new Set(q.hints).size !== q.hints.length ||
      q.hints.some((x) => !Number.isInteger(x) || x < 0 || x >= chars(q).length) ||
      q.hints.length > 2
    )
      fail('请选择一至两个有效提示字');
    for (const line of lines(q)) {
      if (seen.has(line)) fail('本期诗句重复');
      seen.add(line);
      if (norm(e.opening).includes(line)) fail('开场泄题');
    }
    if (e.explanation && !q.explain.trim()) fail('缺少诗意解读');
    if (
      final &&
      (!q.image ||
        !q.imageOK ||
        !q.source.trim() ||
        /待核|不详/.test(q.source) ||
        !norm(q.full).includes(lines(q).join('')))
    )
      fail('请核对原诗顺序、版本出处及题图');
  });
  if (final && (!e.reviewNote.trim() || e.review !== 'checked')) throw Error('请完成内容审核并记录依据');
}
