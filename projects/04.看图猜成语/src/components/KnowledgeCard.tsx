import React from 'react';
import type { Question } from '../pipeline/content';
import type { Theme } from '../timeline';
import { geometry } from './geometry';

type Entry = { label: string; text: string };

export function knowledgeRows(q: Question): Entry[] {
  const rows: Entry[] = [{ label: '释义', text: q.meaning || q.shortMeaning }];
  const append = (label: string, text?: string) => {
    if (text?.trim()) rows.push({ label, text: text.trim() });
  };
  append('例', q.example);
  append('近义', q.synonyms?.filter(Boolean).join('、'));
  append('反义', q.antonyms?.filter(Boolean).join('、'));
  const source = q.source.replace(/\bhttps?:\/\/\S+/gi, '').trim();
  if (source) {
    const prefix = /^(典源|书证|出处)(?:候选)?[：:]\s*/.exec(source);
    const text = (prefix ? source.slice(prefix[0].length) : source)
      .replace(/^出处(?=待核|待查)/, '')
      .replace(/[（(]\s*(待核|待查)\s*[）)]/g, '')
      .replace(/待核|待查/g, '')
      .replace(/[，,、；;：:\s]+$/g, '')
      .trim();
    if (text) append(prefix?.[1] ?? '出处', text);
  }
  return rows;
}

export function knowledgeFontSize(rows: Entry[]): number {
  const usableWidth = geometry.meaning.width - 68;
  for (let size = 39; size > 15; size--) {
    const perLine = Math.floor(usableWidth / size);
    const lines = rows.reduce((total, { text, label }) =>
      total + Math.ceil(([...text].length + [...label].length + 2) / perLine), 0);
    if (lines * size * 1.4 + (rows.length - 1) * size * .29 + size * 1.22 < 436)
      return size;
  }
  return 15;
}

export function KnowledgeCard({ question, theme: t, opacity, progress }: {
  question: Question; theme: Theme; opacity: number; progress: number;
}) {
  const rows = knowledgeRows(question);
  const size = knowledgeFontSize(rows);
  const dark = t.title.startsWith('#ff');
  const { left, top, width } = geometry.meaning;
  const tags = { color: dark ? '#fff1ce' : '#203d39', background: dark ? '#69452a' : '#dce5da' };
  return (
    <div data-knowledge-card style={{
      position: 'absolute', left, top, width, boxSizing: 'border-box', overflowWrap: 'anywhere',
      background: dark ? '#25180ef0' : '#fffaf0e8', color: tags.color, boxShadow: '0 3px 10px #160e0712',
      fontSize: size, lineHeight: 1.4, padding: '.62em .75em .55em', textAlign: 'left',
      opacity, transform: `translateY(${18 * (1 - opacity)}px)`,
    }}>
      <div aria-hidden="true" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 5, background: t.rule }}>
        <div style={{ height: '100%', width: `${progress * 100}%`, background: t.accent }} />
      </div>
      {rows.map(({ label, text }, i) => <div key={label} style={{
        marginTop: i ? '.19em' : undefined,
        borderTop: i === 1 ? `1px solid ${t.rule}55` : undefined,
        paddingTop: i === 1 ? '.1em' : undefined,
      }}>
        <span style={{
          ...tags, display: 'inline-block', padding: '.07em .35em', marginRight: '.56em',
          borderRadius: '.14em', fontSize: '.76em', lineHeight: 1.4, verticalAlign: '.08em',
        }}>{label}</span>
        {label === '例' ? text.split(question.idiom).map((part, index) => (
          <React.Fragment key={index}>
            {index > 0 && <span style={{ color: dark ? '#ffbb83' : '#a03222' }}>{question.idiom}</span>}
            {part}
          </React.Fragment>
        )) : text}
      </div>)}
    </div>
  );
}
