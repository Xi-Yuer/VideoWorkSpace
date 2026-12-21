import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  batchEpisodes, blankEpisode, deleteEpisode, hash, history, json, listEpisodes,
  loadEpisode, nextEpisodeId, read, save, saveEpisode, validateEpisode, validId,
} from '../src/pipeline/content';
import { draftEpisode, draftQuestion, draftScript, draftStoryboard } from '../src/providers/idioms';
import { knowledgeFontSize, knowledgeRows } from '../src/components/KnowledgeCard';
import { alternateEpisode, firstEpisode } from './fixtures/alternate-episode';

const firstId = 'idiom-001';
const secondId = 'idiom-002';

test('知识卡按栏目展示，有词才出现近反义；旧题单无需迁移', () => {
  const first = firstEpisode(), second = alternateEpisode();
  const rows = knowledgeRows(first.items[4]);
  assert.deepEqual(rows.map(({ label }) => label), ['释义', '例', '近义', '反义', '典源']);
  assert.equal(rows.find(({ label }) => label === '近义')?.text, '多此一举、弄巧成拙');
  assert.equal(rows.find(({ label }) => label === '反义')?.text, '恰到好处、恰如其分');
  assert.ok(!knowledgeRows({ ...first.items[1], antonyms: [] }).some(({ label }) => label === '反义'));
  assert.deepEqual(knowledgeRows(second.items[0]).map(({ label }) => label), ['释义', '例', '典源']);
  assert.equal(knowledgeRows(second.items[0]).at(-1)!.text, '测试资料');
  assert.ok(!knowledgeRows({ ...second.items[0], source: '出处待核' }).some(({ label }) => label === '出处'));
  assert.ok(knowledgeFontSize(knowledgeRows({
    ...first.items[4], meaning: '例'.repeat(260), example: '例'.repeat(150), source: '例'.repeat(160),
  })) < knowledgeFontSize(rows));
  const edited = structuredClone(first);
  edited.items[4].synonyms = ['多此一举', '多此一举', ''];
  assert.deepEqual(validateEpisode(edited).items[4].synonyms, ['多此一举']);
  edited.items[4].antonyms = ['多此一举'];
  assert.throws(() => validateEpisode(edited), /不能混用/);
});

const inSandbox = (t: TestContext) => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'idiom-content-'));
  const names = ['DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'BUDGET_CNY'] as const;
  const env = names.map(name => process.env[name]);
  process.chdir(dir);
  process.env.DEEPSEEK_API_KEY = 'secret-mock-token';
  process.env.DEEPSEEK_MODEL = 'deepseek-flash';
  process.env.BUDGET_CNY = '100';
  t.after(() => {
    process.chdir(cwd);
    for (const [i, name] of names.entries()) {
      if (env[i] === undefined) delete process.env[name];
      else process.env[name] = env[i];
    }
    rmSync(dir, { recursive: true, force: true });
  });
};

function mockJSON(t: TestContext, get: (body: { messages: { content: string }[] }) => unknown) {
  return t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, 'deepseek-flash');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    const content = JSON.stringify(get(body));
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
}

test('两批离线题单可加载且历史独立', t => {
  const first = firstEpisode(), second = alternateEpisode();
  const pilot = json('content/batches/pilot.json'), pilot2 = json('content/batches/pilot-2.json');
  inSandbox(t);
  saveEpisode(first);
  saveEpisode(second);
  save('content/batches/pilot.json', pilot);
  save('content/batches/pilot-2.json', pilot2);
  assert.deepEqual(batchEpisodes('pilot'), [firstId]);
  assert.deepEqual(batchEpisodes('pilot-2'), [secondId]);
  assert.deepEqual(loadEpisode(firstId), first);
  assert.deepEqual(loadEpisode(secondId), second);
  assert.deepEqual(first.items.map(q => q.idiom), ['鸡飞狗跳', '对牛弹琴', '井底之蛙', '掩耳盗铃', '画蛇添足']);
  assert.deepEqual(second.items.map(q => q.difficulty), ['简单', '简单', '中等', '中等', '挑战']);
  assert.equal(new Set([...first.items, ...second.items].map(q => q.idiom)).size, 10);
  assert.equal(first.review, 'draft');
});

