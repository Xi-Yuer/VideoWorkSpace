import React, { useMemo } from 'react';
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame, useDelayRender } from 'remotion';
import {
  clueSize, countdownExitProgress, countdownValue, glyphSize, openingEnd, partPose, revealProgress,
  type GlyphParts, type Movie, type Scene, type StrokeGroup, type Theme,
} from '../timeline';
import { alignOutline, polygon } from './morph';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/eb-garamond/600.css';

const latin = '"EB Garamond", "Noto Serif SC", serif';
const row = (top: number): React.CSSProperties => ({
  position: 'absolute',
  top,
  left: 0,
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
});

const at = (left: number | string, top: number | string): React.CSSProperties => ({
  position: 'absolute',
  top,
  left,
  transform: 'translate(-50%, -50%)',
});
function asset(path: string) {
  if (path.startsWith('/')) return path;
  return path.startsWith('themes/') ? `/${path}` : staticFile(path);
}

function Header({ issue, theme: t }: { issue: string; theme: Theme }) {
  return (
    <>
      <Img alt="小山芝士" src={staticFile('brand/xiaoshan-zhishi.png')}
        style={{ position: 'absolute', top: 48, left: 32, width: 132, height: 'auto' }} />
      <div style={{ ...row(157), gap: 23, letterSpacing: 7, fontSize: 33 }}>
        <span style={{ width: 74, height: 2, background: t.rule }} />
        第 {issue} 期
        <span style={{ width: 74, height: 2, background: t.rule }} />
      </div>
      <div style={{ ...row(230), gap: 24 }}>
        <span style={{ fontSize: 84, lineHeight: 1.4, letterSpacing: 6 }}>拆字识字挑战</span>
        <span style={{
          color: t.red, border: `3px double ${t.red}`, borderRadius: 6,
          fontSize: 28, padding: '7px 5px', lineHeight: 1.15, transform: 'rotate(5deg)',
        }}>汉<br />字</span>
      </div>
    </>
  );
}

