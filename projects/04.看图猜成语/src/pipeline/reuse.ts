import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import type { Quality } from '../quality';
import type { prepare } from './assets';
import { hash, json, save, validId, type Episode } from './content';
import { signatureFor } from './export';

const artifacts = ['script.json', 'video.mp4', 'caption.txt', 'episode.json', 'cover.jpg'] as const;
const versions = (path: string) => existsSync(path) ? readdirSync(path, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && /^v\d+$/.test(entry.name)).map(entry => entry.name).sort().reverse() : [];

/** Reuse the exact verified render across single, workbench, or another batch. */
export function reuseExport(ep: Episode, prepared: Awaited<ReturnType<typeof prepare>>, batch: string, quality: Quality) {
  if (!validId(batch) || !validId(ep.id) || !existsSync('outputs') ||
      hash(JSON.stringify(ep)) !== hash(JSON.stringify(prepared.movie.episode))) return;
  const signature = signatureFor(prepared.key, quality);
  const root = `outputs/${batch}/${ep.id}`;
  const origins = [batch, ...readdirSync('outputs', { withFileTypes: true })
    .filter(entry => entry.isDirectory() && validId(entry.name) && entry.name !== batch).map(entry => entry.name)];
  for (const origin of origins) for (const version of versions(`outputs/${origin}/${ep.id}`)) {
    const from = `outputs/${origin}/${ep.id}/${version}`;
    let m: any;
    try {
      m = json(`${from}/manifest.json`);
      if (m.signature !== signature || m.quality?.checkedFrames !== prepared.movie.frames ||
          !(m.quality?.audioCheck?.checkedWindows > 0) ||
          !artifacts.every(name => hash(readFileSync(`${from}/${name}`)) === m.sha256?.[name])) continue;
    } catch { continue; }
    if (origin === batch) return { dir: from, status: 'reused' as const, quality: m.quality };
    mkdirSync(root, { recursive: true });
    let dir = '', n = 1;
    do { dir = `${root}/v${String(n++).padStart(3, '0')}`; } while (existsSync(dir));
    const work = mkdtempSync(`${dir}.work-`);
    try {
      for (const name of artifacts) copyFileSync(`${from}/${name}`, `${work}/${name}`, constants.COPYFILE_FICLONE);
      save(`${work}/manifest.json`, { ...m, reusedFrom: from });
      renameSync(work, dir);
      return { dir, status: 'reused' as const, quality: m.quality };
    } finally { rmSync(work, { recursive: true, force: true }); }
  }
}
