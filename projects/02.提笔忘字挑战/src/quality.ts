// Keep the editing canvas at 1080 x 1920. Chromium scales text and SVG at capture time.
export const profiles = {
  '4k': { label: '4K 超高清', scale: 2, width: 2160, height: 3840 },
  '1080p': { label: '1080p 全高清', scale: 1, width: 1080, height: 1920 },
} as const;
export type Quality = keyof typeof profiles;
export const defaultQuality: Quality = '4k';
export function parseQuality(value: unknown = defaultQuality): Quality {
  if (value !== '4k' && value !== '1080p') throw Error('导出画质请选择 4k 或 1080p');
  return value;
}
