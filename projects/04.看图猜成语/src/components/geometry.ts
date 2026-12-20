// All boxes use the 1080 × 1920 design grid, independent of export scale.
export const geometry = {
  logo: { left: 32, top: 48, width: 132 },
  issue: { left: 0, top: 159, width: 1080, height: 46 },
  title: { left: 0, top: 232, width: 1080, height: 132 },
  progress: { left: 96, top: 376, width: 888, height: 60 },
  illustration: { left: 172, top: 448, width: 736, height: 552 },
  slots: { left: 96, top: 1080, width: 888, height: 204 },
  timer: { left: 466, top: 1340, width: 148, height: 148 },
  hint: { left: 126, top: 1320, width: 828, height: 148 },
  pinyin: { left: 96, top: 1018, width: 888, height: 56 },
  meaning: { left: 96, top: 1310, width: 888, height: 230 },
  recapRows: { left: 108, top: 610, width: 864, height: 734 },
} as const;

export function lowerBackgroundWash(dark: boolean) {
  const [middle, bottom] = dark ? ['#20140d40', '#20140d85'] : ['#fff8e83d', '#fff8e882'];
  return `linear-gradient(to bottom, transparent 51%, ${middle} 74%, ${bottom})`;
}
