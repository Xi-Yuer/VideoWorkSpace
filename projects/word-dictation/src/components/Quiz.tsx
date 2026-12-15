import { Dictionary } from './Dictionary';
import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  staticFile,
  useCurrentFrame,
  useDelayRender,
} from 'remotion';
import type { Letter, Movie, Scene, Theme } from '../timeline';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/eb-garamond/600.css';

const center = (top: number): React.CSSProperties => ({
  position: 'absolute',
  top,
  left: 0,
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
});
const latin = '"EB Garamond", "Noto Serif SC", serif';

/** Corner brand mark — avatar + 小山芝士 wordmark from the logo asset. */
function Brand() {
  return (
    <div
      style={{
        position: 'absolute',
        top: 48,
        left: 32,
        width: 132,
        zIndex: 20,
        pointerEvents: 'none',
      }}
    >
      <Img
        src={staticFile('brand/xiaoshan-zhishi.png')}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      />
    </div>
  );
}

function Handwriting({ letter, frame, t, id }: { letter: Letter; frame: number; t: Theme; id: string }) {
  return (
    <g transform="translate(26 301) scale(.289 -.289)">
      {letter.strokes.map((d, i) => {
        const start = i === 0 ? letter.start : letter.ends[i - 1];
        if (frame < start) return null;
        if (frame >= letter.ends[i]) return <path key={i} d={d} fill={t.ink} />;
        const progress = (frame - start + 1) / (letter.ends[i] - start);
        const points = letter.medians[i].map((p) => p.join(',')).join(' ');
        const clip = id + '-' + i;
        return (
          <g key={i}>
            <clipPath id={clip}>
              <path d={d} />
            </clipPath>
            <polyline
              points={points}
              pathLength={1}
              strokeDasharray="1 2"
              strokeDashoffset={1 - progress}
              clipPath={'url(#' + clip + ')'}
              strokeWidth={164}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
              stroke={t.red}
            />
          </g>
        );
      })}
    </g>
  );
}

function Tile({
  t,
  letter,
  idx,
  frame,
  asked,
  clipId,
}: {
  t: Theme;
  letter: Letter;
  idx: number;
  frame: number;
  asked: boolean;
  clipId: string;
}) {
  return (
    <svg
      width={t.size}
      height={t.size}
      viewBox="0 0 348 348"
      style={{ background: t.paper, boxShadow: '0 8px 22px #13070032' }}
    >
      <rect x="3" y="3" width="342" height="342" stroke={t.rule} strokeWidth="3" fill="none" />
      <rect x="11" y="11" width="326" height="326" stroke={t.rule} strokeWidth="1.6" fill="none" />
      <path
        d="M11 11 L337 337 M11 337 L337 11 M174 11V337 M11 174H337"
        stroke={t.rule}
        opacity=".53"
        strokeDasharray="9 7"
        strokeWidth="1.8"
        fill="none"
      />
      {asked ? (
        <text
          x="174"
          y="253"
          textAnchor="middle"
          fontFamily={latin}
          fontWeight="600"
          fontSize="258"
          fill={t.red}
        >
          ?
        </text>
      ) : (
        <Handwriting letter={letter} frame={frame} t={t} id={clipId + '-brush-' + idx} />
      )}
    </svg>
  );
}

function Timer({ frames, t }: { frames: number; t: Theme }) {
  const remaining = Math.min(90, frames);
  return (
    <div style={{ ...center(t.gridTop + t.size + 58), color: t.accent }}>
      <svg width={174} height={174} viewBox="0 0 180 180">
        <circle cx="90" cy="90" r="86" fill={t.timer} stroke={t.accent} strokeWidth="1.5" />
        <circle cx="90" cy="90" r="76" fill="none" stroke={t.accent} opacity=".24" strokeWidth="6" />
        <circle
          cx="90"
          cy="90"
          r="76"
          fill="none"
          stroke={t.accent}
          strokeWidth="6"
          pathLength="90"
          transform="rotate(-90 90 90)"
          strokeDasharray="90 90"
          strokeDashoffset={90 - remaining}
          strokeLinecap="round"
        />
        {frames > 90 ? (
          <g fill={t.accent}>
            {[28, 50, 82, 58, 34].map((h, i) => (
              <rect key={i} x={50 + i * 18} y={90 - h / 2} width="8" height={h} rx="4" />
            ))}
          </g>
        ) : (
          <text
            x="90"
            y="121"
            fill={t.accent}
            fontFamily={latin}
            fontWeight="600"
            fontSize="110"
            textAnchor="middle"
          >
            {Math.ceil(remaining / 30)}
          </text>
        )}
      </svg>
    </div>
  );
}