test('保存拒绝半成品、跨期重复和路径穿越，删除只影响题单', t => {
  const first = firstEpisode(), second = alternateEpisode();
  inSandbox(t);
  assert.equal(validId('../x'), false);
  assert.throws(() => loadEpisode('../x'), /期号/);
  assert.throws(() => deleteEpisode('../x'), /期号/);
  assert.throws(() => saveEpisode(blankEpisode('new-episode')), /五题/);
  saveEpisode(first);
  saveEpisode(second);
  assert.deepEqual(saveEpisode(first), first);
  assert.deepEqual(history(firstId), second.items.map(q => ({ idiom: q.idiom, episode: secondId })));
  assert.throws(() => saveEpisode({ ...first, id: 'another' }), /往期|历史/);
  save(`outputs/${firstId}/report.json`, { kept: true });
  assert.deepEqual(json(`outputs/${firstId}/report.json`), { kept: true });
  assert.equal(hash(read(`outputs/${firstId}/report.json`)).length, 64);
  deleteEpisode(firstId);
  assert.equal(existsSync(`outputs/${firstId}/report.json`), true);
  assert.deepEqual(listEpisodes().map(ep => ep.id), [secondId]);
  assert.equal(history().some(row => row.episode === firstId && row.idiom === '鸡飞狗跳'), false);
  assert.equal(saveEpisode(first).items[0].idiom, first.items[0].idiom);
});

test('从最新归档号续编，编号较高的草稿不会抬高起点', t => {
  inSandbox(t);
  const archived = saveEpisode({ ...firstEpisode(), id: 'idiom-007', review: 'archived' });
  const draft = saveEpisode({ ...alternateEpisode(), id: 'idiom-010' });
  assert.equal(nextEpisodeId(), 'idiom-008');
  deleteEpisode(draft.id);
  assert.equal(nextEpisodeId(), 'idiom-008');
  assert.equal(loadEpisode(archived.id).review, 'archived');
});

test('旧批次和预览不占用期号，删除后的成语不再当作已采纳', t => {
  inSandbox(t);
  const first = saveEpisode(firstEpisode());
  const version = `outputs/pilot/${first.id}/v001`;
  save(version + '/episode.json', first);
  save(version + '/manifest.json', { preview: true });
  save(version + '/video.mp4', '预览');
  save('content/batches/pilot.json', { batch_id: 'pilot', episodes: [first.id] });
  deleteEpisode(first.id);

  assert.equal(nextEpisodeId(), first.id);
  assert.equal(history(first.id).some(row => row.idiom === first.items[0].idiom), false);
  const next = saveEpisode({ ...alternateEpisode(), id: first.id });
  assert.equal(loadEpisode(first.id).items[0].idiom, next.items[0].idiom);
  assert.equal(nextEpisodeId(), secondId);
  assert.equal(history().some(row => row.idiom === first.items[0].idiom), false);
  assert.equal(saveEpisode({ ...first, id: 'later-reuse' }).items[0].idiom, first.items[0].idiom);
  assert.ok(existsSync(version + '/video.mp4'));
});

test('验证每题结构、读稿与所有答案间的禁泄关系', () => {
  const ep = firstEpisode();
  const changed = (field: 'hint' | 'clue' | 'narration', value: string) => {
    const next = structuredClone(ep);
    next.items[0][field] = value;
    return next;
  };
  assert.throws(() => validateEpisode({ ...ep, opening: '畫、蛇 添\u200b足。' }), /泄露/);
  assert.throws(() => validateEpisode({ ...ep, opening: '看 jī-fei3-gou3-tiào 的画面。' }), /泄露/);
  assert.throws(() => validateEpisode(changed('hint', '答案是 jǐng dǐ zhī wā。')), /泄露/);
  assert.throws(() => validateEpisode(changed('clue', '对 牛、弹 琴！')), /泄露/);
  assert.throws(() => validateEpisode(changed('narration', '<break time="5s"/>')), /朗读|读稿/);
  assert.throws(() => validateEpisode(changed('narration', '这一题是画蛇添足。')), /泄露/);
  const next = structuredClone(ep);
  next.items[0].pinyin[0] = 'shā';
  assert.throws(() => validateEpisode(next), /拼音/);
  next.items[0] = { ...ep.items[0], imagePrompt: ep.items[1].imagePrompt };
  assert.throws(() => validateEpisode(next), /画面|配图/);
});

