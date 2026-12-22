import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { defaultLines, timeline, type Movie } from '../timeline';
import { withGlyphs } from './glyphs';
import type { Quality } from '../quality';
import { projectArtwork } from './art';
import { hash, type Project } from './content';
import { render, signatureFor } from './export';
import { coverFrame } from './frame-check';

/** Export exactly the same question frame as the video, without synthesizing any narration. */
export async function makeCover(p: Project, quality: Quality) {
  const picture = readFileSync(projectArtwork(p).path);
  const pictureId = hash(picture);
  const bg = `generated/${pictureId}.png`;
  const lines = defaultLines(p.questions);
  const times = timeline(p.questions, lines.map(() => 1), undefined, lines);
  const movie: Movie = withGlyphs({
    ...times, sound: '', bg, theme: p.theme, issue: p.raw.id.match(/\d+$/)?.[0] ?? p.raw.id,
  });
  const key = signatureFor(hash(JSON.stringify([pictureId, movie.issue, p.theme, p.questions])), quality);
  const dir = `outputs/covers/${p.raw.id}`;
  const file = `${dir}/${key}.jpg`;
  if (!existsSync(file)) {
    mkdirSync('public/generated', { recursive: true });
    const pictureFile = `public/${bg}`;
    if (!existsSync(pictureFile)) {
      const tmp = `${pictureFile}.${randomUUID()}.tmp`;
      try {
        writeFileSync(tmp, picture, { flag: 'wx' });
        renameSync(tmp, pictureFile);
      } finally {
        rmSync(tmp, { force: true });
      }
    }
    mkdirSync(dir, { recursive: true });
    const tmp = `${dir}/.${randomUUID()}.jpg`;
    try {
      await render(movie, tmp, coverFrame(movie.scenes), quality);
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  return { cover: `/${file}` };
}
