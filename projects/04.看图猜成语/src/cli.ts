import './bootstrap';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { prepare, quoteAssets, silentPreview, voiceConfig, workbenchAssetKey } from './pipeline/assets';
import { budget, spent } from './pipeline/budget';
import { batchEpisodes, hash, json, loadEpisode, save, validId, type Episode } from './pipeline/content';
import { cleanup, deliver } from './pipeline/export';
import { reuseExport } from './pipeline/reuse';
import { acquireLock, releaseLock } from './pipeline/lock';
import { parseQuality, profiles } from './quality';
import { applyHost, matchingHost } from './web/host';

type Status = 'pending' | 'ready' | 'success' | 'reused' | 'failed' | 'skipped';
type Row = {
  id: string;
  status: Status;
  review?: Episode['review'];
  preview?: boolean;
  missing?: string[];
  unchecked?: string[];
  missingBackground?: boolean;
  estimateCNY?: number;
  dir?: string;
  inputHash?: string;
  elapsedMs?: number;
  error?: string;
};
const message = (error: unknown) =>
  String(error instanceof Error ? error.message : error)
    .replace(/https?:\/\/\S+/gi, '（服务地址已省略）').split('\n')[0].slice(0, 360);

function validOutput(batch: string, row: Row) {
  const dir = row.dir;
  if (!dir || !dir.startsWith(`outputs/${batch}/${row.id}/`) || !/^v\d+$/.test(dir.split('/').at(-1) ?? '') ||
      dir.split('/').length !== 4) return false;
  try {
    const manifest = json(dir + '/manifest.json');
    return manifest.quality?.audioCheck?.checkedWindows > 0 &&
      manifest.quality.checkedFrames === manifest.quality.frames &&
      ['video.mp4', 'cover.jpg', 'episode.json', 'script.json', 'caption.txt']
        .every((file) => hash(readFileSync(dir + '/' + file)) === manifest.sha256?.[file]);
  } catch { return false; }
}