function Bookend({ intro, count, text, theme: t }: { intro: boolean; count: number; text?: string; theme: Theme }) {
  const heading = text?.trim() || (intro ? '看部件，猜汉字' : '你答对了几题？');
  const length = [...heading].length;
  const fontSize = length <= 9 ? 71 : length <= 14 ? 58 : length <= 20 ? 48 : 42;
  return (
    <>
      <div style={{ ...row(590), gap: 14, color: t.accent }} aria-hidden="true">
        <svg width={288} height={254} viewBox="0 0 288 254" fill="none">
          <rect x="33" y="16" width="222" height="222" rx="26" fill={t.timer} stroke={t.rule} strokeWidth="2" />
          {intro ? (
            <path d="M66 58h67v133H66z M155 58h67v133h-67z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
          ) : (
            <path d="M84 126l41 43 79-88" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
      </div>
      <div style={{
        ...row(910),
        fontSize,
        letterSpacing: length <= 9 ? 5 : 2,
        lineHeight: 1.45,
        padding: '0 70px',
        boxSizing: 'border-box',
      }}>
        <span style={{ maxWidth: 940, overflowWrap: 'anywhere', textWrap: 'balance' }}>{heading}</span>
      </div>
      <div style={{ ...row(length > 14 ? 1110 : 1055), color: t.text, fontSize: 42, lineHeight: 1.55 }}>
        <span style={{ maxWidth: 800, overflowWrap: 'anywhere', textWrap: 'balance' }}>
          {intro ? `共 ${count} 题 · 每题 3 秒` : `本期共 ${count} 题`}
        </span>
      </div>
    </>
  );
}

function Timer({ value, exit, exiting, theme: t }: { value: number; exit: number; exiting: boolean; theme: Theme }) {
  return (
    <div style={{
      ...row(1158), color: t.accent, opacity: 1 - exit,
      transform: `translateY(${12 * exit}px) scale(${1 - .08 * exit})`,
    }} aria-hidden={exiting || undefined} aria-label={exiting ? undefined : `还剩 ${value} 秒`}>
      <svg width={162} height={162} viewBox="0 0 162 162">
        <circle cx="81" cy="81" r="77" fill={t.timer} stroke={t.rule} strokeWidth="1.5" />
        <circle cx="81" cy="81" r="67" fill="none" stroke={t.accent} strokeWidth="5" opacity=".23" />
        <circle cx="81" cy="81" r="67" fill="none" stroke={t.accent} strokeWidth="5"
          pathLength="3" strokeDasharray={`${value * (1 - exit)} 3`} strokeLinecap="round" transform="rotate(-90 81 81)" />
        <text x="81" y="107" textAnchor="middle" fill={t.accent} fontFamily={latin}
          fontSize="92" fontWeight="600" opacity={Math.max(0, 1 - exit * 3)}>{value}</text>
      </svg>
    </div>
  );
}

function AnswerDetails({ scene: q, theme: t }: { scene: Scene; theme: Theme }) {
  return (
    <>
      <div style={{ ...row(1155), fontFamily: latin, fontWeight: 600, fontSize: 69, color: t.accent }}>
        {q.pinyin}
      </div>
      <div style={{ ...row(1260), flexDirection: 'column', gap: 24, color: t.text }}>
        <span style={{
          boxSizing: 'border-box', maxWidth: 820, padding: '18px 34px 22px', borderRadius: 14,
          borderTop: `2px solid ${t.rule}`, background: t.timer, fontSize: [...q.meaning].length > 26 ? 42 : 50,
          lineHeight: 1.5, overflowWrap: 'anywhere', textWrap: 'balance',
        }}>{q.meaning}</span>
        {!!q.words?.length && (
          <div style={{
            maxWidth: 820, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: '10px 14px',
          }}>
            <span style={{ fontSize: 28, letterSpacing: 3, color: t.accent }}>组词</span>
            {q.words.map((word) => <span key={word} style={{
              padding: '7px 17px 9px', border: `1px solid ${t.rule}`, borderRadius: 12, background: t.timer,
              fontSize: 34, lineHeight: 1.3, overflowWrap: 'anywhere',
            }}>{word}</span>)}
          </div>
        )}
      </div>
    </>
  );
}

function RiceGrid({ size, theme: t, opacity = 1 }: { size: number; theme: Theme; opacity?: number }) {
  return (
    <svg viewBox="0 0 348 348" width={size} height={size} aria-hidden="true"
      style={{ ...at('50%', '50%'), background: t.paper, boxShadow: '0 8px 22px #13070032', opacity }}>
      <rect x="3" y="3" width="342" height="342" stroke={t.rule} strokeWidth="3" fill="none" />
      <rect x="11" y="11" width="326" height="326" stroke={t.rule} strokeWidth="1.6" fill="none" />
      <path d="M11 11 L337 337 M11 337 L337 11 M174 11V337 M11 174H337"
        stroke={t.rule} opacity=".53" strokeDasharray="9 7" strokeWidth="1.8" fill="none" />
    </svg>
  );
}

// Make Me a Hanzi coordinates: x runs from 0 to 1024 and y points upward, roughly from -124 to 900.
const sourceCenterX = 512;
const sourceCenterY = 388;

function blend(from: string, to: string, amount: number) {
  const parse = (color: string) => /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  const a = parse(from);
  const b = parse(to);
  if (!a || !b) return amount < 1 ? from : to;
  const channel = (index: number) => {
    const start = parseInt(a.slice(index * 2, index * 2 + 2), 16);
    const end = parseInt(b.slice(index * 2, index * 2 + 2), 16);
    return Math.round(start + (end - start) * amount).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

function groupCenter(group: StrokeGroup): [number, number] {
  const [minX, minY, maxX, maxY] = group.bounds;
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

type Point = [number, number];

function toScreen(point: Point, center: Point, scale: number, place: Point): Point {
  return [
    place[0] + (point[0] - center[0]) * scale,
    place[1] - (point[1] - center[1]) * scale,
  ];
}

/**
 * Before the answer, show each part as the character written on its own.
 * While the parts move together, each stroke changes into the shape it has inside the answer.
 */
function StrokeParts({
  glyph, layout, move, boardSize, theme: t,
}: { glyph: GlyphParts; layout: Scene['layout']; move: number; boardSize: number; theme: Theme }) {
  const size = glyphSize(t.size);
  const finalScale = size / 1024;
  const grid = clueSize(t.size) * 1.44;
  const room = grid * 0.76;
  const horizontal = layout === 'lr' || layout === 'lr3';
  const travelX = horizontal ? move : move * move;
  const travelY = 1 - (1 - move) ** 2;
  const color = blend(t.accent, t.title, move);
  const origin = boardSize / 2;
  const outlines = useMemo(() => glyph.groups.map((group) => {
    const own = group.standalone;
    if (!own || own.strokes.length !== group.strokes.length) return null;
    return group.strokes.map((target, stroke) => alignOutline(own.strokes[stroke], target));
  }), [glyph]);

  return (
    <svg width={boardSize} height={boardSize} aria-hidden="true"
      style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
      {glyph.groups.map((group, index) => {
        const own = group.standalone;
        const shown = own ?? group;
        const [minX, minY, maxX, maxY] = shown.bounds;
        const [cx, cy] = groupCenter(group);
        const [sx, sy] = groupCenter(shown);
        const startScale = Math.min(room / Math.max(1, maxX - minX), room / Math.max(1, maxY - minY));
        const start = partPose(layout, index, 0, t);
        const startPlace: Point = [origin + start.x, origin + start.y];
        const endPlace: Point = [
          origin + (cx - sourceCenterX) * finalScale,
          origin - (cy - sourceCenterY) * finalScale,
        ];
        const place: Point = [
          startPlace[0] + (endPlace[0] - startPlace[0]) * travelX,
          startPlace[1] + (endPlace[1] - startPlace[1]) * travelY,
        ];
        const scale = startScale + (finalScale - startScale) * move;
        const targetTransform = `translate(${place[0]} ${place[1]}) scale(${scale} ${-scale}) translate(${-cx} ${-cy})`;
        const ownTransform = `translate(${place[0]} ${place[1]}) scale(${scale} ${-scale}) translate(${-sx} ${-sy})`;
        const pairs = outlines[index];
        const morphing = !!own && !!pairs && pairs.every((pair) => pair);

        if (!own || move >= 1) {
          return (
            <g key={index} fill={color} transform={targetTransform}>
              {group.strokes.map((d, stroke) => <path key={stroke} d={d} />)}
            </g>
          );
        }
        if (move <= 0) {
          return (
            <g key={index} fill={color} transform={ownTransform}>
              {own.strokes.map((d, stroke) => <path key={stroke} d={d} />)}
            </g>
          );
        }
        if (!morphing || !pairs) {
          return (
            <g key={index} fill={color}>
              <g opacity={1 - move} transform={ownTransform}>
                {own.strokes.map((d, stroke) => <path key={stroke} d={d} />)}
              </g>
              <g opacity={move} transform={targetTransform}>
                {group.strokes.map((d, stroke) => <path key={stroke} d={d} />)}
              </g>
            </g>
          );
        }
        const ownScale = startScale;
        return (
          <g key={index} fill={color}>
            {pairs.map((pair, stroke) => {
              if (!pair) return null;
              const points = pair.target.map((target, point) => {
                const from = toScreen(pair.source[point], [sx, sy], ownScale, startPlace);
                const to = toScreen(target, [cx, cy], finalScale, endPlace);
                return [
                  from[0] + (to[0] - from[0]) * move,
                  from[1] + (to[1] - from[1]) * travelY,
                ] as Point;
              });
              return <path key={stroke} d={polygon(points)} />;
            })}
          </g>
        );
      })}
    </svg>
  );
}

function QuestionBoard({
  scene: q, index, count, frame, theme: t,
}: { scene: Scene; index: number; count: number; frame: number; theme: Theme }) {
  const timer = countdownValue(q, frame);
  const timerExit = countdownExitProgress(q, frame);
  const { move, mix, complete } = revealProgress(q, frame);
  const size = glyphSize(t.size);
  const stageY = t.gridTop + t.size / 2;
  const boardSize = size * 1.15;
  const layer = { ...at(540, stageY), width: boardSize, height: boardSize };
  const partSize = clueSize(t.size);
  const cardOpacity = Math.max(0, 1 - move * 2);
  // The two masks meet at a soft edge. Only that edge overlaps; neither full glyph ghosts over the other.
  const sweep = q.layout === 'lr' || q.layout === 'lr3' ? 'to right' : 'to bottom';
  const edge = mix * 108 - 4;
  const mask = (from: string, to: string) => `linear-gradient(${sweep}, ${from} ${edge - 4}%, ${to} ${edge + 4}%)`;
  const showRevealLabel = timerExit >= .5;
  return (
    <>
      <div style={{ ...row(428), gap: 16 }}>
        {Array.from({ length: count }, (_, n) => <span key={n} style={{
          width: 42, height: 6, borderRadius: 3, background: n === index ? t.red : t.accent,
          opacity: n <= index ? 1 : .24,
        }} />)}
      </div>
      <div style={{
        ...row(552), fontSize: 47, letterSpacing: 4, opacity: Math.abs(1 - 2 * timerExit),
        transform: `translateY(${12 * (showRevealLabel ? 1 - timerExit : -timerExit)}px)`,
      }}>
        {showRevealLabel ? '揭晓' : '拼成哪个字？'}
      </div>
      {move > 0 && (
        <div style={{ ...layer, opacity: move }}>
          <RiceGrid size={boardSize} theme={t} />
        </div>
      )}
      {q.glyph && q.glyph.groups.length === q.parts.length ? (
        <div style={layer}>
          {cardOpacity > 0 && q.parts.map((_, i) => {
            const { x, y } = partPose(q.layout, i, 0, t);
            return (
              <div key={i} style={at(boardSize / 2 + x, boardSize / 2 + y)}>
                <RiceGrid size={partSize * 1.44} theme={t} opacity={cardOpacity} />
              </div>
            );
          })}
          <StrokeParts glyph={q.glyph} layout={q.layout} move={move} boardSize={boardSize} theme={t} />
        </div>
      ) : <>
      {!complete && (
        <div style={{ ...layer, maskImage: mix > 0 ? mask('transparent', '#000') : undefined }}>
          {q.parts.map((part, i) => {
            const { x, y, fontSize } = partPose(q.layout, i, move, t);
            return (
              <div key={i} style={at(boardSize / 2 + x, boardSize / 2 + y)}>
                {cardOpacity > 0 && <RiceGrid size={partSize * 1.44} theme={t} opacity={cardOpacity} />}
                <span style={{ position: 'relative', display: 'block', color: t.accent, fontSize, lineHeight: 1 }}>{part}</span>
              </div>
            );
          })}
        </div>
      )}
      {mix > 0 && (
        <div aria-hidden={!complete || undefined} style={{ ...layer, maskImage: complete ? undefined : mask('#000', 'transparent') }}>
          <span style={{ ...at('50%', '50%'), color: t.title, fontSize: size, lineHeight: 1 }}>{q.answer}</span>
        </div>
      )}
      </>}
      {(timer !== null || (frame >= q.reveal && timerExit < 1)) &&
        <Timer value={timer ?? 1} exit={timerExit} exiting={timer === null} theme={t} />}
      {complete && <AnswerDetails scene={q} theme={t} />}
    </>
  );
}

export const Quiz: React.FC<{ movie: Movie }> = ({ movie: m }) => {
  const frame = useCurrentFrame();
  const t = m.theme;
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const [handle] = React.useState(() => delayRender('等待本地字体'));
  const labels = React.useMemo(() =>
    '小山芝士拆字识字挑战汉字第期题看部件猜汉字共每题秒你答对了几题本拼成哪个字揭晓组词？0123456789·/' +
    m.issue +
    m.scenes.map((s) => s.parts.join('') + s.answer + s.pinyin + s.meaning + (s.words?.join('') ?? '')).join('') +
    m.cues.map((c) => c.text).join(''), [m]);
  React.useEffect(() => {
    let active = true;
    Promise.all([
      document.fonts.load(`700 72px "${t.font}"`, labels),
      document.fonts.load('600 72px "EB Garamond"', labels),
    ]).then(() => {
      if (active) continueRender(handle);
    }).catch((error: unknown) => {
      if (active) cancelRender(error instanceof Error ? error : Error(String(error)));
    });
    return () => { active = false; };
  }, [cancelRender, continueRender, handle, labels, t.font]);

  const index = m.scenes.findIndex((s) => frame >= s.start && frame < s.end);
  const opening = m.cues.find((c) => c.kind === 'opening');
  const closing = m.cues.find((c) => c.kind === 'closing');
  const intro = frame < (m.scenes[0]?.start ?? openingEnd(opening));
  return (
    <AbsoluteFill style={{
      fontFamily: `"${t.font}", "PingFang SC", serif`, fontWeight: 700, color: t.title, background: t.timer,
    }}>
      {m.bg && <Img alt="" src={asset(m.bg)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
      <AbsoluteFill style={{ background: t.wash }} />
      {m.sound && <Audio src={asset(m.sound)} />}
      <Header issue={m.issue} theme={t} />
      {index < 0
        ? <Bookend intro={intro} count={m.scenes.length} text={intro ? opening?.text : closing?.text} theme={t} />
        : <QuestionBoard scene={m.scenes[index]} index={index} count={m.scenes.length} frame={frame} theme={t} />}
    </AbsoluteFill>
  );
};
