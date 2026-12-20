import React from 'react';
import type { Entry, Citation } from '../lexicon';
import type { Theme } from '../timeline';

export function Dictionary({
  word,
  meaning,
  entry,
  citation,
  t,
}: {
  word: string;
  meaning: string;
  entry: Entry;
  citation?: Citation;
  t: Theme;
}) {
  const dark = t.title.startsWith('#ff');
  const ink = dark ? '#fff1ce' : '#203d39',
    accent = dark ? '#ffbb83' : '#a03222';
  const tag: React.CSSProperties = {
    display: 'inline-block',
    padding: '.08em .36em',
    marginRight: '.6em',
    borderRadius: '.14em',
    fontSize: '.76em',
    lineHeight: 1.45,
    background: dark ? '#69452a' : '#dce5da',
    color: ink,
    verticalAlign: '.08em',
  };
  const mark = (text: string) =>
    text.split(word).map((part, i) => (
      <React.Fragment key={i}>
        {i > 0 && <span style={{ color: accent }}>{word}</span>}
        {part}
      </React.Fragment>
    ));
  return (
    <div
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: '.6em .85em',
        color: ink,
        background: dark ? '#25180ef5' : '#fffaf0f5',
        borderTop: '.055em solid ' + t.rule,
        boxShadow: '0 .18em .65em #160e071c',
        lineHeight: 1.48,
        textAlign: 'left',
        letterSpacing: 0,
        overflowWrap: 'anywhere',
        fontFamily: '"' + t.font + '",serif',
      }}
    >
      <div>
        <span style={tag}>{entry.pos}</span>
        {meaning}
      </div>
      {citation && (
        <div
          style={{
            marginTop: '.46em',
            fontSize: '.84em',
            paddingLeft: '.55em',
            borderLeft: '.09em solid ' + t.rule,
            color: dark ? '#ecd6a7' : '#4b5f53',
          }}
        >
          <span style={{ ...tag, fontSize: '.86em' }}>书证</span>
          {mark(citation.quote)}
          <div style={{ textAlign: 'right', fontSize: '.9em' }}>——{citation.source}</div>
        </div>
      )}
      <div
        style={{
          borderTop: '1px solid ' + t.rule + '55',
          paddingTop: '.38em',
          marginTop: '.46em',
          fontSize: '.9em',
        }}
      >
        <span style={tag}>例</span>
        {mark(entry.examples[0])}
        <div>{mark(entry.examples[1])}</div>
      </div>
      <div
        style={{
          marginTop: '.38em',
          fontFamily: '"EB Garamond",serif',
          fontSize: '1.02em',
          fontWeight: 600,
          color: dark ? '#edcd8b' : '#2f6860',
        }}
      >
        <span style={{ ...tag, fontFamily: '"' + t.font + '",serif', fontWeight: 400 }}>英</span>
        {entry.english}
      </div>
    </div>
  );
}