async function run() {
  const [cmd, ...args] = process.argv.slice(2);
  // npm ci invokes the prepare lifecycle with no arguments.
  if (cmd === 'prepare' && !args.length) return;
  if (!['check', 'prepare', 'studio', 'render', 'batch'].includes(cmd))
    throw Error('请选择 check / prepare / studio / render / batch');
  const { values: v } = parseArgs({
    args,
    options: {
      episode: { type: 'string' },
      batch: { type: 'string' },
      quality: { type: 'string' },
      speaker: { type: 'string' },
      offline: { type: 'boolean' },
      online: { type: 'boolean' },
      final: { type: 'boolean' },
      silent: { type: 'boolean' },
      'retry-failed': { type: 'boolean' },
      workbench: { type: 'boolean' },
    },
  });
  if (v.offline && v.online) throw Error('不能同时指定 --offline 和 --online');
  if (v.batch && !['check', 'batch'].includes(cmd)) throw Error('此操作不支持 --batch');
  if (v.episode && (v.batch || cmd === 'batch')) throw Error('请只指定一个期号或批次');
  if (v['retry-failed'] && cmd !== 'batch') throw Error('--retry-failed 仅用于批量导出');
  if (v.silent && (cmd !== 'studio' || v.final || v.online)) throw Error('--silent 仅用于本机 Studio 预览');
  if (v.episode !== undefined && !validId(v.episode)) throw Error('期号不合法');
  if (v.batch !== undefined && !validId(v.batch)) throw Error('批次编号不合法');
  const offline = !v.online;
  const workbench = v.workbench === true;
  if (v.final && offline) throw Error('正式导出需要 --online --final，并使用人工确认的已选插画');
  const multi = cmd === 'batch' || (cmd === 'check' && v.batch !== undefined);
  const batch = multi ? v.batch ?? 'pilot' : 'single';
  const ids = multi ? batchEpisodes(batch) : [v.episode ?? 'idiom-001'];
  const profile = parseQuality(v.quality);
  const voice = voiceConfig(offline, v.speaker);
  const config = { profile, offline, final: !!v.final, voice, ...(workbench ? { workbench } : {}) };
  const identity = hash(JSON.stringify([ids, config]));
  const report = `outputs/${batch}/report.json`;
  const output = cmd === 'render' || cmd === 'batch';
  if (cmd !== 'check') acquireLock();
  try {
    let priorRows: Row[] = [];
    if (v['retry-failed']) {
      let prior;
      try { prior = json(report); } catch { /* Missing/incomplete reports are not retryable. */ }
      if (prior?.identity !== identity || !Array.isArray(prior.rows))
        throw Error('重试要求与报告使用相同清单、离线模式、画质、声线和正式选项');
      priorRows = prior.rows;
    }
    const starting = spent();
    const rows: Row[] = ids.map((id) => ({ id, status: 'pending' }));
    const jobs: { e: Episode; row: Row; quote: ReturnType<typeof quoteAssets> }[] = [];
    const charged = new Map<string, number>();
    let estimate = 0;
    const used = new Map<string, string>();
    const retry = ['npm run batch --', '--batch', batch, '--quality', profile, offline ? '--offline' : '--online',
      ...(v.final ? ['--final'] : []), ...(v.speaker ? ['--speaker', `'${voice.speaker}'`] : []),
      ...(workbench ? ['--workbench'] : []), '--retry-failed'].join(' ');
    const write = () => {
      if (!output) return;
      save(report, {
        batch, ids, identity, config, requested: ids.length,
        counts: Object.fromEntries(['success', 'reused', 'failed', 'skipped', 'pending'].map((status) =>
          [status, rows.filter((row) => row.status === status).length])),
        pendingReview: rows.filter((row) => row.review !== 'checked' || row.unchecked?.length ||
          row.missing?.length || row.preview).map((row) => row.id),
        estimateCNY: estimate, reservedCNY: spent() - starting,
        rows, ...(multi ? { retry } : {}),
      });
    };
    const fail = (row: Row, error: unknown) => {
      row.status = 'failed';
      row.error = message(error);
      console.error(row.id + '：' + row.error);
    };
    for (const row of rows) {
      try {
        const base = loadEpisode(row.id);
        const draft = workbench ? matchingHost(base, true) : undefined;
        const e = draft ? applyHost(base, draft.copy) : base;
        row.review = e.review;
        row.inputHash = hash(JSON.stringify(workbench ? [e, workbenchAssetKey(e, offline)] : e));
        if (e.review === 'archived') throw Error('题单已归档');
        const duplicate = e.items.find((q) => used.has(q.idiom));
        if (duplicate) throw Error(`批内重复成语 ${duplicate.idiom}（${used.get(duplicate.idiom)}）`);
        for (const q of e.items) used.set(q.idiom, e.id);
        const quote = quoteAssets(e, offline, v.speaker, workbench);
        const { missing, unchecked, missingBackground, cny } = quote;
        Object.assign(row, { missing, unchecked, missingBackground, estimateCNY: cny,
          preview: offline || e.review !== 'checked' || !!missing.length || !!unchecked.length || missingBackground });
        if (v.final && row.preview)
          throw Error(`正式导出需要已审核题单、人工确认的题图和有效背景；缺图：${missing.join('、') || '无'}；待审图：${unchecked.join('、') || '无'}`);
        if ((!offline || workbench) && missing.length) throw Error('请先选定已有题图或导入：' + missing.join('、'));
        const prior = priorRows.find((r) => r.id === e.id && (r.status === 'success' || r.status === 'reused'));
        if (prior && prior.inputHash && prior.inputHash !== row.inputHash)
          throw Error('已交付期的题单已修改，请使用普通批次命令');
        if (prior?.inputHash === row.inputHash && validOutput(batch, prior)) {
          Object.assign(row, { dir: prior.dir, status: 'reused', estimateCNY: 0 });
          console.log('reused', row.dir);
          continue;
        }
        if (quote.problems.length) throw Error(quote.problems.join('；'));
        for (const plan of quote.requests) charged.set(plan.key, plan.cny);
        jobs.push({ e, row, quote });
        console.log(e.id, e.review, row.preview ? '预览' : '正式', profiles[profile].label,
          ...(missing.length ? ['缺图：' + missing.join('、')] : []));
      } catch (error) { fail(row, error); }
    }
    estimate = [...charged.values()].reduce((sum, amount) => sum + amount, 0);
    console.log(`预计新增费用 ￥${estimate.toFixed(5)}`);
    const canCharge = !estimate || estimate <= budget() + 1e-9;
    write();
    let cloudStopped = false;
    for (const { e, row, quote } of jobs) {
      const start = Date.now();
      try {
        if (cloudStopped && quote.cny) {
          row.status = 'skipped';
          row.error = '前序云调用的鉴权或扣费状态需要核对，未提交请求';
          continue;
        }
        if (!canCharge && quote.cny) throw Error('批次预估超出本机余额，请先核对 local/spend.json');
        if (cmd === 'check') { row.status = 'ready'; continue; }
        if (cmd === 'studio' && v.silent) {
          const props = `.cache/studio-${e.id}.json`;
          save(props, { movie: silentPreview(e) });
          studio(props);
          row.status = 'ready';
          continue;
        }
        const prepared = await prepare(e, offline, v.speaker, workbench);
        row.preview = prepared.preview;
        if (v.final && prepared.preview) throw Error('素材状态已变化，仅可预览');
        if (output) {
          const { dir, status } = reuseExport(e, prepared, batch, profile) ?? await deliver(e, prepared, batch, profile);
          Object.assign(row, { dir, status });
          console.log(status, dir);
        } else {
          const props = `.cache/props-${prepared.key}.json`;
          save(props, { movie: prepared.movie });
          row.status = 'ready';
          console.log(e.id, prepared.movie.frames + ' 帧', props);
          if (cmd === 'studio') studio(props);
        }
      } catch (error) {
        fail(row, error);
        if (!offline && /HTTP (401|403)|鉴权|扣费状态|状态未知|请核对服务状态|\.pending/i.test(row.error ?? '')) cloudStopped = true;
      }
      finally {
        row.elapsedMs = Date.now() - start;
        write();
      }
    }
    if (output && rows.every((row) => row.status !== 'pending')) console.log('报告：' + report);
    if (rows.some((row) => row.status === 'failed')) process.exitCode = 1;
  } finally {
    if (cmd !== 'check') {
      try { cleanup(); } finally { releaseLock(); }
    }
  }
}

function studio(props: string) {
  const result = spawnSync('node_modules/.bin/remotion', ['studio', 'src/index.tsx', '--props=' + props], { stdio: 'inherit' });
  if (result.error || result.status !== 0) throw Error('Remotion Studio 退出' + (result.error ? '：' + result.error.message : ''));
}

try { await run(); }
catch (error) {
  console.error(message(error));
  process.exitCode = 1;
}
