import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { inherited } from '../src/environment';
import { archiveArt, cliArtwork, generateArt, resolveArtFile, selectedArt } from '../src/pipeline/art';
import { hash, loadEpisode, save, saveEpisode } from '../src/pipeline/content';
import { models } from '../src/providers/cloud';
import { buildLines, coverFrame, type Movie } from '../src/timeline';
import { composeArt, places, styles } from '../src/web/art-idea';
import { applyHost, matchingHost, type HostDraft } from '../src/web/host';
import { dispatch, state } from '../src/web/session';
import { BackgroundPicker, type Backgrounds } from '../src/web/BackgroundPicker';
import { ContentReview } from '../src/web/ContentReview';
import { ModelSettings } from '../src/web/ModelSettings';
import { alternateEpisode, firstEpisode } from './fixtures/alternate-episode';

function sandbox(t: TestContext) {
  const root = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'idiom-workbench-'));
  const previous = { ...process.env };
  const shell = [...inherited];
  inherited.clear();
  process.chdir(dir);
  t.after(() => {
    process.chdir(root);
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
    inherited.clear();
    shell.forEach(key => inherited.add(key));
    rmSync(dir, { recursive: true, force: true });
  });
  symlinkSync(join(root, 'themes'), 'themes', 'dir');
  symlinkSync(join(root, 'src'), 'src', 'dir');
  mkdirSync('content');
  symlinkSync(join(root, 'content/styles'), 'content/styles', 'dir');
  mkdirSync('public');
  symlinkSync(join(root, 'public/fixtures'), 'public/fixtures', 'dir');
  symlinkSync(join(root, 'public/brand'), 'public/brand', 'dir');
  return dir;
}

const sharedArtTool = new URL('../../../tools/shared-art.cjs', import.meta.url);
test('工作区直接列出各栏目历史 AI 底图；复用、移出与新背景跨栏目生效',
  { skip: !existsSync(sharedArtTool) }, async t => {
    const root = realpathSync(sandbox(t));
    mkdirSync('tools');
    writeFileSync('tools/new_series.py', '');
    copyFileSync(sharedArtTool, 'tools/shared-art.cjs');
    writeFileSync('.env', 'IMAGE_PROVIDER=volcengine\nARK_IMAGE_MODEL=fixture-image-model\n');
    const theme = 'dark-scroll';
    const original = 'projects/03.诗词飞花令';
    const idiom = 'projects/04.看图猜成语';
    const old = 'abcdef0123456789', other = '0123456789abcdef', local = '1234567890abcdef';
    const item = (id: string, style: string) => ({
      id, file: id + '.png', provider: id === local ? 'local' : 'volcengine',
      prompt: `测试提示词 ${style}`, model: 'fixture-image-model', theme: style,
      created: '2026-01-01T00:00:00.000Z',
    });
    const legacy = `${original}/local/art/library`;
    mkdirSync(legacy, { recursive: true });
    const images = [item(old, theme), item(other, 'ink-paper'), item(local, theme)];
    for (const entry of images) copyFileSync(`themes/${entry.theme}/preview.png`, `${legacy}/${entry.file}`);
    save(`${legacy}/manifest.json`, { theme: 'library', selected: null, prompt: '', items: images });
    mkdirSync(`${idiom}/outputs/pilot/idiom-001/v001`, { recursive: true });
    writeFileSync(`${idiom}/outputs/pilot/idiom-001/v001/cover.jpg`, '这不是底图');
    symlinkSync(join(root, 'themes'), `${idiom}/themes`, 'dir');
    process.chdir(join(root, idiom));
    const req = { id: 'idiom-001', theme };
    const board: Backgrounds = await dispatch('backgrounds', req);
    assert.equal(board.selected, null);
    assert.deepEqual(board.library.map(entry => entry.id).sort(), [other, old]);
    const html = renderToStaticMarkup(createElement(BackgroundPicker, {
      theme, data: board, local: false, prompt: board.prompt, setPrompt: () => {}, act: () => {},
    }));
    for (const entry of board.library) {
      assert.ok(html.includes(entry.url));
      assert.ok(resolveArtFile('workspace-gallery', entry.file).startsWith(join(root, legacy)));
    }
    assert.doesNotMatch(html, /cover\.jpg|illustration-/);
    assert.equal(resolveArtFile('workspace-gallery', '../.env'), '');

    // Same-model, same-prompt generation uses the gallery without credentials or budget.
    const reused = await generateArt(req.id, theme, images[0].prompt);
    assert.equal(reused.reused, true);
    assert.equal(reused.selected, old);
    const shared = join(root, 'local/shared-art', old + '.png');
    assert.equal(selectedArt(req.id, theme)?.path, shared);
    assert.equal(cliArtwork('another', theme).selected, null);
    assert.equal(existsSync(`local/art/${req.id}/${old}.png`), false);
    rmSync(join(root, legacy), { recursive: true });
    assert.equal(resolveArtFile('workspace-gallery', old + '.png'), shared);
    await dispatch('background', { ...req, action: 'delete', picture: old });
    assert.equal(selectedArt(req.id, theme), null);
    assert.ok(existsSync(shared));

    const fresh = 'aaaaaaaaaaaaaaaa';
    archiveArt(req.id, theme, {
      path: '.cache/image.png', provider: 'volcengine', model: 'fixture-image-model', text: '另一张测试底图', key: fresh,
    }, join(root, 'themes', theme, 'preview.png'));
    process.chdir(join(root, original));
    symlinkSync(join(root, 'themes'), 'themes', 'dir');
    const poetryArtPath = new URL('../../03.诗词飞花令/src/pipeline/art.ts', import.meta.url);
    const poetry = existsSync(poetryArtPath) ? await import(poetryArtPath.href) : null;
    if (poetry) {
      const current = poetry.artPublic('poem-001', poetry.loadArt('poem-001', theme));
      assert.deepEqual(current.library.map((entry: {id: string}) => entry.id).sort(), [fresh, old]);
      assert.equal(poetry.reuseArt('poem-001', theme, fresh).selected, fresh);
      assert.equal(poetry.selectedArt('poem-001', theme).path, join(root, 'local/shared-art', fresh + '.png'));
    }
  });

