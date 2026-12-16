import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveEpisode, deleteEpisode } from '../src/web/session';
import { json } from '../src/pipeline/content';

function sample(id: string, review: 'draft' | 'archived' = 'draft') {
  const words = ['犹豫', '尴尬', '嫉妒', '邋遢', '喷嚏'] as const;
  return {
    id,
    title: '提笔忘字挑战 第' + id.slice(5) + '期',
    audience: '大众',
    theme: 'ink-paper',
    review,
    items: words.map((word, i) => ({
      id: 'q' + (i + 1),
      word,
      meaning: '释义正文用于测试用例。',
      entry: {
        pos: '形容词',
        examples: [word + '模样', '他今天显得有些' + word + '。'],
        english: 'sample',
      },
      difficulty: i + 1,
      source: 'test',
    })),
  };
}

test('删除未归档期后重编号，归档期号锁定不可删', () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'dict-ep-'));
  try {
    mkdirSync(join(dir, 'content/episodes'), { recursive: true });
    mkdirSync(join(dir, 'content/batches'), { recursive: true });
    mkdirSync(join(dir, 'themes'), { recursive: true });
    cpSync(join(cwd, 'themes/ink-paper'), join(dir, 'themes/ink-paper'), { recursive: true });
    cpSync(join(cwd, 'node_modules'), join(dir, 'node_modules'), { recursive: true });
    writeFileSync(join(dir, 'content/episodes/dict-001.json'), JSON.stringify(sample('dict-001')) + '\n');
    writeFileSync(join(dir, 'content/episodes/dict-002.json'), JSON.stringify(sample('dict-002')) + '\n');
    writeFileSync(
      join(dir, 'content/episodes/dict-003.json'),
      JSON.stringify(sample('dict-003', 'archived')) + '\n',
    );
    writeFileSync(
      join(dir, 'content/batches/pilot.json'),
      JSON.stringify({ batch_id: 'pilot', episodes: ['dict-001', 'dict-002', 'dict-003'] }) + '\n',
    );
    process.chdir(dir);
    assert.throws(() => deleteEpisode('dict-003'), /归档/);
    archiveEpisode('dict-001');
    assert.equal(json('content/episodes/dict-001.json').review, 'archived');
    assert.throws(() => deleteEpisode('dict-001'), /归档/);
    deleteEpisode('dict-002');
    assert.equal(existsSync('content/episodes/dict-002.json'), false);
    assert.equal(existsSync('content/episodes/dict-001.json'), true);
    assert.equal(existsSync('content/episodes/dict-003.json'), true);
    assert.deepEqual(json('content/batches/pilot.json').episodes, ['dict-001', 'dict-003']);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('删除中间草稿后，未归档期填入空号', () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'dict-ep2-'));
  try {
    mkdirSync(join(dir, 'content/episodes'), { recursive: true });
    mkdirSync(join(dir, 'themes'), { recursive: true });
    cpSync(join(cwd, 'themes/ink-paper'), join(dir, 'themes/ink-paper'), { recursive: true });
    cpSync(join(cwd, 'node_modules'), join(dir, 'node_modules'), { recursive: true });
    writeFileSync(
      join(dir, 'content/episodes/dict-001.json'),
      JSON.stringify(sample('dict-001', 'archived')) + '\n',
    );
    writeFileSync(join(dir, 'content/episodes/dict-002.json'), JSON.stringify(sample('dict-002')) + '\n');
    writeFileSync(join(dir, 'content/episodes/dict-003.json'), JSON.stringify(sample('dict-003')) + '\n');
    process.chdir(dir);
    deleteEpisode('dict-002');
    assert.equal(existsSync('content/episodes/dict-001.json'), true);
    assert.equal(json('content/episodes/dict-001.json').review, 'archived');
    assert.equal(existsSync('content/episodes/dict-002.json'), true);
    assert.equal(json('content/episodes/dict-002.json').id, 'dict-002');
    assert.equal(existsSync('content/episodes/dict-003.json'), false);
    assert.match(readFileSync('content/episodes/dict-002.json', 'utf8'), /提笔忘字挑战 第002期/);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
