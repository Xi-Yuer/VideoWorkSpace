import { useEffect, type CSSProperties, type ReactNode } from 'react';
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useDelayRender,
  useVideoConfig,
} from 'remotion';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/eb-garamond/600.css';
import { chars, positions } from '../model';
import type { Movie } from '../timeline';

const latin = '"EB Garamond", "Noto Serif SC", serif';
const cream = '#fff9e7';
const gold = '#ffd486';
const seal = '#a83021';
const clamp = { extrapolateLeft: 'clamp' as const, extrapolateRight: 'clamp' as const };
const row = (top: number): CSSProperties => ({
  position: 'absolute',
  top,
  left: 0,
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
});

function Header({ number }: { number: string }) {
  return (
    <>
      <div style={{ ...row(154), gap: 26, letterSpacing: 8, fontSize: 32, color: cream }}>
        <span style={{ width: 86, height: 1.5, background: cream, opacity: 0.85 }} />
        第 {number} 期
        <span style={{ width: 86, height: 1.5, background: cream, opacity: 0.85 }} />
      </div>
      <div style={{ ...row(214), gap: 20 }}>
        <span style={{ fontSize: 86, letterSpacing: 10, lineHeight: 1.28 }}>看图猜诗词</span>
        <span
          style={{
            fontSize: 27,
            lineHeight: 1.08,
            color: '#fff5d6',
            background: seal,
            border: '2px solid #ffe0ae',
            outline: '3px solid ' + seal,
            padding: '7px 5px',
            borderRadius: 5,
            transform: 'rotate(4deg)',
          }}
        >
          诗<br />词
        </span>
      </div>
    </>
  );
}

function HostCard({ text, top }: { text: string; top: number }) {
  const long = [...text].length > 22;
  return (
    <div style={{ ...row(top), padding: '0 88px' }}>
      <div
        style={{
          maxWidth: 860,
          padding: '28px 42px 32px',
          color: cream,
          background: 'linear-gradient(#1a120ccc, #102018d6)',
          borderTop: '1px solid #ffd48688',
          borderBottom: '1px solid #ffd48688',
          fontSize: long ? 46 : 58,
          lineHeight: 1.55,
          letterSpacing: 3,
          textWrap: 'balance',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: 18,
            marginBottom: 12,
          }}
        >
          <span style={{ width: 54, height: 1, background: gold, opacity: 0.8 }} />
          <span
            style={{
              width: 8,
              height: 8,
              margin: '0 12px',
              transform: 'rotate(45deg)',
              background: gold,
            }}
          />
          <span style={{ width: 54, height: 1, background: gold, opacity: 0.8 }} />
        </div>
        {text}
      </div>
    </div>
  );
}