test('未保存的成片快照不计入已采纳历史', t => {
  const first = firstEpisode();
  inSandbox(t);
  const version = `outputs/published/${first.id}/v001`;
  save(version + '/episode.json', first);
  save(version + '/manifest.json', { version: 1 });
  save(version + '/video.mp4', '交付文件占位');
  assert.equal(history().some(row => row.episode === first.id && row.idiom === first.items[0].idiom), false);
  assert.equal(saveEpisode({ ...first, id: 'later-edition' }).id, 'later-edition');
});

test('整期出题后单独写开场，以本地期号和设置落地，AI 出处标待核', async t => {
  const first = firstEpisode(), second = alternateEpisode();
  inSandbox(t);
  saveEpisode(first);
  const fetchJSON = mockJSON(t, ({ messages }) => {
    const input = JSON.parse(messages[1].content);
    if (input.keepOpening !== undefined) {
      assert.equal(input.items, undefined);
      assert.doesNotMatch(messages[1].content, /鸡飞狗跳|守株待兔|寓言/);
      assert.match(messages[0].content, /自媒体开场钩子/);
      return { opening: '你真看懂了？', closing: '刚才哪一幅让你卡住了？' };
    }
    assert.match(messages[1].content, /鸡飞狗跳/);
    assert.match(messages[1].content, /寓言/);
    assert.match(messages[0].content, /至少两个可见线索/);
    assert.match(messages[0].content, /不能靠冷僻词/);
    assert.match(messages[0].content, /优先保留原故事的人物关系、关键动作和道具/);
    assert.match(messages[0].content, /证据不足.*不杜撰典故/);
    assert.match(messages[0].content, /synonyms、antonyms/);
    assert.match(messages[0].content, /layers（字符串/);
    assert.match(messages[0].content, /在本次回答内修正/);
    return { ...second, id: 'ignored', review: 'checked', countdownSeconds: 999, items: second.items.map((q, i) => ({
      ...q, id: 'ignored', narration: `${q.idiom}。`, sourceNote: '模型声称已经核实', imageId: 'stale',
      synonyms: i === 0 ? ['坐享其成'] : [], antonyms: i === 0 ? ['自力更生'] : [],
      layers: i === 0 ? { background: '草丛', midground: '人物与木桩', foreground: '锄头' } : q.layers,
      subjects: i === 0 ? ['候在树桩旁的农夫', '从田埂跑来的野兔'] : q.subjects,
      confusable: i === 4 ? [q.idiom, '冒充', '虚张声势（仅外表相似）', ' 鱼目混珠 ', '鱼目混珠'] : q.confusable,
    })) };
  });
  const seed = blankEpisode('mock-period');
  const actual = await draftEpisode(seed, '寓言');
  assert.equal(fetchJSON.mock.callCount(), 2);
  assert.equal(actual.opening, '你真看懂了？');
  assert.equal(actual.closing, '刚才哪一幅让你卡住了？');
  assert.equal(actual.id, seed.id);
  assert.equal(actual.countdownSeconds, seed.countdownSeconds);
  assert.equal(actual.review, 'draft');
  assert.equal(new Set(actual.items.map(q => q.id)).size, 5);
  assert.ok(actual.items.every(q => q.sourceNote.includes('待核') && !q.imageId));
  assert.deepEqual(actual.items[0].synonyms, ['坐享其成']);
  assert.deepEqual(actual.items[0].antonyms, ['自力更生']);
  assert.equal(actual.items[0].layers, '前景：锄头；中景：人物与木桩；远景：草丛');
  assert.equal(actual.items[0].subjects, '候在树桩旁的农夫；从田埂跑来的野兔');
  assert.deepEqual(actual.items[4].confusable, [second.items[4].idiom, '冒充', '虚张声势（仅外表相似）', '鱼目混珠', '鱼目混珠']);
  assert.equal(existsSync('content/episodes/mock-period.json'), false);
});

test('整期只返回部分题目时保留已有结果，不追加请求', async t => {
  const { items: [seed] } = firstEpisode();
  inSandbox(t);
  const fetchJSON = mockJSON(t, () => ({ items: [seed, { idiom: seed.idiom, imagePrompt: seed.imagePrompt }] }));
  const result = await draftEpisode(blankEpisode('partial-period'));
  assert.equal(fetchJSON.mock.callCount(), 1);
  assert.deepEqual(result.items.map(q => q.idiom), [seed.idiom, seed.idiom]);
  assert.deepEqual(result.items[1].pinyin, []);
  assert.equal(result.review, 'draft');
  assert.equal(existsSync('content/episodes/partial-period.json'), false);
});