test('内容审核需处理待核出处并保存人工依据，题图核验独立', async t => {
  sandbox(t);
  const draft = saveEpisode(firstEpisode());
  const props = { episode: draft, images: [], disabled: false, edit: () => {}, note: '',
    changeNote: () => {}, save: () => {} };
  const html = renderToStaticMarkup(createElement(ContentReview, props));
  assert.match(html, /第 1 题 · 鸡飞狗跳/);
  assert.match(html, /出处待核/);
  assert.match(html, /disabled="">保存并标为已核/);
  const review = (episode: typeof draft, status: string, note: string) =>
    dispatch('content-review', { episode, review: status, note });
  const note = '测试用人工核对依据';
  await assert.rejects(review(draft, 'checked', note), /待核出处/);
  assert.equal(loadEpisode(draft.id).review, 'draft');
  const withReferences = { ...draft, items: draft.items.map(q => ({
    ...q, source: '测试辞书条目', sourceNote: '测试核对记录',
  })) };
  await assert.rejects(review(withReferences, 'checked', ' '), /核对记录/);
  await review(withReferences, 'checked', note);
  assert.equal(loadEpisode(draft.id).review, 'checked');
  assert.equal(loadEpisode(draft.id).reviewNote, note);
  assert.ok(loadEpisode(draft.id).items.every(q => !q.imageId));
  const checked = loadEpisode(draft.id);
  await review(checked, 'draft', note);
  assert.equal(loadEpisode(draft.id).review, 'draft');
  await dispatch('archive', { id: draft.id });
  await assert.rejects(review(checked, 'checked', note), /归档期不能修改/);
});

