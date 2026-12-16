import '../bootstrap';
import { wordHistory } from '../providers/word-history';
import { createServer } from 'node:http';
import { existsSync, createReadStream, statSync } from 'node:fs';
import { build } from 'esbuild';
import { extname } from 'node:path';
import {
  archiveEpisode,
  artAction,
  configure,
  deleteEpisode,
  draft,
  restoreProgress,
  pastScripts,
  reuseHost,
  locked,
  preview,
  previewVoice,
  publishLocal,
  resolveArtFile,
  suggest,
  replaceWord,
  rewriteCue,
  saveEpisode,
  state,
} from './session';

const port = Number(process.env.WORKBENCH_PORT || 4178);
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const root = '.cache/web';
await build({
  entryPoints: ['src/web/main.tsx'],
  bundle: true,
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  assetNames: '[hash]',
  outdir: root,
  loader: { '.woff': 'file', '.woff2': 'file' },
});
const index =
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>单字认读挑战 · 制作台</title><link rel="stylesheet" href="/main.css"><div id="root"></div><script src="/main.js"></script></html>';
const types: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const lightArt = new Set(['list', 'prompt', 'select', 'delete', 'reuse', 'default-prompt']);

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url?.split('?')[0] ?? '';
  try {
    if (req.method === 'POST' && path.startsWith('/api/')) {
      if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') {
        res.writeHead(403).end();
        return;
      }
      let text = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 50000) throw Error('请求过长');
      }
      const b = JSON.parse(text);
      const result = await dispatch(path, b);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405).end();
      return;
    }
    if (path === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end(index);
      return;
    }
    if (path === '/api/word-history') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(wordHistory()));
      return;
    }
    if (path === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state()));
      return;
    }
    const art = path.match(/^\/art\/([a-z0-9-]+)\/([a-f0-9]{16}\.png)$/);
    const file = /^\/(main\.(js|css)|[\w-]+\.woff2?)$/.test(path)
      ? root + path
      : /^\/generated\/[a-f0-9]{64}\.(png|wav)$/.test(path) ||
          /^\/brand\/[a-z0-9-]+\.(png|jpe?g|webp)$/.test(path)
        ? 'public' + path
        : art
          ? resolveArtFile(art[1], art[2])
          : /^\/themes\/[a-z0-9-]+\/preview\.png$/.test(path) ||
              /^\/outputs\/workbench\/[a-z0-9-]+\/v\d+\/(video\.mp4|cover\.jpg)$/.test(path)
            ? path.slice(1)
            : '';
    if (!file || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const size = statSync(file).size;
    res.setHeader('Content-Type', types[extname(file)]);
    res.setHeader('Accept-Ranges', 'bytes');
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = Number(range?.[1] || 0),
      end = Math.min(size - 1, Number(range?.[2] || size - 1));
    if (start > end) {
      res.writeHead(416).end();
      return;
    }
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    res.setHeader('Content-Length', end - start + 1);
    res.writeHead(range ? 206 : 200);
    createReadStream(file, { start, end }).pipe(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : '请求失败';
    res.writeHead(400, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        error: message.includes('Command failed')
          ? '媒体处理失败，请检查本机 FFmpeg 和语音配置。'
          : message.slice(0, 200),
      }),
    );
  }
}).listen(port, '127.0.0.1', () => console.log('单字认读挑战 · ' + origin));

async function dispatch(path: string, b: any) {
  switch (path) {
    case '/api/settings':
      return configure(b);
    case '/api/voice-preview':
      return previewVoice(b.speaker);
    case '/api/save':
      return saveEpisode(b.id, b.words, b.theme, b.create === true, b.meanings, b.selection, b.entries, b.targets);
    case '/api/episode':
      if (b.action === 'archive') return archiveEpisode(b.id);
      if (b.action === 'delete') return locked(async () => deleteEpisode(b.id), '删期重编号');
      throw Error('未知期管理操作');
    case '/api/art':
      if (lightArt.has(b.action)) return artAction(b.action, b.id, b.theme, b);
      return locked(() => artAction(b.action, b.id, b.theme, b), '配图');
    case '/api/vocabulary':
      return locked(() => suggest(b.topic, b.words, b.exclude, b.resume), '选词');
    case '/api/replace-word':
      return locked(() => replaceWord(b.exclude, b.topic), '换词');
    case '/api/rewrite-cue':
      return locked(() => rewriteCue(b.id, b.kind, b.keep, b.token), '重写台词');
    case '/api/past-scripts':
      return pastScripts(b.id);
    case '/api/reuse-host':
      return reuseHost(b.id, b.copy, b.demo === true);
    case '/api/progress':
      return restoreProgress(b.id);
    case '/api/draft':
      return locked(() => draft(b.id, b.demo === true), '写稿');
    case '/api/preview':
      return locked(() => preview(b.token, b.copy), '预览合成');
    case '/api/export':
      return locked(() => publishLocal(b.preview, b.quality), '导出视频');
    default:
      throw Error('未知操作');
  }
}
