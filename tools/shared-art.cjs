const { createHash, randomUUID } = require('node:crypto');
const {
  copyFileSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync,
} = require('node:fs');
const { basename, dirname, join } = require('node:path');

const root = dirname(__dirname);
const projects = join(root, 'projects');
const library = join(root, 'local', 'shared-art');
const artId = /^[a-f0-9]{16}$/;
const artFile = /^[a-f0-9]{16}\.png$/;
const boardId = /^[a-z0-9-]+$/;
const directories = (path) => names(path).filter(entry => entry.isDirectory()).map(entry => entry.name);

function names(path) {
  try { return readdirSync(path, { withFileTypes: true }); } catch { return []; }
}

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

function isFile(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function valid(item) {
  return item && typeof item.id === 'string' && artId.test(item.id) && item.file === `${item.id}.png` &&
    (item.provider === 'bailian' || item.provider === 'volcengine') &&
    ['prompt', 'model', 'created'].every(key => typeof item[key] === 'string');
}

function list(onlyId) {
  const found = new Map();
  const add = (item, path) => {
    if (!found.has(item.id) && isFile(path)) found.set(item.id, { item, path });
  };
  const records = onlyId ? [`${onlyId}.json`] : names(library).map(entry => entry.name);
  for (const record of records) {
    if (!/^[a-f0-9]{16}\.json$/.test(record)) continue;
    const item = readJson(join(library, record));
    if (valid(item) && record === `${item.id}.json`) add(item, join(library, item.file));
  }
  // Read legacy boards in place, including episodes that predate the per-project library.
  const nested = [];
  for (const project of directories(projects).filter(name => /^\d{2}\./.test(name))) {
    const art = join(projects, project, 'local/art');
    const boards = directories(art).filter(name => boardId.test(name));
    const boardData = (id) => readJson(join(art, id, 'manifest.json'));
    for (const id of boards.sort((a, b) => Number(b === 'library') - Number(a === 'library'))) {
      const board = boardData(id);
      if (Array.isArray(board?.items)) {
        for (const item of board.items) {
          if (!valid(item) || found.has(item.id)) continue;
          const path = join(art, id, item.file);
          const legacyLibrary = join(art, 'library', item.file);
          add({ ...item, project, theme: item.theme ?? (board.theme === 'library' ? undefined : board.theme) },
            isFile(path) ? path : legacyLibrary);
        }
      }
      // 拆字识字挑战按期号和主题分两层保存背景。
      for (const theme of directories(join(art, id)).filter(name => boardId.test(name))) {
        const themed = readJson(join(art, id, theme, 'manifest.json'));
        if (!Array.isArray(themed?.items)) continue;
        for (const item of themed.items) {
          if (!item || typeof item.id !== 'string' || !/^[a-f0-9]{64}$/.test(item.id) ||
              (item.provider !== 'bailian' && item.provider !== 'volcengine') ||
              !['prompt', 'model', 'created'].every(key => typeof item[key] === 'string')) continue;
          const path = join(art, id, theme, `${item.id}.png`);
          if (isFile(path)) nested.push({
            item: { ...item, sourceId: item.id, file: `${item.id}.png`, project, theme: item.theme ?? theme },
            path,
          });
        }
      }
    }
  }

  if (nested.length) {
    const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
    const contents = new Map([...found.values()].map(entry => [digest(entry.path), entry.item.id]));
    for (const { item, path } of nested.sort((a, b) => a.item.created.localeCompare(b.item.created))) {
      const content = digest(path);
      if (contents.has(content)) continue;
      let alias = item.id.slice(0, 16);
      // Earlier projects only accept 16-character image IDs.
      if (found.has(alias)) alias = content.slice(0, 16);
      for (let n = 0; found.has(alias); n++)
        alias = createHash('sha256').update(`${content}:${n}`).digest('hex').slice(0, 16);
      const shared = { ...item, id: alias, file: `${alias}.png` };
      found.set(alias, { item: shared, path });
      contents.set(content, alias);
    }
  }
  return [...found.values()].filter(({ item }) => !onlyId || item.id === onlyId);
}

function writeOnce(path, fill) {
  if (isFile(path)) return;
  const temp = join(library, `${randomUUID()}.tmp`);
  try {
    fill(temp);
    try { linkSync(temp, path); } catch (error) {
      if (error.code !== 'EEXIST' || !isFile(path)) throw error;
    }
  } finally {
    rmSync(temp, { force: true });
  }
}

module.exports = {
  list,
  archived(file) {
    if (!artFile.test(file)) return '';
    const path = join(library, file);
    return isFile(path) ? path : '';
  },
  resolve(file) {
    return artFile.test(file) ? list(file.slice(0, -4))[0]?.path ?? '' : '';
  },
  remember(item, path) {
    if (!valid(item)) return false;
    const existing = list(item.id)[0];
    if (existing && isFile(existing.path) &&
        !readFileSync(existing.path).equals(readFileSync(path))) return false;
    mkdirSync(library, { recursive: true });
    writeOnce(join(library, item.file), temp => copyFileSync(path, temp));
    writeOnce(join(library, `${item.id}.json`), temp => writeFileSync(temp, JSON.stringify({
      ...item, project: item.project ?? basename(process.cwd()),
    })));
    return true;
  },
};
