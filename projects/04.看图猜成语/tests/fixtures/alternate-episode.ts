import { difficulties, validateEpisode } from '../../src/pipeline/content';

// Editors can modify or delete production drafts without changing test inputs.
type Row = readonly [string, string, string, string, string];

export function alternateEpisode() {
  return episodeFixture('idiom-002', [
    ['守株待兔', 'shǒu zhū dài tù', '只等侥幸的收获，不肯主动努力。', '田边的人放下锄头，在断木旁等野兔。', '坐享其成'],
    ['闻鸡起舞', 'wén jī qǐ wǔ', '形容奋发有为，勤练不辍。', '天刚亮，公鸡啼叫，院中人拔剑操练。', '发愤图强'],
    ['刻舟求剑', 'kè zhōu qiú jiàn', '比喻不懂情况已变，仍按旧办法做事。', '船仍在前行，人用刀在船沿刻记号，宝剑沉入水中。', '胶柱鼓瑟'],
    ['杯弓蛇影', 'bēi gōng shé yǐng', '比喻疑神疑鬼，自己吓自己。', '墙上悬弓，桌上酒杯映出弯影，客人惊得抬手。', '草木皆兵'],
    ['滥竽充数', 'làn yú chōng shù', '比喻没有本领却混在行家中间。', '乐师齐吹竹管，一人斜眼模仿同伴，嘴没有碰到吹口。', '鱼目混珠'],
  ]);
}

export function firstEpisode() {
  return episodeFixture('idiom-001', [
    ['鸡飞狗跳', 'jī fēi gǒu tiào', '形容场面乱成一团。', '院中鸡扑翅，狗惊得四爪腾空。', '鸡犬不宁'],
    ['对牛弹琴', 'duì niú tán qín', '比喻不看对象，白费功夫。', '古人抚琴，面前黄牛低头吃草。', '白费口舌'],
    ['井底之蛙', 'jǐng dǐ zhī wā', '比喻眼界狭窄，见识不广。', '圆井深处，一只青蛙仰望井口。', '坐井观天'],
    ['掩耳盗铃', 'yǎn ěr dào líng', '比喻以自欺的办法掩盖问题。', '小偷捂着一只耳朵，伸手够门边的铃。', '自欺欺人'],
    ['画蛇添足', 'huà shé tiān zú', '比喻多此一举，反把好事做坏。', '石板上有画好的长蛇，有人执笔添脚。', '弄巧成拙'],
  ]);
}

function episodeFixture(id: string, rows: readonly Row[]) {
  return validateEpisode({
    id, title: '测试题单', audience: '成年人', theme: id === 'idiom-001' ? 'ink-paper' : 'dark-scroll',
    review: 'draft', opening: '看看这几幅图。', closing: '你猜对了几个？', caption: '五道不同的谜面。',
    countdownSeconds: 3, readMeaning: true, useHints: true,
    items: rows.map(([idiom, pinyin, meaning, clue, confusable], index) => ({
      id: `q${index + 1}`, idiom, pinyin: pinyin.split(' '), difficulty: difficulties[index],
      shortMeaning: meaning, meaning, clue, imagePrompt: clue, narration: `${idiom}。`,
      example: `这道练习用来理解「${idiom}」的含义。`,
      source: '典源候选：测试资料', sourceNote: '待核：此数据仅用于测试。',
      subjects: '该题的主要人物', actions: '突出关键动作', setting: '场景随谜面变化',
      layers: '前景为道具，中景呈现动作，远景为环境。', requiredElements: ['关键动作'],
      excludedElements: ['文字标记'], confusable: [confusable], hint: '留意最重要的动作。',
      ...(idiom === '画蛇添足' ? {
        synonyms: ['多此一举', '弄巧成拙'], antonyms: ['恰到好处', '恰如其分'],
      } : {}),
    })),
  });
}
