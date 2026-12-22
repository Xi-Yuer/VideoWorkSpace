import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { character, clue, type Character } from './character';

export type Status = 'pending' | 'accepted' | 'discarded';
export type LibraryEntry = { item: Character; status: Status; updated: string };
type Row = { payload: string; status: Status; updated: string };

export class Library {
  private readonly db: DatabaseSync;

  constructor(file = 'local/characters.sqlite') {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS characters (
        answer TEXT PRIMARY KEY NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'discarded')),
        updated TEXT NOT NULL
      ) STRICT;
    `);
  }

  close() {
    this.db.close();
  }

  entries(): LibraryEntry[] {
    const records = this.db.prepare('SELECT payload, status, updated FROM characters ORDER BY updated DESC, answer').all();
    return records.map((record) => {
      const { payload, status, updated } = record as unknown as Row;
      return { item: character(JSON.parse(payload)), status, updated };
    });
  }

  private transaction<T>(job: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = job();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  decide(raw: unknown, status: unknown) {
    if (status !== 'accepted' && status !== 'discarded') throw Error('请选择采纳或丢弃');
    const item = character(raw);
    return this.transaction(() => {
      if (status === 'accepted' && this.entries().some((entry) =>
        entry.status === 'accepted' && entry.item.answer !== item.answer && clue(entry.item) === clue(item)))
        throw Error('这组部件和排列已用于另一个答案，请先核对拆法');
      this.db.prepare(`
        INSERT INTO characters (answer, payload, status, updated) VALUES (?, ?, ?, ?)
        ON CONFLICT(answer) DO UPDATE SET payload = excluded.payload, status = excluded.status, updated = excluded.updated
      `).run(item.answer, JSON.stringify(item), status, new Date().toISOString());
      return this.entries();
    });
  }

  /** One transaction rechecks the latest history and records unseen suggestions as accepted for direct use. */
  storeSuggestions(items: Character[], known: Character[], exclude: string[], count: number) {
    return this.transaction(() => {
      const library = this.entries();
      const seen = new Set([...known.map((item) => item.answer), ...exclude, ...library.map(({ item }) => item.answer)]);
      const clues = new Set([
        ...known.map(clue),
        ...library.filter((entry) => entry.status !== 'discarded').map(({ item }) => clue(item)),
      ]);
      const added: Character[] = [];
      const rejected: Record<string, number> = {};
      const reject = (reason: string) => { rejected[reason] = (rejected[reason] ?? 0) + 1; };
      const insert = this.db.prepare("INSERT INTO characters (answer, payload, status, updated) VALUES (?, ?, 'accepted', ?)");
      const time = new Date().toISOString();
      for (const item of items) {
        const key = clue(item);
        if (seen.has(item.answer)) {
          reject('答案字已出现');
        } else if (clues.has(key)) {
          reject('相同部件和排列指向不同答案，待核');
        } else if (added.length < count) {
          insert.run(item.answer, JSON.stringify(item), time);
          added.push(item);
          seen.add(item.answer);
          clues.add(key);
        }
      }
      return { items: added, rejected, library: this.entries() };
    });
  }
}
