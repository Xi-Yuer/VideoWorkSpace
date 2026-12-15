import { existsSync, readdirSync, statSync } from 'node:fs';
import { json, validId, type Item } from '../pipeline/content';

// Count a question once per issue, even when several exports contain it.
export function wordHistory() {
  const rows = new Map<string, { word: string; target: string; issues: Set<string>; latest: string }>();
  function collect(file: string) {
    const episode = json(file);
    if (!validId(episode.id) || !Array.isArray(episode.items)) return;
    const latest = statSync(file).mtime.toISOString();
    for (const item of episode.items as Item[]) {
      const { word, target } = item;
      if (typeof word !== 'string' || !/^\p{Script=Han}{2,4}$/u.test(word)) continue;
      if (typeof target !== 'string' || [...target].length !== 1 || !word.includes(target)) continue;
      const key = word + ':' + target;
      const row = rows.get(key) ?? { word, target, issues: new Set<string>(), latest };
      row.issues.add(episode.id);
      if (row.latest < latest) row.latest = latest;
      rows.set(key, row);
    }
  }
  for (const file of readdirSync('content/episodes')) {
    if (file.endsWith('.json') && validId(file.slice(0, -5))) collect('content/episodes/' + file);
  }
  // Only completed version directories, never generation logs or in-progress exports.
  if (existsSync('outputs')) {
    for (const file of readdirSync('outputs', { recursive: true, encoding: 'utf8' })) {
      if (/^[a-z0-9-]+[/\\][a-z0-9-]+[/\\]v\d+[/\\]episode\.json$/.test(file))
        collect('outputs/' + file);
    }
  }
  return [...rows.values()]
    .map(({ issues, ...row }) => ({ ...row, hits: issues.size }))
    .sort((a, b) => b.latest.localeCompare(a.latest) || a.word.localeCompare(b.word));
}
