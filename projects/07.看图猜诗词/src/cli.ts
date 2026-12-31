import './bootstrap';
import { get, json, save, validate, assertUnique } from './pipeline/content';
import { check } from './model';
import { prepare, voiceSource } from './pipeline/assets';
import { batchRun } from './pipeline/export';
import { parseQuality } from './quality';
import { cleanError } from './web/session';
const [command, ...args] = process.argv.slice(2);
const value = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const batch = value('--batch'),
  id = value('--episode'),
  offline = !args.includes('--online');
if (batch && !/^[a-z0-9-]+$/.test(batch)) throw Error('批次编号不合法');
const ids: string[] = batch ? json('content/batches/' + batch + '.json').episodes : id ? [id] : [];
if (!ids.length || new Set(ids).size !== ids.length) throw Error('请指定不重复的 --episode 或 --batch');
try {
  if (command === 'check' || command === 'preview') {
    for (const key of ids) {
      const row = get(key),
        e = row.episode;
      if (row.trash) throw Error('期号在回收站');
      validate(e);
      check(e, !offline || args.includes('--final'));
      assertUnique(e);
      if (command === 'preview')
        save('local/' + key + '-preview.json', await prepare(e, offline ? 'local' : voiceSource()));
      console.log(key, '题目数', e.items.length, '缺图', e.items.filter((q) => !q.image).length, e.review);
    }
  } else if (command === 'batch' || command === 'render') {
    const report = await batchRun(
      ids,
      batch || 'single',
      parseQuality(value('--quality')),
      offline,
      args.includes('--stills'),
      args.includes('--retry-failed'),
      args.includes('--force'),
    );
    console.log(report);
    if (report.failed) process.exitCode = 1;
  } else throw Error('未知命令');
} catch (err) {
  console.error(cleanError(err));
  process.exitCode = 1;
}
