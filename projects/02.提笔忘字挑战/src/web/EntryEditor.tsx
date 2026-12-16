import React from 'react';
import type { Entry, Citation } from '../lexicon';

export function EntryEditor({
  word,
  py,
  meaning,
  entry,
  quotes,
  focus,
  update,
}: {
  word: string;
  py: string;
  meaning: string;
  entry: Entry | null;
  quotes: Citation[];
  focus: string;
  update: (m: string, e: Entry) => void;
}) {
  const data = entry ?? { pos: '', examples: ['', ''] as [string, string], english: '' };
  function example(index: 0 | 1, value: string) {
    const examples: [string, string] = [...data.examples];
    examples[index] = value;
    update(meaning, { ...data, examples });
  }
  return (
    <section className="entry-editor">
      <div className="row">
        <strong>
          {word || '待填词'} <span>{py}</span>
        </strong>
        <input
          aria-label="词性"
          placeholder="词性"
          value={data.pos}
          onChange={(e) => update(meaning, { ...data, pos: e.target.value })}
        />
      </div>
      <label>
        释义
        <textarea
          rows={2}
          placeholder="解释常用义项，不同义项用分号分开"
          value={meaning}
          onChange={(e) => update(e.target.value, data)}
        />
        <small className={meaning.length > 44 ? 'over' : ''}>{meaning.length}/44</small>
      </label>
      {quotes.length > 0 && (
        <div className="citations">
          {quotes.map((q) => (
            <blockquote key={q.url}>
              “{q.quote}”{' '}
              <a href={q.url} target="_blank" rel="noreferrer">
                {q.source} ↗
              </a>
            </blockquote>
          ))}
        </div>
      )}
      <label>
        搭配
        <input
          placeholder="含原词，最多九字"
          value={data.examples[0]}
          onChange={(e) => example(0, e.target.value)}
        />
      </label>
      <label>
        例句
        <input
          placeholder="含原词，最多十九字"
          value={data.examples[1]}
          onChange={(e) => example(1, e.target.value)}
        />
      </label>
      <label>
        英文
        <input
          placeholder="英文对译"
          value={data.english}
          onChange={(e) => update(meaning, { ...data, english: e.target.value })}
        />
      </label>
      {focus && <p>选词理由　{focus}</p>}
    </section>
  );
}
