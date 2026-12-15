import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { hash, json } from './content';
import { signatureFor } from './export';
import type { Quality } from '../quality';

// Seed a new batch with a verified single-episode export without sharing mutable files.
export function reuseSingle(batch: string, id: string, key: string, quality: Quality) {
  const dest = 'outputs/' + batch + '/' + id;
  if (existsSync(dest + '/v001')) return;
  const signature = signatureFor(key, quality);
  for (const origin of ['single', 'workbench']) {
    const parent = 'outputs/' + origin + '/' + id;
    if (!existsSync(parent)) continue;
    for (const name of readdirSync(parent).filter(n => /^v\d+$/.test(n))) {
      const src = parent + '/' + name;
      if (!['manifest.json','video.mp4','episode.json','script.json','caption.txt','cover.jpg']
        .every(f => existsSync(src + '/' + f))) continue;
      const record = json(src + '/manifest.json');
      if (record.signature !== signature || record.videoSha256 !== hash(readFileSync(src + '/video.mp4'))) continue;
      mkdirSync(dest, {recursive:true});
      const tmp = dest + '/v001.staging-' + process.pid;
      cpSync(src, tmp, {recursive:true});
      renameSync(tmp, dest + '/v001');
      return;
    }
  }
}
