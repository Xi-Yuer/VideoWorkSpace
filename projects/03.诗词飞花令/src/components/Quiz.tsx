import React from 'react';
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame, useDelayRender } from 'remotion';
import { flight, answerMotion, type Movie, type Scene, type Theme } from '../timeline';
import { questionCount } from '../poem';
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

function Timer({ frames, total, t }: { frames: number; total: number; t: Theme }) {
  const remaining = 90 * Math.min(1, frames / total);
  return (
    <div style={{ ...center(1165), color: t.accent }}>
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
        {frames > total ? (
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
            {Math.ceil(frames / 30)}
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

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => v * v * (3 - 2 * v);
const step = (q: Scene) => ([...q.line].length === 5 ? 151 : 118);
const xAt = (q: Scene, k: number) => 540 + (k - ([...q.line].length - 1) / 2) * step(q);
const yAt = (q: Scene) => (q.reverse ? 1004 : 796);
const size = (q: Scene) => step(q) * 0.85;

function Board({ movie: m, index, frame }: { movie: Movie; index: number; frame: number }) {
  const t = m.theme,
    q = m.scenes[index],
    prev = m.scenes[index - 1];
  const age = frame - q.start;
  const u = ease(clamp(age / (flight - 1)));
  const lift = Math.sin(Math.PI * u);
  const mark = t.red;
  const chars = [...q.line];
  const direction = q.seed % 2 ? 1 : -1;
  const arc = (96 + (q.seed % 72)) * direction;
  const x = (prev ? xAt(prev, prev.anchor) : 540) * (1 - u) + xAt(q, q.anchor) * u;
  const y = (prev ? yAt(prev) : 900) * (1 - u) + yAt(q) * u + lift * arc;
  const progress = (n: number) => (n <= index ? 1 : 0.28);
  const elapsed = frame - q.reveal;
  const answerY = q.reverse ? 796 : 1004;
  const enter = ease(clamp((age - 5) / 14));
  return (
    <>
      <div style={{ ...center(421), gap: 24 }}>
        {Array.from({ length: questionCount }, (_, i) => (
          <span
            key={i}
            style={{
              width: 16,
              height: 16,
              transform: 'rotate(45deg)',
              opacity: progress(i),
              background: i === index ? mark : t.accent,
            }}
          />
        ))}
      </div>
      <div style={{ ...center(508), fontSize: 45, letterSpacing: 6, color: t.accent }}>
        {String(index + 1).padStart(2, '0')}　{q.reverse ? '挑战 · 补上句' : '接下句'}
      </div>
      <div
        style={{
          ...center(623),
          color: t.text,
          fontSize: Math.min(42, 810 / [...q.credit].length),
          opacity: enter,
        }}
      >
        {q.credit}
      </div>
      {prev &&
        age < 10 &&
        [...prev.line].map((c, k) =>
          k === prev.anchor ? null : (
            <span
              key={'old' + k}
              style={{
                position: 'absolute',
                left: xAt(prev, k) + direction * age * 4,
                top: yAt(prev) - age * (4 + k),
                transform: 'translate(-50%,-50%)',
                fontSize: size(prev),
                opacity: (1 - age / 10) ** 2,
              }}
            >
              {c}
            </span>
          ),
        )}
      {prev &&
        age < 10 &&
        [...prev.answer].map((c, k) => (
          <span
            key={'prior-answer' + k}
            style={{
              position: 'absolute',
              left: xAt(prev, k) - direction * age * 3,
              top: (prev.reverse ? 796 : 1004) + age * (3 + k),
              transform: 'translate(-50%,-50%)',
              fontSize: size(prev),
              color: t.text,
              opacity: (1 - age / 10) ** 2,
            }}
          >
            {c}
          </span>
        ))}
      {chars.map((c, k) => {
        const rank = q.seed % 3 === 0 ? k : q.seed % 3 === 1 ? chars.length - 1 - k : Math.abs(q.anchor - k);
        const a = ease(clamp((age - 3 - rank) / 11));
        return (
          <React.Fragment key={k}>
            {k !== q.anchor && (
              <span
                style={{
                  position: 'absolute',
                  left: xAt(q, k),
                  top: yAt(q) + (1 - a) * direction * (36 + rank * 5),
                  transform: 'translate(-50%,-50%)',
                  fontSize: size(q),
                  color: c === q.topic ? mark : t.text,
                  opacity: a,
                }}
              >
                {c}
              </span>
            )}
            <span
              style={{
                position: 'absolute',
                top: (q.reverse ? 796 : 1004) + 48,
                left: xAt(q, k) - step(q) * 0.39,
                width: step(q) * 0.78,
                height: 4,
                background: t.accent,
                opacity: enter * 0.62 * clamp(1 - elapsed / 8),
              }}
            />
          </React.Fragment>
        );
      })}
      <span
        style={{
          position: 'absolute',
          left: x,
          top: y,
          transform: 'translate(-50%,-50%) rotate(' + direction * lift * 8 + 'deg)',
          color: mark,
          fontSize: (prev ? size(prev) : 212) * (1 - u) + size(q) * u + lift * 38,
        }}
      >
        {q.topic}
      </span>
      {elapsed < 0 ? (
        <Timer frames={q.reveal - frame} total={q.reveal - q.countdown} t={t} />
      ) : (
        <>
          {[...q.answer].map((c, k) => {
            const a = answerMotion(q, k, elapsed)!;
            return (
              <span
                key={'answer' + k}
                style={{
                  position: 'absolute',
                  top: answerY + a.dy,
                  left: xAt(q, k) + a.dx,
                  transform: 'translate(-50%,-50%) rotate(' + a.angle + 'deg) scale(' + a.scale + ')',
                  fontSize: size(q),
                  opacity: a.opacity,
                  color: c === q.topic ? mark : t.text,
                }}
              >
                {c}
              </span>
            );
          })}
        </>
      )}
    </>
  );
}

export const Quiz: React.FC<{ movie: Movie }> = ({ movie: m }) => {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const [handle] = React.useState(() => delayRender('等待本地字体'));
  React.useEffect(() => {
    const labels =
      '诗词飞花令接句第期终极挑战补上句接下句0123456789·你接上了几句？' +
      m.scenes.map((s) => s.credit + s.line + s.answer).join('') +
      m.cues.map((c) => c.text).join('');
    Promise.all([
      document.fonts.load('700 72px "' + m.theme.font + '"', labels),
      document.fonts.load('600 72px "EB Garamond"', '0123456789'),
    ])
      .then(() => continueRender(handle))
      .catch(cancelRender);
  }, [handle]);
  const frame = useCurrentFrame(),
    t = m.theme;

  const lastEnd = m.scenes.at(-1)!.end;
  const opening = m.cues.find((c) => c.kind === 'opening');
  const closing = m.cues.find((c) => c.kind === 'closing');
  const sceneIdx = m.scenes.findIndex((s) => frame >= s.start && frame < s.end);
  const intro = frame < m.scenes[0].start;
  return (
    <AbsoluteFill style={{ fontFamily: '"' + t.font + '",serif', fontWeight: 700, color: t.title }}>
      <Img src={staticFile(m.bg)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      <AbsoluteFill style={{ background: t.wash }} />
      {m.sound && <Audio src={staticFile(m.sound)} />}
      <Brand />
      <div style={{ ...center(159), fontSize: 35, letterSpacing: 7, gap: 26 }}>
        <span style={{ width: 93, height: 2, background: t.title }} />第 {m.issue} 期
        <span style={{ width: 93, height: 2, background: t.title }} />
      </div>
      <div style={{ ...center(232), gap: 22 }}>
        <span style={{ fontSize: 92, letterSpacing: 9, lineHeight: 1.5 }}>诗词飞花令</span>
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
          接<br />句
        </span>
      </div>
      {intro && (
        <>
          <div style={{ ...center(574), fontSize: 220, color: t.red }}>{m.scenes[0].topic}</div>
          <HostLine top={990} text={opening?.text ?? '五句飞花令，正接反接都来！'} t={t} />
        </>
      )}
      {sceneIdx >= 0 && <Board movie={m} index={sceneIdx} frame={frame} />}
      {frame >= lastEnd && (
        <>
          <div style={{ ...center(574), fontSize: 220, color: t.red }}>{m.scenes[0].topic}</div>
          <HostLine top={990} text={closing?.text ?? '你接上了几句？'} t={t} />
        </>
      )}
    </AbsoluteFill>
  );
};
