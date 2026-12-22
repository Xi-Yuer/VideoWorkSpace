import '../bootstrap';
import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { coverOptions, dispatch, restorePreview, state } from './session';
import { resolveArtFile } from '../pipeline/art';

const port = Number(process.env.CHAR_MERGE_PORT || 4182);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('CHAR_MERGE_PORT 须为有效端口');
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const outdir = resolve('.cache/web');
const bundled = await build({
  entryPoints: ['src/web/main.tsx'], bundle: true, minify: true,
  outdir, write: false, assetNames: '[hash]',
  loader: { '.woff': 'file', '.woff2': 'file' },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const frontend = new Map(bundled.outputFiles.map((file) => ['/' + relative(outdir, file.path), file.contents]));
const index = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>拆字识字挑战 · 制作台</title><link rel="stylesheet" href="/main.css"></head>' +
  '<body><div id="root"></div><script src="/main.js"></script></body></html>';
const types: Record<string, string> = {
  '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
};

function respond(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json;charset=utf-8' }).end(JSON.stringify(body));
}

async function payload(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 50_000) throw Error('请求内容过长');
  }
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw Error('请求不是有效的 JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('无效的请求数据');
  return parsed;
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string) {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return res.writeHead(404).end();
  const size = stat.size;
  if (!size) return res.writeHead(404).end();
  const range = req.headers.range;
  let start = 0;
  let end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match?.[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else if (match?.[2]) {
      start = Math.max(0, size - Number(match[2]));
    } else {
      start = size;
    }
    if (start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end))
      return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': types[extname(file)], 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
  });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file, { start, end });
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy()).pipe(res);
}

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (!req.url?.startsWith('/') || req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
    return res.writeHead(403).end();
  try {
    const path = req.url.split('?')[0];
    if (req.method === 'POST' && path.startsWith('/api/')) {
      if (req.headers.origin !== origin || req.headers['content-type']?.split(';')[0] !== 'application/json')
        return res.writeHead(403).end();
      return respond(res, 200, await dispatch(path, await payload(req)));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    if (path === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : index);
    }
    if (path === '/api/state') return respond(res, 200, state());
    if (path === '/api/art') {
      const { searchParams } = new URL(req.url, origin);
      return respond(res, 200, coverOptions(searchParams.get('id'), searchParams.get('theme')));
    }
    if (path === '/api/preview') {
      const { searchParams } = new URL(req.url, origin);
      return respond(res, 200, restorePreview(searchParams.get('id'), searchParams.get('offline') !== 'false'));
    }
    const bundledFile = frontend.get(path);
    if (bundledFile) {
      res.writeHead(200, { 'Content-Type': types[extname(path)], 'Content-Length': bundledFile.byteLength });
      return res.end(req.method === 'HEAD' ? undefined : bundledFile);
    }
    if (/^\/generated\/[0-9a-f]{64}\.(png|wav)$/.test(path) || path === '/brand/xiaoshan-zhishi.png')
      return sendFile(req, res, 'public' + path);
    if (/^\/themes\/(ink-paper|dark-scroll)\/preview\.png$/.test(path) ||
        /^\/outputs\/covers\/[a-z][a-z0-9-]{0,63}\/[a-f0-9]{64}\.jpg$/.test(path) ||
        /^\/outputs\/workbench\/[a-z][a-z0-9-]{0,63}\/v\d+\/(video\.mp4|cover\.jpg)$/.test(path))
      return sendFile(req, res, path.slice(1));
    const art = resolveArtFile(path);
    if (art) return sendFile(req, res, art);
    return res.writeHead(404).end();
  } catch (error) {
    const message = error instanceof Error ? error.message : '制作请求失败';
    const safe = /Command failed|spawn .* ENOENT/.test(message)
      ? '媒体处理未完成，请检查 FFmpeg、ffprobe、Chrome 和所选语音。'
      : message.slice(0, 240);
    if (res.headersSent) return res.destroy();
    return respond(res, 400, { error: safe });
  }
}).listen(port, '127.0.0.1', () => console.log('拆字识字挑战 · ' + origin));
