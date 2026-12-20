import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame, useDelayRender } from 'remotion';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/eb-garamond/600.css';
import { fps, letterFlight, transitionFrames, type Movie, type Theme, type Timing } from '../timeline';
import { geometry, lowerBackgroundWash } from './geometry';
import { KnowledgeCard } from './KnowledgeCard';

const latin = '"EB Garamond", "Noto Serif SC", serif';
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => n * n * (3 - 2 * n);
const box = (bounds: CSSProperties): CSSProperties => ({ position: 'absolute', ...bounds });
const across = (bounds: CSSProperties): CSSProperties => ({
  ...box(bounds), display: 'flex', alignItems: 'center', justifyContent: 'center',
});
const source = (path: string) => path.startsWith('/') ? path : staticFile(path.replace(/^public\//, ''));
const fontSize = (text: string, preferred: number, minimum: number, group: number) =>
  Math.max(minimum, Math.min(preferred, Math.floor(group / Math.max(1, [...text].length))));

function Backdrop({ movie: m }: { movie: Movie }) {
  const dark = m.episode.theme === 'dark-scroll';
  return (
    <AbsoluteFill style={{
      background: dark ? 'linear-gradient(170deg, #261b17, #170f0e 72%)' :
        'linear-gradient(170deg, #f8efdb, #ead7b7 74%, #ddc19d)',
    }}>
      {m.bg && <Img
        src={source(m.bg)}
        alt=""
        pauseWhenLoading
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />}
      <AbsoluteFill style={{ background: `${lowerBackgroundWash(dark)}, ${m.theme.wash}` }} />
    </AbsoluteFill>
  );
}

function Header({ movie: m }: { movie: Movie }) {
  const issue = m.episode.id.match(/\d+$/)?.[0] ?? m.episode.id;
  return (
    <>
      <Img src={staticFile('brand/xiaoshan-zhishi.png')} alt="小山芝士"
        style={box({ ...geometry.logo, height: 'auto' })} />
      <div style={{
        ...across(geometry.issue), color: m.theme.title, fontSize: 35, letterSpacing: 7, gap: 26,
      }}>
        <span style={{ width: 93, height: 2, background: m.theme.title }} />第 {issue} 期
        <span style={{ width: 93, height: 2, background: m.theme.title }} />
      </div>
      <div style={{ ...across(geometry.title), color: m.theme.title, gap: 22 }}>
        <span style={{ fontSize: 92, letterSpacing: 9, lineHeight: 1.5 }}>看图猜成语</span>
        <span style={{
          color: '#fff5d6', background: '#a83021', borderRadius: 5, outline: '3px solid #a83021',
          border: '2px solid #ffe0ae', padding: '6px 4px', transform: 'rotate(4deg)', fontSize: 30, lineHeight: 1.06,
        }}>成<br/>语</span>
      </div>
    </>
  );
}

function Progress({ index, total, theme: t }: { index: number; total: number; theme: Theme }) {
  return (
    <div style={{ ...across(geometry.progress), gap: 23, color: t.accent }} aria-label={`第 ${index + 1} 题，共 ${total} 题`}>
      {Array.from({ length: total }, (_, i) => <span key={i} style={{
        width: 14, height: 14, transform: 'rotate(45deg)', border: '1.5px solid currentColor',
        background: i <= index ? 'currentColor' : 'transparent', opacity: i < index ? .52 : 1,
      }} />)}
    </div>
  );
}

function Art({ frame, scene, image, theme: t }: { frame: number; scene: Timing; image?: string; theme: Theme }) {
  const p = ease(clamp((frame - scene.start) / (scene.imageReady - scene.start)));
  const rest = 1 - p;
  const move = [
    `translateY(${10 * rest}px)`,
    `scale(${1 - .08 * rest})`,
    'none',
    `scale(${1 + .035 * rest})`,
  ][scene.entryVariant];
  const clip = rest === 0 ? undefined : scene.entryVariant === 2
    ? `inset(0 0 ${rest * 75}% 0 round 2px)` : scene.entryVariant === 3
      ? `ellipse(${120 - rest * 90}% ${90 - rest * 71}% at 50% 49%)` : undefined;
  return (
      <div style={{ ...across(geometry.illustration), overflow: 'hidden', color: t.accent }}>
        {image ? (
          <Img src={source(image)} alt="" pauseWhenLoading style={{
            width: '100%', height: '100%', objectFit: 'contain', display: 'block',
            opacity: p, transform: move, clipPath: clip,
            maskImage: 'linear-gradient(to right, transparent, black 2.5%, black 97.5%, transparent), linear-gradient(to bottom, transparent, black 3%, black 97%, transparent)',
            maskComposite: 'intersect',
          }} />
        ) : <span style={{ fontSize: 34, opacity: p * .72, letterSpacing: 4 }}>尚缺插画</span>}
      </div>
  );
}

function Dial({ left, duration, theme: t }: { left: number; duration: number; theme: Theme }) {
  return (
    <svg viewBox="0 0 148 148" style={box(geometry.timer)} aria-label={`剩余 ${Math.ceil(left / fps)} 秒`}>
      <circle cx="74" cy="74" r="72" fill={t.timer} stroke={t.accent} strokeWidth="1.5" />
      <circle cx="74" cy="74" r="61" fill="none" stroke={t.accent} strokeWidth="5" opacity=".24" />
      <circle cx="74" cy="74" r="61" fill="none" stroke={t.accent} strokeWidth="5"
        pathLength="1" strokeDasharray="1" strokeDashoffset={1 - left / duration}
        strokeLinecap="round" transform="rotate(-90 74 74)" />
      <text x="74" y="77" dominantBaseline="central" textAnchor="middle" fill={t.accent}
        fontFamily={latin} fontWeight="600" fontSize="86">{Math.ceil(left / fps)}</text>
    </svg>
  );
}

function glyphMotion(frame: number, scene: Timing, i: number): CSSProperties | null {
  const elapsed = frame - scene.letters[i];
  if (elapsed < 0) return null;
  const u = clamp((elapsed + 1) / letterFlight);
  const rest = (1 - u) ** 1.5;
  const lane = i - 1.5;
  const [dx, dy, angle, scale] = [
    [-34, 78, -8, .26],
    [35, -72, 8, .27],
    [lane * 32, 54, lane * 9, .37],
    [-lane * 35, -52, -lane * 8, .32],
  ][scene.revealVariant];
  return {
    opacity: 1 - (1 - u) ** 2,
    transform: `translate(${dx * rest}px, ${dy * rest}px) rotate(${angle * rest}deg) scale(${1 - scale * rest})`,
  };
}

function Slots({ frame, scene, idiom, theme: t }: { frame: number; scene: Timing; idiom: string; theme: Theme }) {
  const chars = [...idiom];
  return (
    <div style={{ ...box(geometry.slots), display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 24 }}>
      {scene.letters.map((_, i) => {
        const style = glyphMotion(frame, scene, i);
        return (
          <div key={i} style={{
            position: 'relative', background: t.paper, color: t.red, display: 'grid', placeItems: 'center',
            border: `2px solid ${t.rule}`, boxShadow: '0 3px 8px #28190e17',
          }}>
            <svg viewBox="0 0 200 200" style={{ position: 'absolute', inset: 0 }} aria-hidden="true">
              <rect x="7" y="7" width="186" height="186" stroke={t.rule} strokeWidth="1" fill="none" opacity=".7" />
              <path d="M7 7L193 193M193 7L7 193M100 7V193M7 100H193"
                stroke={t.rule} strokeWidth="1.5" strokeDasharray="5 6" opacity=".34" />
            </svg>
            {style && <span style={{ zIndex: 1, fontSize: 137, lineHeight: 1.1, ...style }}>{chars[i]}</span>}
          </div>
        );
      })}
    </div>
  );
}

function TextPanel({ text, theme: t, bounds, preferred = 46 }: {
  text: string; theme: Theme; bounds: CSSProperties; preferred?: number;
}) {
  return (
    <div style={{
      ...across(bounds), padding: '10px 24px', textAlign: 'center', color: t.text, background: t.timer,
      borderTop: `1px solid ${t.rule}`, borderBottom: `1px solid ${t.rule}`,
      fontSize: fontSize(text, preferred, 24, 1500), lineHeight: 1.38, overflowWrap: 'anywhere',
      boxSizing: 'border-box',
    }}>
      <span style={{ textWrap: 'balance' }}>{text}</span>
    </div>
  );
}

function QuestionBoard({ movie: m, scene, index, frame }: {
  movie: Movie; scene: Timing; index: number; frame: number;
}) {
  const t = m.theme;
  const q = m.episode.items[index];
  const hint = m.cues.find((c) => c.kind === 'hint' && c.question === index + 1 && frame >= c.start && frame < c.end);
  const exit = ease(clamp((frame - scene.transition + 1) / transitionFrames));
  return (
    <AbsoluteFill style={{ opacity: 1 - exit, transform: `translateY(${-16 * exit}px)` }}>
      <Progress index={index} total={m.scenes.length} theme={t} />
      <Art frame={frame} scene={scene} image={m.images[index]} theme={t} />
      <Slots frame={frame} scene={scene} idiom={q.idiom} theme={t} />
      {hint && <TextPanel text={hint.text} theme={t} bounds={geometry.hint} />}
      {frame >= scene.countdown && frame < scene.reveal &&
        <Dial left={scene.reveal - frame} duration={scene.reveal - scene.countdown} theme={t} />}
      {frame >= scene.revealDone && <div style={{
        ...box(geometry.pinyin), display: 'grid', gap: 24, gridTemplateColumns: 'repeat(4, 1fr)',
        fontFamily: latin, fontWeight: 600, color: t.accent, fontSize: 50, textAlign: 'center',
        alignItems: 'center', opacity: ease(clamp((frame - scene.revealDone + 1) / 9)),
      }}>{q.pinyin.map((syllable, i) => <span key={i}>{syllable}</span>)}</div>}
      {frame >= scene.revealDone + 6 &&
        <KnowledgeCard question={q} theme={t} opacity={ease(clamp((frame - scene.revealDone - 5) / 12))}
          progress={clamp((frame - scene.revealDone - 5) / Math.max(1, scene.transition - scene.revealDone - 6))} />}
    </AbsoluteFill>
  );
}

function Recap({ movie: m, frame, start }: { movie: Movie; frame: number; start: number }) {
  const t = m.theme;
  const closing = m.cues.find((cue) => cue.kind === 'closing');
  return (
    <AbsoluteFill style={{ opacity: ease(clamp((frame - start + 1) / 8)) }}>
      <div style={{ ...across({ top: 484, left: 96, width: 888, height: 90 }), color: t.title, fontSize: 68, letterSpacing: 9 }}>
        本期回顾
      </div>
      <div style={{ ...box(geometry.recapRows), display: 'grid', gridTemplateRows: `repeat(${m.episode.items.length}, 1fr)` }}>
        {m.episode.items.map((q, i) => <div key={q.id} style={{
          display: 'grid', gridTemplateColumns: '56px 236px minmax(0, 1fr)', gap: 15, padding: '0 24px',
          alignItems: 'center', background: t.timer, borderTop: `1px solid ${t.rule}`,
          color: t.text, boxSizing: 'border-box',
        }}>
          <span style={{ fontFamily: latin, fontWeight: 600, color: t.accent, fontSize: 45, textAlign: 'center' }}>
            {String(i + 1).padStart(2, '0')}
          </span>
          <span style={{ color: t.title, fontSize: 52, letterSpacing: 4 }}>{q.idiom}</span>
          <span style={{
            fontSize: [...q.shortMeaning].length > 32 ? 27 : 34, lineHeight: 1.28, overflowWrap: 'anywhere',
          }}>
            {q.shortMeaning}
          </span>
        </div>)}
      </div>
      {closing && frame >= closing.start && <TextPanel text={closing.text} theme={t}
        bounds={{ left: 116, top: 1430, width: 848, height: 154 }} />}
    </AbsoluteFill>
  );
}

function Open({ children, theme: t }: { children: ReactNode; theme: Theme }) {
  return (
    <div style={{
      ...across({ left: 140, top: 595, width: 800, height: 600 }),
      color: t.title, textAlign: 'center',
      padding: 46, boxSizing: 'border-box',
    }}>{children}</div>
  );
}

export function Quiz({ movie: m }: { movie: Movie }) {
  const frame = useCurrentFrame();
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const t = m.theme;
  const text = '看图猜成语第期本期回顾尚缺插画小山芝士释义例近反书证典源出处待核0123456789' +
    m.episode.items.map((q) => [q.idiom, q.meaning, q.shortMeaning, q.example, q.source, ...(q.synonyms ?? []), ...(q.antonyms ?? [])].join('')).join('') +
    m.cues.map((c) => c.text).join('');
  const pinyin = m.episode.items.flatMap((q) => q.pinyin).join(' ');
  useEffect(() => {
    const handle = delayRender('等待本地字形和拼音字体');
    let active = true;
    Promise.all([
      document.fonts.load(`700 70px "${t.font}"`, text),
      document.fonts.load('600 64px "EB Garamond"', `0123456789 / ${pinyin}`),
    ]).then(() => { if (active) continueRender(handle); })
      .catch((error) => { if (active) cancelRender(error); });
    return () => { active = false; continueRender(handle); };
  }, [delayRender, continueRender, cancelRender, t.font, text, pinyin]);

  const index = m.scenes.findIndex((scene) => frame >= scene.start && frame < scene.end);
  const closingStart = m.scenes.at(-1)?.end ?? m.frames;
  const opening = m.cues.find((cue) => cue.kind === 'opening');
  return (
    <AbsoluteFill style={{ fontFamily: `"${t.font}", serif`, fontWeight: 700, color: t.title }}>
      <Backdrop movie={m} />
      {m.audio && <Audio src={source(m.audio)} />}
      <Header movie={m} />
      {index >= 0 && <QuestionBoard movie={m} scene={m.scenes[index]} index={index} frame={frame} />}
      {index < 0 && opening && frame < (m.scenes[0]?.start ?? m.frames) &&
        <Open theme={t}>
          <span style={{
            fontSize: fontSize(opening.text, 76, 31, 2460), lineHeight: 1.45, textWrap: 'balance',
            overflowWrap: 'anywhere',
          }}>{opening.text}</span>
        </Open>}
      {frame >= closingStart && <Recap movie={m} frame={frame} start={closingStart} />}
    </AbsoluteFill>
  );
}

export default Quiz;