function Timer({ left, duration }: { left: number; duration: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const appear = interpolate(frame, [0, 3], [0, 1], clamp);
  const remain = interpolate(left, [0, duration], [0, 1], clamp);
  return (
    <div
      style={{
        ...row(0),
        opacity: appear,
        transform: `translateY(${(1 - appear) * 16}px) scale(${0.92 + appear * 0.08})`,
      }}
    >
      <svg width={168} height={168} viewBox="0 0 168 168">
        <circle cx="84" cy="84" r="80" fill="#140e0ad4" stroke={gold} strokeWidth="1.4" />
        <circle cx="84" cy="84" r="68" fill="none" stroke={gold} strokeWidth="5" opacity=".22" />
        <circle
          cx="84"
          cy="84"
          r="68"
          fill="none"
          stroke={gold}
          strokeWidth="5"
          pathLength="1"
          strokeDasharray={`${remain} 1`}
          strokeLinecap="round"
          transform="rotate(-90 84 84)"
        />
        <text
          x="84"
          y="86"
          dominantBaseline="central"
          textAnchor="middle"
          fill={cream}
          fontFamily={latin}
          fontWeight="600"
          fontSize="78"
        >
          {Math.max(1, Math.ceil(left / fps))}
        </text>
      </svg>
    </div>
  );
}

function Credit({ title, dynasty, author, color }: { title: string; dynasty: string; author: string; color: string }) {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [0, 4], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  return (
    <div
      style={{
        ...row(0),
        flexDirection: 'column',
        color,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 18}px)`,
        textShadow: '0 2px 14px #000c',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 14 }}>
        <span style={{ width: 48, height: 1, background: gold, opacity: 0.75 }} />
        <span style={{ width: 7, height: 7, transform: 'rotate(45deg)', background: gold }} />
        <span style={{ width: 48, height: 1, background: gold, opacity: 0.75 }} />
      </div>
      <div style={{ fontSize: Math.min(42, 930 / ([...title].length + 2)), letterSpacing: 4 }}>《{title}》</div>
      <div style={{ fontSize: 32, marginTop: 12, letterSpacing: 5, opacity: 0.92 }}>
        {dynasty} · {author}
      </div>
    </div>
  );
}

function Blank({ shown, color }: { shown: number; color: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: '16%',
        right: '16%',
        bottom: 16,
        height: 10,
        opacity: (1 - shown) * 0.95,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 4,
          height: 2,
          background: `linear-gradient(90deg, transparent, ${color}, transparent)`,
        }}
      />
    </div>
  );
}

function Board({ children }: { children: ReactNode }) {
  return <AbsoluteFill>{children}</AbsoluteFill>;
}

export function Quiz({ movie: m, web = false }: { movie: Movie; web?: boolean }) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const e = m.episode;
  const i = m.scenes.findIndex((scene) => f < scene.end);
  const s = m.scenes[i];
  const intro = Boolean(m.scenes[0] && f < m.scenes[0].countdown);
  const q = e.items[intro ? 0 : i] || e.items.at(-1)!;
  const prev = i > 0 ? e.items[i - 1] : undefined;
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const glyphs =
    '看图猜诗词第期诗词0123456789《》·' +
    e.blog +
    e.opening +
    e.closing +
    e.items.map((a) => a.first + a.second + a.title + a.author + a.dynasty).join('');
  useEffect(() => {
    if (web) return;
    const handle = delayRender('等待诗词字形');
    let active = true;
    Promise.all([
      document.fonts.load('700 120px "Noto Serif SC"', glyphs),
      document.fonts.load('600 78px "EB Garamond"', '0123456789'),
    ])
      .then(() => {
        if (active) continueRender(handle);
      })
      .catch((err) => {
        if (active) cancelRender(err);
      });
    return () => {
      active = false;
      continueRender(handle);
    };
  }, [web, glyphs, delayRender, cancelRender, continueRender]);

  const src = (p: string) => (web ? '/' + p : staticFile(p));
  const vertical = q.layout === positions[3];
  const top = [1148, 548, 978, 536][Math.max(0, positions.indexOf(q.layout))] + q.offset;
  const n = [...q.first].length;
  const total = chars(q).length;
  const remaining = s ? Math.ceil((s.reveal - f) / fps) : 0;
  const gap = Math.max(q.gap + 12, 24);
  const lineGap = Math.max(q.spacing + (vertical ? 20 : 18), vertical ? 52 : 42);
  const size = Math.max(
    72,
    Math.min(Math.round(q.size * 1.28), Math.floor((vertical ? 820 : 960) / Math.max(n, 1)) - gap),
  );
  const sceneStart = s?.start ?? m.scenes.at(-1)!.end;
  const sceneEnd = s?.end ?? m.frames;
  const local = f - sceneStart;
  const enter = interpolate(local, [0, 3], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const leave = s
    ? interpolate(f, [sceneEnd - 10, sceneEnd], [1, 0], { ...clamp, easing: Easing.in(Easing.cubic) })
    : 1;
  const ken = interpolate(local, [0, Math.max(1, sceneEnd - sceneStart)], [1, 1.07], clamp);
  const zoom = (q.zoom / 100) * ken;
  const timerTop = q.layout === positions[0] ? 1540 : vertical ? 1428 : 1368;
  const creditTop =
    top + (vertical ? Math.min(860, n * size + (n - 1) * gap + 64) : 2 * size + lineGap + 56);
  const hintIn = (shown: boolean, delay: number, frames: number) =>
    shown ? interpolate(f, [delay, delay + frames], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) }) : 0;
  const ink = q.color || cream;

  const picture = (item: typeof q, opacity: number, scale: number) =>
    item.image ? (
      <Img
        src={src(item.image)}
        pauseWhenLoading
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: item.x + '% ' + item.y + '%',
          transform: 'scale(' + scale + ')',
          transformOrigin: item.x + '% ' + item.y + '%',
          opacity,
        }}
      />
    ) : null;

  return (
    <AbsoluteFill
      style={{
        background: '#1a1410',
        color: cream,
        fontFamily: '"Noto Serif SC",serif',
        fontWeight: 700,
        textAlign: 'center',
        textShadow: '0 2px 16px #000b',
      }}
    >
      {m.audio && <Audio src={src(m.audio)} />}
      {prev?.image && enter < 1 && picture(prev, 1, prev.zoom / 100)}
      {q.image ? (
        picture(q, prev?.image ? enter : 1, zoom)
      ) : (
        <div style={{ position: 'absolute', top: 760, width: '100%', fontSize: 44 }}>缺少题图 · 排版预览</div>
      )}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 46%, transparent 58%, #1a141033 100%), linear-gradient(#1a141055, transparent 18%, transparent 82%, #1a141066)',
        }}
      />
      {s && !intro && (
        <AbsoluteFill
          style={{
            opacity: enter * leave,
            background:
              'linear-gradient(transparent ' +
              (top - 120) +
              'px, rgba(12,10,8,' +
              Math.min(0.38, q.shade / 200) +
              ') ' +
              (top + (vertical ? 280 : 100)) +
              'px, transparent ' +
              (top + (vertical ? 860 : 540)) +
              'px)',
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          left: e.logoX,
          top: e.logoY,
          width: e.logoWidth,
          overflow: 'hidden',
          opacity: e.opacity / 100,
        }}
      >
        <Img
          src={src(e.logo)}
          pauseWhenLoading
          style={{ width: '100%', height: 'auto', display: 'block' }}
        />
      </div>
      {intro ? (
        <Board>
          <Header number={e.number} />
          <HostCard text={m.cues[0]?.text || e.opening} top={820} />
        </Board>
      ) : s ? (
        <AbsoluteFill style={{ opacity: enter * leave }}>
          <Header number={e.number} />
          <div
            style={{ ...row(348), gap: e.items.length > 7 ? 16 : 22 }}
            aria-label={`第 ${i + 1} 题，共 ${e.items.length} 题`}
          >
            {e.items.map((_, j) => (
              <span
                key={j}
                style={{
                  width: 13,
                  height: 13,
                  transform: `rotate(45deg) scale(${j === i ? 1.15 : 1})`,
                  border: '1.4px solid ' + gold,
                  background: j <= i ? gold : 'transparent',
                  opacity: j < i ? 0.48 : 1,
                }}
              />
            ))}
          </div>
          <div
            style={{
              position: 'absolute',
              top,
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              flexDirection: vertical ? 'row-reverse' : 'column',
              justifyContent: 'center',
              gap: lineGap,
              color: ink,
              textShadow: '0 3px 18px #000d, 0 0 2px #0008',
              fontSize: size,
            }}
          >
            {[q.first, q.second].filter(Boolean).map((line, lineNo) => (
              <div
                key={lineNo}
                style={{
                  display: 'flex',
                  flexDirection: vertical ? 'column' : 'row',
                  gap,
                }}
              >
                {[...line].map((c, j) => {
                  const k = lineNo * n + j;
                  const h = q.hints.indexOf(k);
                  const progressiveWait = h === 1 && q.progressive;
                  const hintOn = h === 0 || (h === 1 && (!q.progressive || remaining <= 2));
                  const hintDelay = progressiveWait ? s.reveal - 2 * fps : s.start;
                  const popped = hintIn(hintOn, hintDelay, progressiveWait ? 8 : 3);
                  const delay = (21 * k) / Math.max(1, total - 1);
                  const revealed = interpolate(f, [s.reveal + delay, s.reveal + delay + 8], [0, 1], {
                    ...clamp,
                    easing: Easing.out(Easing.cubic),
                  });
                  const shown = hintOn ? popped : revealed;
                  return (
                    <div
                      key={j}
                      style={{
                        width: size,
                        height: size,
                        position: 'relative',
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <span
                        style={{
                          opacity: shown,
                          color: hintOn && f < s.reveal ? gold : ink,
                          transform: `translateY(${(1 - shown) * 14}px) scale(${0.9 + shown * 0.1})`,
                          lineHeight: 1,
                        }}
                      >
                        {c}
                      </span>
                      <Blank shown={shown} color={ink} />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <Sequence from={s.answer} layout="none" premountFor={fps}>
            <div style={{ position: 'absolute', top: creditTop, width: '100%' }}>
              <Credit title={q.title} dynasty={q.dynasty} author={q.author} color={ink} />
            </div>
          </Sequence>
          <Sequence
            from={s.countdown}
            durationInFrames={s.reveal - s.countdown}
            layout="none"
            premountFor={fps}
          >
            <div style={{ position: 'absolute', top: timerTop, width: '100%' }}>
              <Timer left={s.reveal - f} duration={q.seconds * fps} />
            </div>
          </Sequence>
        </AbsoluteFill>
      ) : (
        <Board>
          <Header number={e.number} />
          <HostCard text={m.cues.at(-1)?.text || e.closing} top={760} />
          <div style={{ ...row(1180), fontSize: 36, letterSpacing: 8, color: gold }}>{e.blog}</div>
        </Board>
      )}
    </AbsoluteFill>
  );
}
