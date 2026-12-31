import '../bootstrap';
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import { build } from 'esbuild';

import { cleanError, dispatch, productionStatus, state } from './session';

const port = Number(process.env.PICTURE_POETRY_WORKBENCH_PORT || 4183);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PICTURE_POETRY_WORKBENCH_PORT 不合法');
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const root = '.cache/web-' + port;
const types: Record<string, string> = {
  '.js': 'text/javascript;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain;charset=utf-8',
};
await build({
  entryPoints: ['src/web/main.tsx'],
  bundle: true,
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  assetNames: '[hash]',
  outdir: root,
  loader: { '.woff': 'file', '.woff2': 'file' },
});
const page =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1"><title>看图猜诗词 · 制作台</title>' +
  '<link rel="stylesheet" href="/main.css"></head><body><div id="root"></div><script src="/main.js"></script></body></html>';

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  const json = (body: unknown, status = 200) =>
    res
      .writeHead(status, { 'Content-Type': 'application/json;charset=utf-8' })
      .end(JSON.stringify(body ?? null));
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url?.split('?')[0] || '';
  try {
    const api = /^\/api\/([a-z-]+)$/.exec(path);
    if (api && req.method === 'POST') {
      if (
        req.headers.origin !== origin ||
        !/^application\/json(?:$|;)/i.test(req.headers['content-type'] || '')
      ) {
        res.writeHead(403).end();
        return;
      }
      const max = ['logo', 'image-upload'].includes(api[1]) ? 14_500_000 : 900_000;
      if (Number(req.headers['content-length'] || 0) > max) {
        json({ error: '请求过长' }, 413);
        return;
      }
      let text = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        text += chunk;
        if (text.length > max) {
          json({ error: '请求过长' }, 413);
          return;
        }
      }
      const b = JSON.parse(text);
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw Error('请求参数不合法');
      json(await dispatch(api[1], b));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    if (path === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end(page);
      return;
    }
    if (path === '/api/state') {
      json(state());
      return;
    }
    if (path === '/api/production') {
      json(productionStatus());
      return;
    }

    const localPath = /^\/(main\.(js|css)|[\w-]+\.woff2?)$/.test(path)
      ? root + path
      : /^\/(?:generated\/[a-zA-Z0-9_-]+|brand\/[a-z0-9-]+|fixtures\/(?:[a-z0-9-]+\/)?[a-z0-9-]+)\.(png|jpe?g|webp|wav|mp3)$/.test(
            path,
          )
        ? 'public' + path
        : /^\/(?:themes\/[a-z0-9-]+\/preview\.png|outputs\/[a-z0-9-]+\/[a-z0-9-]+\/v\d+\/(?:video\.mp4|cover\.jpg|caption\.txt))$/.test(
              path,
            )
          ? path.slice(1)
          : '';
    let size = 0;
    try {
      if (localPath) size = statSync(localPath).size;
    } catch {
      /* missing */
    }
    if (!localPath || !size) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', types[extname(localPath)] || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? (range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))) : 0;
    const end = range?.[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end || (req.headers.range && (!range || !(range[1] || range[2])))) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
      return;
    }
    if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', end - start + 1);
    res.writeHead(range ? 206 : 200);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = createReadStream(localPath, { start, end });
    stream.on('error', () => res.destroy()).pipe(res);
    res.on('close', () => stream.destroy());
  } catch (error) {
    if (!res.headersSent) json({ error: cleanError(error) }, 400);
    else res.destroy();
  }
}).listen(port, '127.0.0.1', () => console.log('看图猜诗词 · ' + origin));
