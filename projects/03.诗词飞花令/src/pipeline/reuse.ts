import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { hash, json } from './content';
import { signatureFor } from './export';
import type { Quality } from '../quality';

const files = ['manifest.json', 'video.mp4', 'episode.json', 'script.json', 'caption.txt', 'cover.jpg'];
function matches(folder: string, signature: string) {
  if (!files.every((name) => existsSync(folder + '/' + name))) return false;
  const record = json(folder + '/manifest.json');
  return record.signature === signature && record.videoSha256 === hash(readFileSync(folder + '/video.mp4'));
}

// Preserve older cuts when the timeline changes and the batch already exists.
export function reuseSingle(batch: string, id: string, key: string, quality: Quality) {
  const dest = 'outputs/' + batch + '/' + id;
  const signature = signatureFor(key, quality);
  let next = 1;
  const version = () => dest + '/v' + String(next).padStart(3, '0');
  while (existsSync(version())) {
    if (matches(version(), signature)) return;
    next++;
  }
  for (const origin of ['single', 'workbench']) {
    const parent = 'outputs/' + origin + '/' + id;
    if (!existsSync(parent)) continue;
    for (const name of readdirSync(parent).filter((n) => /^v\d+$/.test(n))) {
      const src = parent + '/' + name;
      if (!matches(src, signature)) continue;
      mkdirSync(dest, { recursive: true });
      const tmp = version() + '.staging-' + process.pid;
      cpSync(src, tmp, { recursive: true });
      renameSync(tmp, version());
      return;
    }
  }
}