test('模型设置共用工作区环境、保留已存密钥、遵守终端覆盖', async t => {
  const root = sandbox(t);
  mkdirSync('tools');
  writeFileSync('tools/new_series.py', '');
  mkdirSync('projects/idiom', { recursive: true });
  mkdirSync('projects/idiom/content');
  symlinkSync(join(root, 'content/styles'), 'projects/idiom/content/styles', 'dir');
  writeFileSync('.env', 'DEEPSEEK_API_KEY=fixture-private\nVOICE_PROVIDER=local\n');
  process.chdir(join(root, 'projects/idiom'));
  const initial = state().config;
  assert.equal(initial.keys.DEEPSEEK_API_KEY, true);
  assert.ok(!JSON.stringify(initial).includes('fixture-private'));
  await dispatch('settings', { changes: { VOICE_PROVIDER: 'volcengine', VOICE_SPEAKER: 'zh_female_vv_uranus_bigtts',
    VOLC_TTS_PER_10K_CNY: '0.8', DEEPSEEK_API_KEY: '' } });
  assert.equal(state().config.cfg.VOICE_PROVIDER, 'volcengine');
  assert.match(readFileSync(join(root, '.env'), 'utf8'), /DEEPSEEK_API_KEY=fixture-private/);
  assert.ok(!existsSync('.env'));

  await assert.rejects(dispatch('settings', { changes: { VOICE_PROVIDER: 'local', VOICE_SPEAKER: 'not-local' } }), /未知音色/);
  inherited.add('VOICE_PROVIDER');
  process.env.VOICE_PROVIDER = 'bailian';
  await assert.rejects(dispatch('settings', { changes: { VOICE_PROVIDER: 'local' } }), /系统环境指定/);
  assert.equal(state().config.cfg.VOICE_PROVIDER, 'bailian');
});

test('背景和语音均为本机时，仍能配置锁定题图画风所需的云端凭据', t => {
  sandbox(t);
  const html = renderToStaticMarkup(createElement(ModelSettings, {
    data: state().config, close: () => {}, save: async () => {}, preview: async () => '',
  }));
  assert.match(html, /百炼北京区 API Key/);
  assert.match(html, /方舟 API Key/);
  assert.match(html, /题图.*画风/);
});

test('单张题图上传只依赖题号、答案和图片，不要求先写好释义、拼音和配音', async t => {
  sandbox(t);
  const { id, idiom } = firstEpisode().items[0];
  const episode = { id: 'editor-draft', items: [{ id, idiom }] };
  const data = readFileSync('public/fixtures/idiom-001/q1.png').toString('base64');
  const img = await dispatch('image-upload', { episode, question: id, data });
  assert.equal(img.idiom, idiom);
  assert.equal(img.styleId, 'guofeng-v1');
  await assert.rejects(dispatch('save', { episode }), /题单主题不合法|必须填完五题/);
});

test('单题估价用画风的 API，且不要求与生图无关的字段', async t => {
  sandbox(t);
  const { id, idiom, imagePrompt, requiredElements, excludedElements } = firstEpisode().items[0];
  const episode = { id: 'editor-draft', items: [{ id, idiom, imagePrompt, requiredElements, excludedElements }] };
  const plan = { episode, question: id };
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('估价不得调用供应商'); });
  await assert.rejects(dispatch('image-quote', plan), /DASHSCOPE_API_KEY/);
  writeFileSync('.env', 'IMAGE_PROVIDER=local\nDASHSCOPE_API_KEY=fixture-private\n');
  assert.equal((await dispatch('image-quote', plan)).cny, 0.2);
  await assert.rejects(dispatch('image-quote', { ...plan, episode: { ...episode, items: [{ ...episode.items[0], imagePrompt: '4:3' }] } }), /只写画面内容/);
  assert.equal(network.mock.callCount(), 0);
});

test('示例图不跟随题号误用到换题后的答案，也不计为已核题图', async t => {
  sandbox(t);
  const base = firstEpisode();
  const before = await dispatch('silent', { episode: base });
  assert.ok(before.images[0]);
  const revised = { ...base, items: [{ ...alternateEpisode().items[0] }, ...base.items.slice(1)] };
  const after = await dispatch('silent', { episode: revised });
  assert.equal(after.images[0], '');
  assert.ok(after.images[1]);
});

