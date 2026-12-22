import './bootstrap';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { assertCloudReady, budget, cachedAssetKey, CloudStateUnknown, planAssets, prepare, quote, spent, type Assets } from './pipeline/assets';
import { projectArtwork } from './pipeline/art';
import { batchIds, json, load, save, validId, type Project } from './pipeline/content';
import { cleanup, deliver, findVerifiedVersion, localBrowser, signatureFor, verifiedVersion } from './pipeline/export';
import { acquireLock, releaseLock } from './pipeline/lock';
import { claimAnswers, retryDirectory, sameBatchRun, type BatchConfig, type BatchHistory } from './pipeline/retry';
import { defaultQuality, parseQuality, profiles } from './quality';
import { fps } from './timeline';

const operation = ['check', 'prepare', 'render', 'batch'] as const;
type Command = (typeof operation)[number];
const states = ['success', 'reused', 'skipped', 'failed', 'pending'] as const;
type Entry = {
  id: string;
  status: (typeof states)[number];
  review?: Project['raw']['review'];
  preview?: boolean;
  signature?: string;
  dir?: string;
  quality?: Awaited<ReturnType<typeof deliver>>['quality'];
  elapsedMs?: number;
  error?: string;
};
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const shellArg = (value: string) => /^[\w-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";

function commandLine(cmd: Command, batch: string, ids: string[], config: BatchConfig) {
  return [
    'npm', 'run', cmd, '--',
    ...(cmd === 'batch' ? ['--batch', batch] : ['--episode', ids[0]]),
    '--quality', config.quality,
    ...(config.theme ? ['--theme', config.theme] : []),
    ...(config.offline ? ['--offline'] : []),
    ...(config.final ? ['--final'] : []),
  ].map(shellArg).join(' ');
}

function ledgerTotal() {
  try {
    return spent();
  } catch {
    return null;
  }
}

async function run(cmd: Command, args: string[]) {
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
  if (v.batch !== undefined && v.episode !== undefined) throw Error('请仅指定期号或批次');
  if (v.batch !== undefined && !['check', 'batch'].includes(cmd)) throw Error('该操作仅支持 --episode');
  if (v.episode !== undefined && cmd === 'batch') throw Error('批量操作请指定 --batch');
  if (v['retry-failed'] && cmd !== 'batch') throw Error('--retry-failed 仅支持 batch');
  if (v.theme !== undefined && !['ink-paper', 'dark-scroll'].includes(v.theme)) throw Error('请选择浅色水墨或暗金书卷');

  const quality = parseQuality(v.quality);
  const multi = cmd === 'batch' || (cmd === 'check' && v.episode === undefined);
  const batch = multi ? (v.batch ?? 'pilot') : 'single';
  const ids = multi ? batchIds(batch) : [v.episode ?? 'merge-001'];
  if (!ids.every(validId)) throw Error('期号无效');
  const report = `outputs/${batch}/report.json`;
  const config: BatchConfig = { theme: v.theme ?? null, offline: !!v.offline, final: !!v.final, quality };
  let history: BatchHistory | null = null;
  if (v['retry-failed']) {
    try {
      history = existsSync(report) ? json(report) : null;
    } catch {
      // Treat a corrupted report like a missing report; ordinary batch still preserves existing versions.
    }
    if (!sameBatchRun(history, ids, config))
      throw Error('找不到同清单、同参数的批次报告，请执行普通批量命令');
  }

  const reporting = cmd === 'batch' || cmd === 'render';
  const rerun = reporting ? commandLine(cmd, batch, ids, config) : undefined;
  const retry = cmd === 'batch' ? `${rerun} --retry-failed` : undefined;
  const starting = reporting ? ledgerTotal() : null;
  const entries: Entry[] = [];
  const jobs: { p: Project; a: Assets; entry: Entry }[] = [];
  let estimate = 0;
  function writeReport() {
    if (!reporting) return;
    const now = ledgerTotal();
    save(report, {
      batch,
      ids,
      requested: ids.length,
      config,
      counts: Object.fromEntries(states.map((state) => [state, entries.filter((entry) => entry.status === state).length])),
      pendingReview: entries.filter(({ review }) => review === 'draft').map(({ id }) => id),
      estimateCNY: estimate,
      reservedCNY: starting !== null && now !== null ? now - starting : null,
      entries,
      rerun,
      retry,
    });
  }

  const used = new Set<string>();
  const fail = (entry: Entry, error: unknown) => {
    entry.status = 'failed';
    entry.error = message(error);
    console.error(entry.id, entry.error);
  };
  for (const id of ids) {
    const entry: Entry = { id, status: 'pending' };
    entries.push(entry);
    try {
      const p = load(id, config.theme ?? undefined);
      entry.review = p.raw.review;
      if (config.final && p.raw.review !== 'checked') throw Error('正式导出仅允许已校对的题单');
      const duplicate = claimAnswers(used, p.questions.map(({ answer }) => answer));
      if (duplicate) throw Error(`批内重复答案字「${duplicate}」`);
      const a = planAssets(p, config.offline, undefined, projectArtwork(p));
      entry.preview = a.preview;
      console.log(id, p.theme.name, p.raw.review, a.image, a.voice, profiles[quality].label);

      if (reporting) {
        const key = cachedAssetKey(p, a);
        if (key) {
          const signature = signatureFor(key, quality);
          const dir = retryDirectory(history, batch, id, signature);
          const previous = dir ? verifiedVersion(dir, signature) : null;
          const existing = previous ?? findVerifiedVersion(batch, id, signature);
          if (existing) {
            Object.assign(entry, existing, { signature, status: previous ? 'skipped' : 'reused' });
            console.log(id, entry.status, entry.dir);
            continue;
          }
        }
      }
      jobs.push({ p, a, entry });
    } catch (error) {
      fail(entry, error);
    }
  }

  estimate = quote(jobs.flatMap(({ a }) => a.files));
  console.log('预计新增费用 ￥' + estimate.toFixed(5));
  let pausePaid: string | undefined;
  try {
    if (estimate > 0) assertCloudReady();
    budget(estimate);
  } catch (error) {
    pausePaid = message(error);
    console.error(pausePaid);
  }
  writeReport();

  if (cmd === 'check') {
    if (pausePaid || entries.some(({ status }) => status === 'failed')) process.exitCode = 1;
    return;
  }

  for (const { p, a, entry } of jobs) {
    const started = Date.now();
    try {
      if (pausePaid && quote(a.files) > 0) {
        entry.error = `暂停计费任务：${pausePaid}`;
        console.error(entry.id, entry.error);
        continue;
      }
      if (reporting) localBrowser();
      const prepared = await prepare(p, a);
      console.log(entry.id, (prepared.movie.frames / fps).toFixed(2) + 's', prepared.propsFile);
      if (cmd === 'prepare') {
        entry.status = 'success';
      } else {
        Object.assign(entry, await deliver(p, a, prepared, batch, quality), {
          signature: signatureFor(prepared.key, quality),
        });
        console.log(entry.id, entry.status, entry.dir);
      }
    } catch (error) {
      fail(entry, error);
      if (error instanceof CloudStateUnknown) pausePaid = error.message;
    } finally {
      entry.elapsedMs = Date.now() - started;
      writeReport();
    }
  }
  if (reporting) {
    console.log('生产报告', report);
    console.log('重跑命令', retry ?? rerun);
  }
  if (entries.some(({ status }) => status === 'failed' || status === 'pending')) process.exitCode = 1;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!operation.includes(cmd as Command)) throw Error('操作请选择 check / prepare / render / batch');
  // npm install/ci also invoke the project's prepare lifecycle with no arguments.
  if (cmd === 'prepare' && !args.length) return;
  if (cmd === 'check') return run(cmd, args);
  acquireLock();
  try {
    await run(cmd as Command, args);
  } finally {
    try {
      cleanup();
    } finally {
      releaseLock();
    }
  }
}

try {
  await main();
} catch (error) {
  console.error(message(error));
  process.exitCode = 1;
}