function HostLine({ text, t, top }: { text: string; t: Theme; top: number }) {
  return (
    <div style={{ ...center(top), color: t.text }}>
      <div
        style={{
          maxWidth: 800,
          padding: '12px 28px 16px',
          fontSize: text.length > 48 ? 42 : 49,
          letterSpacing: 2,
          textAlign: 'center',
          textWrap: 'balance',
          lineHeight: 1.45,
          background: t.timer,
          borderRadius: 8,
        }}
      >
        {text}
      </div>
    </div>
  );
}
function Intro({ text, t }: { text: string; t: Theme }) {
  return (
    <AbsoluteFill>
      <div
        style={{
          ...center(470),
          height: 910,
          textAlign: 'center',
          fontSize: text.length > 36 ? 66 : 80,
          letterSpacing: 4,
          color: t.title,
        }}
      >
        <div style={{ width: 820, lineHeight: 1.52, textWrap: 'balance' }}>{text}</div>
      </div>
    </AbsoluteFill>
  );
}
function Board({
  scene: s,
  frame,
  t,
  index,
}: {
  scene: Scene;
  frame: number;
  t: Theme;
  index: number;
}) {
  const view = frame;
  const asked = view < s.reveal;
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <div style={{ ...center(425), gap: 25, color: t.text, fontSize: 34, letterSpacing: 4 }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            style={{
              display: 'block',
              transform: 'rotate(45deg)',
              width: 15,
              height: 15,
              background: i <= index ? t.accent : 'transparent',
              border: '2px solid ' + t.accent,
              opacity: i < index ? 0.5 : 1,
            }}
          />
        ))}
      </div>
      <div style={{ ...center(t.gridTop - 161), gap: t.gap, alignItems: 'flex-start' }}>
        {s.letters.map((letter, i) => (
          <div
            key={i}
            style={{ width: t.size, display: 'flex', flexDirection: 'column', alignItems: 'center' }}
          >
            <div
              style={{
                height: 161,
                lineHeight: '146px',
                fontFamily: latin,
                fontWeight: 600,
                color: t.accent,
                fontSize: Math.min(116, Math.floor(t.size / (s.pinyin[i].length * 0.53))),
              }}
            >
              {s.pinyin[i]}
            </div>
            <Tile
              t={t}
              letter={letter}
              frame={view}
              idx={i}
              asked={asked}
              clipId={'s' + index + 'c' + i}
            />
          </div>
        ))}
      </div>
      {asked && <Timer frames={s.reveal - view} t={t} />}
      {view >= s.hold &&
        s.meaning &&
        (s.entry ? (
          <div style={{ ...center(t.gridTop + t.size + 38) }}>
            <div style={{ width: 880, fontSize: 41 }}>
              <Dictionary t={t} word={s.word} meaning={s.meaning} entry={s.entry} citation={s.citation} />
            </div>
          </div>
        ) : (
          <HostLine text={s.meaning} t={t} top={t.gridTop + t.size + 66} />
        ))}
    </div>
  );
}

function Recap({ movie: m }: { movie: Movie }) {
  const t = m.theme;
  const ending = m.cues.find((c) => c.kind === 'closing');
  return (
    <div style={{ ...center(436), flexDirection: 'column', color: t.text }}>
      {ending && <HostLine text={ending.text} t={t} top={720} />}
      {m.scenes.map((s, i) => (
        <div
          key={s.word}
          style={{
            display: 'flex',
            alignItems: 'center',
            width: 680,
            height: 133,
            borderBottom: '1px solid ' + t.accent + '77',
            background: t.timer,
            color: t.accent,
          }}
        >
          <span style={{ fontSize: 37, width: 125, textAlign: 'center', fontFamily: latin }}>0{i + 1}</span>
          <span style={{ fontSize: 75, letterSpacing: 10, color: t.text, width: 220 }}>{s.word}</span>
          <span style={{ fontSize: 55, fontFamily: latin }}>{s.pinyin.join(' ')}</span>
        </div>
      ))}
    </div>
  );
}

export const Quiz: React.FC<{ movie: Movie }> = ({ movie: m }) => {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const [handle] = React.useState(() => delayRender('等待本地字体'));
  React.useEffect(() => {
    const labels =
      '提笔忘字挑战默写第期0123456789' +
      '书证例——' +
      m.scenes
        .map((s) =>
          [s.meaning, s.entry?.pos, s.entry?.examples.join(''), s.citation?.quote, s.citation?.source].join(
            '',
          ),
        )
        .join('') +
      m.cues.map((c) => c.text).join('');
    Promise.all([
      document.fonts.load('700 72px "' + m.theme.font + '"', labels),
      document.fonts.load(
        '600 72px "EB Garamond"',
        '?0123456789' + m.scenes.flatMap((s) => [...s.pinyin, s.entry?.english]).join(''),
      ),
    ])
      .then(() => continueRender(handle))
      .catch(cancelRender);
  }, [handle]);
  const frame = useCurrentFrame(),
    t = m.theme;
  const first = m.scenes[0].start;
  const lastEnd = m.scenes.at(-1)!.end;
  const opening = m.cues.find((c) => c.kind === 'opening');
  const sceneIdx = m.scenes.findIndex((s) => frame >= s.start && frame < s.end);
  return (
    <AbsoluteFill style={{ fontFamily: '"' + t.font + '",serif', fontWeight: 700, color: t.title }}>
      <Img src={staticFile(m.bg)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      <AbsoluteFill style={{ background: t.wash }} />
      <Audio src={staticFile(m.sound)} />
      <Brand />
      <div style={{ ...center(159), fontSize: 35, letterSpacing: 7, gap: 26 }}>
        <span style={{ width: 93, height: 2, background: t.title }} />第 {m.issue} 期
        <span style={{ width: 93, height: 2, background: t.title }} />
      </div>
      <div style={{ ...center(232), gap: 22 }}>
        <span style={{ fontSize: 92, letterSpacing: 9, lineHeight: 1.5 }}>提笔忘字挑战</span>
        <span
          style={{
            fontSize: 30,
            lineHeight: 1.06,
            color: '#fff5d6',
            background: '#a83021',
            border: '2px solid #ffe0ae',
            outline: '3px solid #a83021',
            padding: '6px 4px',
            borderRadius: 5,
            transform: 'rotate(4deg)',
          }}
        >
          默<br />写
        </span>
      </div>
      {opening && frame < first ? <Intro t={t} text={opening.text} /> : null}
      {/* One stable Board instance: swap props on cut, never unmount the layer (avoids blank flash). */}
      {sceneIdx >= 0 ? (
        <Board key="board" scene={m.scenes[sceneIdx]} frame={frame} t={t} index={sceneIdx} />
      ) : null}
      {frame >= lastEnd ? <Recap movie={m} /> : null}
    </AbsoluteFill>
  );
};
