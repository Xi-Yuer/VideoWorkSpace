const { randomUUID } = require('node:crypto');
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
  if (onlyId && found.has(onlyId)) return [...found.values()];

  // Read legacy boards in place, including episodes that predate the per-project library.
  for (const project of directories(projects).filter(name => /^\d{2}\./.test(name))) {
    const art = join(projects, project, 'local/art');
    const boards = directories(art).filter(name => boardId.test(name));
    const boardData = (id) => readJson(join(art, id, 'manifest.json'));
    for (const id of boards.sort((a, b) => Number(b === 'library') - Number(a === 'library'))) {
      const board = boardData(id);
      if (!Array.isArray(board?.items)) continue;
      for (const item of board.items) {
        if (!valid(item) || (onlyId && onlyId !== item.id) || found.has(item.id)) continue;
        const path = join(art, id, item.file);
        const legacyLibrary = join(art, 'library', item.file);
        add({ ...item, project, theme: item.theme ?? (board.theme === 'library' ? undefined : board.theme) },
          isFile(path) ? path : legacyLibrary);
      }
    }
  }
  return [...found.values()];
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
    mkdirSync(library, { recursive: true });
    writeOnce(join(library, item.file), temp => copyFileSync(path, temp));
    writeOnce(join(library, `${item.id}.json`), temp => writeFileSync(temp, JSON.stringify({
      ...item, project: item.project ?? basename(process.cwd()),
    })));
    return true;
  },
};