test('AI 易混项保留为可编辑内容，编辑后保存和手填校验仍有效', async t => {
  const second = alternateEpisode();
  const seed = second.items[0];
  inSandbox(t);
  let confusable: unknown = [seed.idiom, '碰运气', null];
  const request = mockJSON(t, () => ({ ...seed, confusable }));
  const base = blankEpisode('confusable-test');
  const generated = await draftQuestion(base, 0, seed.idiom);
  assert.deepEqual(generated.confusable, [seed.idiom, '碰运气']);
  const saved = saveEpisode({ ...second, id: base.id, items: [{ ...generated, confusable: [] }, ...second.items.slice(1)] });
  assert.deepEqual(loadEpisode(saved.id).items[0].confusable, []);
  const edited = structuredClone(saved);
  edited.items[0].confusable = [seed.idiom];
  assert.throws(() => validateEpisode(edited), /易混项应为不同于答案/);

  confusable = '坐享其成、缘木求鱼；坐享其成';
  assert.deepEqual((await draftQuestion(saved, 0, seed.idiom)).confusable, ['坐享其成', '缘木求鱼', '坐享其成']);
  confusable = undefined;
  assert.deepEqual((await draftQuestion(saved, 0, seed.idiom)).confusable, []);
  assert.equal(request.mock.callCount(), 3);
});

test('单题生成兼容画面层次数组和中文分层字段，缺层保留已有内容', async t => {
  const { items: [seed] } = alternateEpisode();
  inSandbox(t);
  let layers: unknown = ['远景：草丛', '前景：锄头', '中景：木桩'];
  const fetchJSON = mockJSON(t, () => ({
    ...seed, layers, ...(!layers && { foreground: '锄头', midground: '木桩', background: '草丛' }),
  }));
  const base = blankEpisode('layer-test');
  const expected = '前景：锄头；中景：木桩；远景：草丛';
  assert.equal((await draftQuestion(base, 0)).layers, expected);
  layers = { 近景: '锄头', 中景: '木桩', 背景: '草丛' };
  assert.equal((await draftQuestion(base, 0, seed.idiom)).layers, expected);
  layers = ['锄头', '木桩', '草丛'];
  assert.equal((await draftQuestion(base, 0)).layers, expected);
  layers = undefined;
  assert.equal((await draftQuestion(base, 0)).layers, expected);
  layers = { 前景: '锄头', 中景: '木桩' };
  assert.equal((await draftQuestion(base, 0)).layers, '前景：锄头；中景：木桩');
  assert.equal(fetchJSON.mock.callCount(), 5);
});

test('单题生成将结构化分镜转为文字，缺项和泄题线索留给编辑修正', async t => {
  const { items: [seed] } = alternateEpisode();
  inSandbox(t);
  const storyboard = {
    subjects: { 人物: ['农夫'], 动物: { 野兔: '耳朵竖起' }, 道具: ['锄头', '木桩'], 其他: null },
    actions: { 农夫: '放下锄头，望向木桩' },
    setting: ['初春的古代农田', '田埂旁有矮草'],
    layers: { 前景: ['碎石', '锄头'], 中景: '人物与木桩', 远景: '草丛' },
    clue: ['农具闲置', '视线落在断木上'],
    imagePrompt: ['古代农夫靠在断木旁', '野兔从远处田埂跑来'],
  };
  let response = { ...seed, ...storyboard } as Record<string, unknown>;
  const fetchJSON = mockJSON(t, () => response);
  const base = blankEpisode('storyboard-test');
  const question = await draftQuestion(base, 0, seed.idiom);
  assert.equal(question.subjects, '人物：农夫；动物：野兔：耳朵竖起；道具：锄头；木桩');
  assert.equal(question.actions, '农夫：放下锄头，望向木桩');
  assert.equal(question.setting, '初春的古代农田；田埂旁有矮草');
  assert.equal(question.layers, '前景：碎石；锄头；中景：人物与木桩；远景：草丛');
  assert.equal(question.clue, '农具闲置；视线落在断木上');
  assert.equal(question.imagePrompt, '古代农夫靠在断木旁；野兔从远处田埂跑来');

  response = { ...response, subjects: 7 };
  assert.equal((await draftQuestion(base, 0)).subjects, '');
  response = { ...response, subjects: { 动物: [] } };
  assert.equal((await draftQuestion(base, 0)).subjects, '');
  response = { ...seed, ...storyboard, clue: [seed.idiom] };
  assert.equal((await draftQuestion(base, 0)).clue, seed.idiom);
  assert.equal(fetchJSON.mock.callCount(), 4);
});