test('示例主持稿切换到模型设置的声线时保留稿件，刷新仍按所选方式估价', async t => {
  sandbox(t);
  writeFileSync('.env', 'VOICE_PROVIDER=bailian\nVOICE_SPEAKER=Ethan\nDASHSCOPE_API_KEY=fixture-private\n');
  const e = saveEpisode(firstEpisode());
  const draft: HostDraft = await dispatch('host-draft', { id: e.id, mode: 'sample' });
  const copy = { ...draft.copy, opening: '看图猜谜，这次看看能连对几题。' };
  const request = { id: e.id, mode: 'sample', copy, voiceMode: 'configured' };
  const local = await dispatch('quote', { ...request, voiceMode: 'local' });
  const configured = await dispatch('quote', request);
  assert.notEqual(configured.token, local.token);
  assert.equal(configured.voice.provider, 'bailian');
  assert.equal(configured.voice.speaker, 'Ethan');
  await assert.rejects(dispatch('preview', { ...request, quote: local.token }), /重新确认配音/);
  await dispatch('host-save', request);
  const restored = await dispatch('host-progress', { id: e.id });
  assert.equal(restored.draft.mode, 'sample');
  assert.equal(restored.draft.voiceMode, 'configured');
  assert.equal(restored.draft.copy.opening, copy.opening);
});

test('封面与背景沿用画法、场景和图库，示例稿保留所选背景', async t => {
  sandbox(t);
  const e = saveEpisode(firstEpisode());
  assert.equal(styles.length, 12);
  assert.equal(places.length, 24);
  const prompt = composeArt(e.theme, 3, places[15][2]);
  assert.match(prompt, /敦煌岩彩.*霜.*严格无字/);
  const request = { id: e.id, theme: e.theme };
  const original = await dispatch('backgrounds', request);
  assert.equal(original.selected, null);
  const generated = await dispatch('background', { ...request, action: 'generate', prompt });
  assert.ok(generated.selected);
  const selected = await dispatch('backgrounds', request);
  assert.equal(selected.items[0].prompt, prompt);
  const other = { id: 'another-issue', theme: e.theme };
  const viewed = await dispatch('backgrounds', other);
  assert.equal(viewed.library[0].id, selected.selected);
  const next = await dispatch('new', {});
  assert.notEqual(next.id, e.id);
  const inherited = await dispatch('backgrounds', { id: next.id, theme: next.theme });
  assert.equal(inherited.selected, selected.selected);
  const reused = await dispatch('background', { ...other, action: 'reuse', picture: selected.selected });
  assert.equal(reused.selected, selected.selected);
  const darkIssue = { id: 'dark-issue', theme: 'dark-scroll' };
  const dark = await dispatch('backgrounds', darkIssue);
  assert.equal(dark.library[0].id, selected.selected);
  assert.equal((await dispatch('background', { ...darkIssue, action: 'reuse', picture: selected.selected })).selected, selected.selected);
  assert.equal((await dispatch('backgrounds', { id: next.id, theme: 'dark-scroll', inherit: true })).selected, selected.selected);
  assert.equal(selected.items[0].url, `/art/library/${selected.selected}.png`);
  assert.ok(!existsSync(`local/art/${e.id}/${selected.selected}.png`));
  assert.ok(!existsSync(`local/art/${other.id}/${selected.selected}.png`));
  const cleared = await dispatch('background', { ...other, action: 'delete', picture: selected.selected });
  assert.equal(cleared.selected, null);
  assert.equal(cleared.library[0].id, selected.selected);
  assert.equal((await dispatch('backgrounds', request)).selected, selected.selected);
  assert.equal((await dispatch('backgrounds', darkIssue)).selected, selected.selected);
});

