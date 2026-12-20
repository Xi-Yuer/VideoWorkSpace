import { existsSync } from 'node:fs';
import { hash, json, object, save, validateEpisode, type Episode } from '../pipeline/content';

export type HostMode = 'sample' | 'ai' | 'reused' | 'current';
export type VoiceMode = 'local' | 'configured';
export type HostCopy = {
  opening: string;
  closing: string;
  items: Pick<Episode['items'][number], 'id' | 'hint' | 'narration' | 'shortMeaning'>[];
};
export type HostDraft = { mode: HostMode; copy: HostCopy; voiceMode: VoiceMode };

export function resolveVoiceMode(mode: HostMode, requested: unknown): VoiceMode {
  if (requested === undefined) return mode === 'sample' ? 'local' : 'configured';
  if (requested === 'local' || requested === 'configured') return requested;
  throw Error('未知配音方式');
}

export function hostCopy(e: Episode): HostCopy {
  return {
    opening: e.opening, closing: e.closing,
    items: e.items.map(({ id, hint, narration, shortMeaning }) => ({ id, hint, narration, shortMeaning })),
  };
}

export function applyHost(e: Episode, raw: unknown): Episode {
  const copy = object(raw, '主持稿');
  if (!Array.isArray(copy.items) || copy.items.length !== e.items.length) throw Error('主持稿需对应本期五题');
  const items = copy.items;
  const withHost = validateEpisode({
    ...e, opening: copy.opening, closing: copy.closing,
    items: e.items.map((q, i) => {
      const { id, hint, narration, shortMeaning } = object(items[i], '单题台词');
      if (id !== q.id) throw Error('主持稿题号已变，请重新生成');
      return { ...q, hint, narration, shortMeaning };
    }),
  });
  if (e.review === 'checked' && JSON.stringify(hostCopy(withHost)) !== JSON.stringify(hostCopy(e)))
    return { ...withHost, review: 'draft', reviewNote: undefined };
  return withHost;
}

const file = (id: string, confirmed = false) => `local/workbench/${id}/host${confirmed ? '-confirmed' : ''}.json`;
const stamp = (e: Episode) => hash(JSON.stringify([
  hostCopy(e), e.items.map(q => [q.idiom, q.pinyin, q.clue]),
]));

export function rememberHost(e: Episode, mode: HostMode, copy: unknown, confirmed = false, voiceMode?: VoiceMode): HostDraft {
  const draft = { mode, copy: hostCopy(applyHost(e, copy)), voiceMode: resolveVoiceMode(mode, voiceMode) };
  const record = { stamp: stamp(e), ...draft };
  save(file(e.id), record);
  if (confirmed) save(file(e.id, true), record);
  return draft;
}

export function matchingHost(e: Episode, confirmed = false): HostDraft | undefined {
  const path = file(e.id, confirmed);
  if (!existsSync(path)) return;
  try {
    const raw = json(path);
    if (raw.stamp !== stamp(e) || !['sample', 'ai', 'reused', 'current'].includes(raw.mode)) return;
    return { mode: raw.mode, copy: hostCopy(applyHost(e, raw.copy)), voiceMode: resolveVoiceMode(raw.mode, raw.voiceMode) };
  } catch {
    // An obsolete local draft must not prevent reopening the episode.
  }
}

export function sampleHost(e: Episode): HostCopy {
  return {
    ...hostCopy(e),
    opening: '先别划走，很多人第一眼就会看错。',
    closing: '刚才哪一幅让你卡住了？',
  };
}
