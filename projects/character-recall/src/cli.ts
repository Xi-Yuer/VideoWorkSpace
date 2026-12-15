import './bootstrap';
import { savedScript, rememberScript } from './pipeline/saved-script';
import { reuseSingle } from './pipeline/reuse';
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { hash, batchIds, load, save, json, validId, type Project } from './pipeline/content';
import { deepseekModel, scriptEstimate, writeScript } from './providers/deepseek';
import {
  planAssets,
  prepare,
  quote,
  budget,
  spent,
  reserve,
  narrationEstimate,
  type Assets,
} from './pipeline/assets';
import { cliArtwork, archiveArt } from './pipeline/art';
import { deliver, cleanup } from './pipeline/export';
import { acquireLock, releaseLock } from './pipeline/lock';
import { defaultQuality, parseQuality, profiles } from './quality';

// npm also runs the prepare lifecycle during install. Never call a model there.
const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'prepare' && !args.length) process.exit(0);
const { values: v } = parseArgs({
  args,
  options: {
    episode: { type: 'string' },
    batch: { type: 'string' },
    theme: { type: 'string' },
    offline: { type: 'boolean' },
    final: { type: 'boolean' },
    'retry-failed': { type: 'boolean' },
    quality: { type: 'string', default: defaultQuality },
  },
});
const quality = parseQuality(v.quality);
type Entry = {
  id: string;
  status: string;
  error?: string;
  preview?: boolean;
  dir?: string;
  elapsedMs?: number;
  review?: string;
  script?: string;
  inputHash?: string;
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
async function run() {
  if (!['check', 'batch', 'render', 'prepare', 'studio'].includes(cmd)) throw Error('未知操作');
  if (v.batch && v.episode) throw Error('请仅指定期号或批次');
  if (v.batch && !['check', 'batch'].includes(cmd)) throw Error('该操作仅支持 --episode');
  if (cmd === 'batch' && v.episode) throw Error('批量操作请指定 --batch');
  const multi = cmd === 'batch' || (cmd === 'check' && !v.episode);
  const batch = multi ? (v.batch ?? 'pilot') : 'single';
  const ids = multi ? batchIds(batch) : [v.episode ?? 'read-001'];
  if (!ids.every(validId)) throw Error('期号无效');
  const report = 'outputs/' + batch + '/report.json';
  const config = {
    quality, speaker: process.env.VOICE_SPEAKER || null,
    narration: v.offline ? 'offline' : deepseekModel(),
    theme: v.theme ?? null,
    offline: !!v.offline,
    final: !!v.final,
    image: v.offline ? 'local' : process.env.IMAGE_PROVIDER || 'local',
    voice: v.offline ? 'local' : process.env.VOICE_PROVIDER || 'local',
  };
  const retry = v['retry-failed'];
  const prev = retry && existsSync(report) ? json(report) : null;
  if (
    retry &&
    (!prev ||
      cmd !== 'batch' ||
      JSON.stringify(prev.config) !== JSON.stringify(config) ||
      JSON.stringify(prev.ids) !== JSON.stringify(ids))
  )
    throw Error('找不到同参数、同清单的批次报告，请执行普通批量命令');
  const entries: Entry[] = [],
    jobs: { p: Project; a: Assets; e: Entry }[] = [];
  const targets = new Set<string>();
  const used = new Set<string>();
  const starting = spent();
  let estimate = 0;
  function write() {
    if (cmd !== 'batch' && cmd !== 'render') return;
    const counts = Object.fromEntries(
      ['success', 'reused', 'failed', 'pending', 'skipped'].map((s) => [
        s,
        entries.filter((e) => e.status === s).length,
      ]),
    );
    save(report, {
      batch,
      ids, requested: ids.length, pendingReview: entries.filter(e => e.review !== "checked").map(e => e.id),
      config,
      counts,
      estimateCNY: estimate,
      reservedCNY: spent() - starting,
      entries,
      retry: multi
        ? 'npm run batch -- ' + args.filter((s) => s !== '--retry-failed').join(' ') + ' --retry-failed'
        : undefined,
    });
  }
  for (const id of ids) {
    const e: Entry = { id, status: 'pending' };
    entries.push(e);
    try {
      const p = load(id, v.theme, v.final);
      e.review = p.raw.review;
      e.inputHash = hash(JSON.stringify([p.raw, p.theme, p.questions.map(q => q.citation)]));
      const duplicate = p.questions.find((q) => used.has(q.word));
      if (duplicate) throw Error('批内重复词语 ' + duplicate.word);
      const repeated = p.questions.find(q => targets.has(q.target));
      if (repeated) throw Error('批内重复目标字 ' + repeated.target);
      p.questions.forEach(q => { used.add(q.word); targets.add(q.target); });
      const previous = prev?.entries.find((x: Entry) => x.id === id);
      const manifest = previous?.dir && existsSync(previous.dir + '/manifest.json')
        ? json(previous.dir + '/manifest.json') : undefined;
      if (
        previous &&
        ['success', 'reused', 'skipped'].includes(previous.status) &&
        previous.inputHash === e.inputHash &&
        ['video.mp4','cover.jpg','script.json','episode.json','manifest.json','caption.txt']
          .every(f => existsSync(previous.dir + '/' + f)) &&
        manifest?.quality?.checkedFrames > 0 && manifest.quality.checkedFrames === manifest.quality.frames &&
        hash(readFileSync(previous.dir + '/video.mp4')) === manifest.videoSha256
      ) {
        Object.assign(e, previous, { status: 'skipped' });
        continue;
      }
      const art = v.offline ? null : cliArtwork(id, p.themeId);
      const saved = savedScript(p, !!v.offline);
      e.script = saved?.path;
      const a = planAssets(p, !!v.offline, saved?.script, art?.selected, art?.prompt);
      if (v.final && a.preview) throw Error('正式导出需要真实模型素材与已核词单');
      e.preview = a.preview;
      console.log(
        id,
        p.theme.name,
        p.raw.review,
        a.image,
        a.voice,
        a.preview ? '样片' : '正式',
        profiles[quality].label,
        profiles[quality].width + 'x' + profiles[quality].height,
        p.questions.map((q) => q.word + ' ' + q.pinyin.join(' ')).join(' / '),
      );
      jobs.push({ p, a, e });
    } catch (error) {
      e.status = 'failed';
      e.error = message(error);
      console.error(id, e.error);
    }
  }
  estimate = quote(jobs.flatMap((j) => j.a.files));
  if (!v.offline)
    estimate += jobs.reduce((cost, { p, a }) => cost + (savedScript(p, false) ? 0 : scriptEstimate(p) + narrationEstimate(a)), 0);
  console.log('主持稿', config.narration);
  console.log('预计新增费用 ￥' + estimate.toFixed(5));
  write();
  budget(estimate);
  if (cmd !== 'check')
    for (const { p, e, a: jobAssets } of jobs) {
      const started = Date.now();
      try {
        const { script, path } = e.script
          ? { script: jobAssets.script, path: e.script }
          : await writeScript(p, !!v.offline, reserve);
        e.script = path;
        console.log('台词已定稿', path);
        write();
        const art = v.offline ? null : cliArtwork(p.raw.id, p.themeId);
        const a = script === jobAssets.script ? jobAssets : planAssets(p, !!v.offline, script, art?.selected, art?.prompt);
        if (v.final && a.preview) throw Error('正式导出需要真实模型素材与已核题单');
        const data = await prepare(p, a);
        rememberScript(p, script);
        if (!v.offline && p.themeId === p.raw.theme)
          archiveArt(p.raw.id, p.themeId, a.files[0], 'public/' + data.movie.bg);
        console.log(e.id, (data.movie.frames / 30).toFixed(2) + 's', data.propsFile);
        if (cmd === 'studio') {
          const studio = spawnSync(
            'node_modules/.bin/remotion',
            ['studio', 'src/index.tsx', '--props=' + data.propsFile],
            { stdio: 'inherit' },
          );
          if (studio.status !== 0) throw Error('Studio 已退出');
        } else if (cmd !== 'prepare') {
          if (multi) reuseSingle(batch, e.id, data.key, quality);
          Object.assign(e, await deliver(p, a, data, batch, quality));
          console.log(e.status, e.dir, profiles[quality].label);
        }
      } catch (error) {
        e.status = 'failed';
        e.error = message(error);
        console.error(e.id, e.error);
        if (/HTTP (401|402|403|429)|DEEPSEEK_API_KEY|预算|状态未知|未完成，请核对/.test(e.error)) break;
      } finally {
        e.elapsedMs = Date.now() - started;
        write();
      }
    }
  if (entries.some((e) => e.status === 'failed')) process.exitCode = 1;
}
try {
  acquireLock();
  try {
    await run();
  } finally {
    cleanup();
    releaseLock();
  }
} catch (error) {
  console.error(message(error));
  process.exitCode = 1;
}