test('主持稿、配音预览与导出使用同一份确认内容；恢复不发请求，背景改变使旧预览失效', async t => {
  sandbox(t);
  // Both fixtures are test-only data. Cloud is set to prove the sample uses local speech.
  writeFileSync('.env', 'VOICE_PROVIDER=volcengine\n');
  const base = saveEpisode(firstEpisode());
  const previous = saveEpisode({ ...alternateEpisode(), closing: '哪一幅让你反复琢磨？' });
  const api = (action: string, extra = {}) => dispatch(action, { id: base.id, ...extra });
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('离线测试不应调用外部服务'); });
  const current = await api('host-draft', { mode: 'reused', opening: previous.id, closing: previous.id }) as HostDraft;
  assert.equal(current.copy.closing, previous.closing);
  assert.equal(current.copy.items[0].narration, base.items[0].narration);
  const edited = structuredClone(current.copy);
  edited.items[0].shortMeaning = '形容场面非常混乱。';
  const reused = await api('host-draft', { mode: 'reused', opening: previous.id, closing: previous.id, copy: edited });
  assert.equal(reused.copy.items[0].shortMeaning, edited.items[0].shortMeaning);
  const firstBg = await api('background', { theme: base.theme, action: 'generate', prompt: '水墨竖屏，空白上方。' });
  const example = await api('host-draft', { mode: 'sample' }) as HostDraft;
  assert.equal(example.mode, 'sample');
  assert.equal((await api('host-progress')).draft.copy.opening, example.copy.opening);
  assert.equal((await api('host-progress')).preview, null);
  const copy = { ...example.copy, opening: '看图猜谜，这次看看能连对几题。' };
  const request = { copy, mode: 'sample' };
  await assert.rejects(api('host-save', { ...request, copy: { ...copy, opening: base.items[0].idiom } }), /泄露/);
  await api('host-save', request);
  assert.equal((await api('host-progress')).draft.copy.opening, copy.opening);
  assert.equal((await api('host-progress')).preview, null);
  await api('host-draft', { mode: 'sample' });
  assert.notEqual((await api('host-progress')).draft.copy.opening, copy.opening);
  assert.equal(matchingHost(base, true)?.copy.opening, copy.opening);
  const quote = await api('quote', request);
  assert.equal(quote.voice.provider, 'local');
  assert.equal(quote.cny, 0);
  assert.deepEqual(quote.missing, []);

  mkdirSync('.cache');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1', '.cache/mock.wav']);
  const speech = readFileSync('.cache/mock.wav');
  for (const { text } of buildLines(applyHost(base, copy))) {
    const key = hash(JSON.stringify(['idiom-voice-v1', 'local', models.local.voice, 'Tingting', text]));
    writeFileSync(`.cache/voice-${key}.audio`, speech);
  }
  const confirmed = { ...request, quote: quote.token };
  const result = await api('preview', confirmed);
  const movie = result.movie as Movie;
  assert.match(movie.bg, /^generated\/background-/);
  assert.deepEqual(readFileSync('public/' + movie.bg), readFileSync(`local/art/library/${firstBg.selected}.png`));
  assert.equal(movie.cues[0].text, copy.opening);
  assert.equal(coverFrame(movie), movie.scenes[0].countdown + 4);
  assert.ok(coverFrame(movie) < movie.scenes[0].reveal);
  assert.equal(loadEpisode(base.id).opening, base.opening);
  assert.equal((await api('host-progress')).preview.token, result.token);
  assert.equal((await api('preview', confirmed)).reused, true);
  const root = new URL('../', import.meta.url);
  const prepared = execFileSync(fileURLToPath(new URL('node_modules/.bin/tsx', root)), [
    fileURLToPath(new URL('src/cli.ts', root)), 'prepare', '--episode', base.id, '--offline', '--workbench',
  ], { encoding: 'utf8' });
  const props = JSON.parse(readFileSync(prepared.match(/\.cache\/props-[a-f0-9]+\.json/)![0], 'utf8'));
  assert.equal(props.movie.cues[0].text, copy.opening);
  if (process.env.IDIOM_WORKBENCH_TEST_EXPORT === '1') {
    for (const name of ['tools', 'node_modules', 'package-lock.json', 'tsconfig.json'])
      symlinkSync(new URL(name, root), name);
    const options = { token: result.token, quality: '1080p' };
    const exported = await api('export', options);
    assert.equal(exported.status, 'success');
    for (const name of ['cover.jpg', 'video.mp4', 'caption.txt']) assert.ok(existsSync(`${exported.dir}/${name}`));
    assert.equal((await api('export', options)).status, 'reused');
  }
  await api('background', { theme: base.theme, action: 'select', picture: '' });
  assert.equal((await api('host-progress')).preview, null);
  await assert.rejects(api('preview', confirmed), /重新确认配音/);
  await assert.rejects(api('export', { token: result.token }), /画面或音色已改变/);
  assert.equal(network.mock.callCount(), 0);
});