test('AI 收到排除清单和口播规则，偏离规则的结果仍一次返回草稿', async t => {
  const first = firstEpisode(), second = alternateEpisode();
  inSandbox(t);
  let response = first.items[0];
  const request = mockJSON(t, ({ messages }) => {
    assert.match(messages[0].content, /最多 24 字/);
    const input = JSON.parse(messages[1].content);
    if (!input.idiom) assert.ok(input.excluded.includes(first.items[0].idiom));
    return response;
  });
  assert.equal((await draftQuestion(blankEpisode('adult-quiz'), 0)).idiom, first.items[0].idiom);
  assert.equal((await draftQuestion(blankEpisode('manual-quiz'), 0, response.idiom)).idiom, response.idiom);
  response = { ...second.items[0], shortMeaning: '这句过长的口播逐一交代人物来历、故事细节、前因后果以及几个不同的使用场景。' };
  assert.equal((await draftQuestion(blankEpisode('short-voice'), 0)).shortMeaning, response.shortMeaning);
  response = { ...second.items[0], narration: '守株待兔，典出韩非子五蠹。' };
  assert.equal((await draftQuestion(blankEpisode('idiom-voice'), 0)).narration, response.narration);
  assert.equal(request.mock.callCount(), 4);
});

test('单题换题排除当前答案，手填保留指定答案和题号', async t => {
  const first = firstEpisode(), second = alternateEpisode();
  inSandbox(t);
  const fetchJSON = mockJSON(t, () => ({ ...second.items[0], narration: `${second.items[0].idiom}。` }));
  const replaced = await draftQuestion(first, 0);
  assert.equal(replaced.id, first.items[0].id);
  assert.equal(replaced.idiom, second.items[0].idiom);
  assert.equal((await draftQuestion(first, 0, '守株待兔')).idiom, '守株待兔');
  assert.equal((await draftQuestion(first, 0, '骑虎难下')).idiom, '骑虎难下');
  assert.equal((await draftQuestion(first, 1, first.items[0].idiom)).idiom, first.items[0].idiom);
  assert.equal(fetchJSON.mock.callCount(), 4);
});

test('典故分镜改写只返回画面与线索，不换题，也不改已核出处或释义', async t => {
  const episode = alternateEpisode();
  const index = 2;
  const current = episode.items[index];
  current.source = '《吕氏春秋·察今》';
  inSandbox(t);
  const scene = {
    clue: '船已经往前，人还盯着船边的刻痕。',
    subjects: '乘船人、剑、船沿',
    actions: '剑落入水中，乘船人拿小刀在船沿刻记号。',
    setting: '江面上仍向前划行的木船',
    layers: ['水面下沉的剑', '乘船人弯身刻记号', '木船驶过后拖出的水纹'],
    imagePrompt: '长剑刚沉入水中，木船仍向前驶。船上的人俯身用小刀在船沿刻记号，船后拖着水纹。',
    requiredElements: ['水中下沉的剑', '驶动中的船', '船沿正在刻下的记号'],
    excludedElements: ['伸手捞剑'],
    hint: '留意小刀刻在什么地方。',
  };
  let response: Record<string, unknown> = scene;
  const request = mockJSON(t, ({ messages }) => {
    assert.match(messages[0].content, /不把现代释义机械改写成画面/);
    assert.match(messages[0].content, /"requiredElements":\[\],"excludedElements":\[\]/);
    assert.match(messages[0].content, /在本次回答内修正/);
    const input = JSON.parse(messages[1].content);
    assert.equal(input.idiom, current.idiom);
    assert.equal(input.source, current.source);
    assert.equal(input.previous.imagePrompt, current.imagePrompt);
    return response;
  });
  const rewrite = await draftStoryboard(episode, index);
  assert.equal(rewrite.imagePrompt, scene.imagePrompt);
  assert.equal(rewrite.hint, scene.hint);
  assert.equal(rewrite.layers, '前景：水面下沉的剑；中景：乘船人弯身刻记号；远景：木船驶过后拖出的水纹');
  assert.deepEqual(['idiom', 'source', 'meaning', 'pinyin', 'narration'].filter(key=>Object.hasOwn(rewrite, key)), []);

  response = { ...scene, source: '不应覆盖出处' };
  assert.equal(Object.hasOwn(await draftStoryboard(episode, index), 'source'), false);
  response = { ...scene, imagePrompt: `在船沿画出「${current.idiom}」四字。` };
  assert.equal((await draftStoryboard(episode, index)).imagePrompt, response.imagePrompt);
  response = { ...scene, imagePrompt: episode.items[0].imagePrompt };
  assert.equal((await draftStoryboard(episode, index)).imagePrompt, response.imagePrompt);
  response = { subjects: scene.subjects };
  const partial = await draftStoryboard(episode, index);
  assert.equal(partial.subjects, scene.subjects);
  assert.equal(partial.imagePrompt, current.imagePrompt);
  assert.equal(request.mock.callCount(), 5);
});

