import { mkdirSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { json } from '../pipeline/content';

type Draw = {
  mode: string;
  created: string;
  items?: { word: string }[];
  item?: { word: string };
};

function withHistory<T>(run: (db: DatabaseSync) => T): T {
  mkdirSync('local/vocabulary', { recursive: true });
  const db = new DatabaseSync('local/word-history.sqlite');
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS draws (
      file TEXT PRIMARY KEY, created TEXT NOT NULL, mode TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS words (
      file TEXT NOT NULL, word TEXT NOT NULL, PRIMARY KEY(file, word)
    );
    BEGIN IMMEDIATE`);
    const result = run(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}

function insert(db: DatabaseSync, file: string, row: Draw) {
  db.prepare('INSERT OR IGNORE INTO draws VALUES (?, ?, ?)').run(file, row.created, row.mode);
  if (row.mode !== 'suggest' && row.mode !== 'replace') return;
  const add = db.prepare('INSERT OR IGNORE INTO words VALUES (?, ?)');
  for (const item of row.items ?? (row.item ? [row.item] : [])) add.run(file, item.word);
}

export function wordHistory() {
  return withHistory((db) => {
    // Recover pre-SQLite records and any JSON saved just before an interrupted index update.
    const known = new Set(db.prepare('SELECT file FROM draws').all().map((r) => r.file));
    for (const file of readdirSync('local/vocabulary')) {
      if (file.endsWith('.json') && !known.has(file)) {
        insert(db, file, json('local/vocabulary/' + file));
      }
    }
    return db
      .prepare(`SELECT word, count(*) AS hits, max(created) AS latest
                FROM words JOIN draws USING(file)
                GROUP BY word ORDER BY latest DESC, word`)
      .all()
      .map((r) => ({ word: String(r.word), hits: Number(r.hits), latest: String(r.latest) }));
  });
}

export function recordDraw(file: string, row: Draw) {
  withHistory((db) => insert(db, file, row));
}