test('改稿只合并目标字段，拒绝提示泄露和额外返回字段', async t => {
  const first = firstEpisode();
  inSandbox(t);
  let answer: unknown = { text: '想想画面里谁先被惊动。' };
  const request = mockJSON(t, body => typeof answer === 'function' ? answer(body) : answer);
  const field = `q:${first.items[0].id}:hint`;
  const result = await draftScript(first, field);
  assert.deepEqual(result, { items: [{ ...first.items[0], hint: '想想画面里谁先被惊动。' }, ...first.items.slice(1)] });
  answer = (body: { messages: { content: string }[] }) => {
    const input = JSON.parse(body.messages[1].content);
    if (input.keepOpening !== undefined) {
      assert.equal(input.items, undefined);
      assert.doesNotMatch(body.messages[1].content, /鸡飞狗跳|画蛇添足/);
      return { opening: '你真看懂了？', closing: '刚才哪一幅让你卡住了？' };
    }
    return { items: first.items.map(({ id, narration, hint, shortMeaning }) => ({ id, narration, hint, shortMeaning })).reverse() };
  };
  const whole = await draftScript(first);
  assert.equal(whole.opening, '你真看懂了？');
  assert.ok(whole.closing && whole.items?.length === 5);
  assert.deepEqual(whole.items.map(q => q.id), first.items.map(q => q.id));
  answer = { text: '比喻白忙一场。' };
  const meaning = await draftScript(first, `q:${first.items[0].id}:shortMeaning`);
  assert.equal(meaning.items?.[0].shortMeaning, '比喻白忙一场。');
  answer = { text: '鸡飞狗跳，书证见痛史第十三回。' };
  await assert.rejects(draftScript(first, `q:${first.items[0].id}:narration`), /只读本题四字成语/);
  answer = { text: '看画、蛇、添、足。' };
  await assert.rejects(draftScript(first, field), /泄露/);
  answer = { text: '只看动作。', opening: '不该改动' };
  await assert.rejects(draftScript(first, field), /字段/);
  assert.equal(request.mock.callCount(), 7);
});

test('模型响应错误不携带正文或凭据且无重试', async t => {
  inSandbox(t);
  const fetchError = t.mock.method(globalThis, 'fetch', async () => new Response('secret-mock-token', { status: 429 }));
  await assert.rejects(draftEpisode(blankEpisode('error-episode')), (e: Error) =>
    /429/.test(e.message) && !/secret-mock-token/.test(e.message));
  assert.equal(fetchError.mock.callCount(), 1);
});

test('预算不足时不发送，已发送的操作按唯一键预留', async t => {
  const first = firstEpisode(), second = alternateEpisode();
  inSandbox(t);
  const outbound = mockJSON(t, () => ({ ...second.items[0], narration: `${second.items[0].idiom}。` }));
  process.env.BUDGET_CNY = '0';
  await assert.rejects(draftQuestion(first, 0), /预算/);
  assert.equal(outbound.mock.callCount(), 0);
  process.env.BUDGET_CNY = '100';
  await draftQuestion(first, 0);
  await draftQuestion(first, 0);
  const cost = json<{ reserved: number; reservations: Record<string, number> }>('local/spend.json');
  assert.ok(cost.reserved > 0);
  assert.equal(Object.keys(cost.reservations).length, 2);
  assert.equal(outbound.mock.callCount(), 2);
});
