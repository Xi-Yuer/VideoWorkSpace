import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { archiveEpisode, batchIds, deleteEpisode, episode, episodes, json, load, nextId, save, saveEpisode, usedQuestions } from '../src/pipeline/content';

const originals = ['merge-001', 'merge-002'].map((id) => episode(json(`local/deleted-episodes/${id}.json`)));

test('归档不更改审核状态；删除更新批次并保留成片和历史字，期号可以重新使用', () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'char-merge-episode-life-'));
  try {
    process.chdir(dir);
    for (const project of originals) save(`content/episodes/${project.id}.json`, project);
    save('themes/ink-paper/theme.json', {});
    save('themes/dark-scroll/theme.json', {});
    save('content/batches/pilot.json', { batch_id: 'pilot', episodes: originals.map(({ id }) => id) });
    const [first, second] = originals;
    save(`outputs/workbench/${second.id}/v001/manifest.json`, { kept: true });

    archiveEpisode(first.id, true);
    assert.equal(load(first.id).raw.archived, true);
    assert.equal(load(first.id).raw.review, first.review);
    assert.throws(() => saveEpisode(first, false), /先取消归档/);
    archiveEpisode(first.id, false);
    assert.equal(load(first.id).raw.archived, undefined);
    saveEpisode(first, false);
    saveEpisode(second, true);

    archiveEpisode(second.id, true);
    assert.deepEqual(deleteEpisode(second.id).unupdated, []);
    assert.deepEqual(batchIds('pilot'), [first.id]);
    assert.deepEqual(episodes().map(({ id }) => id), [first.id]);
    assert.equal(nextId(episodes()), 'merge-002');
    assert.deepEqual(saveEpisode(second, true).id, second.id);
    assert.ok(usedQuestions().some(({ answer }) => answer === second.items[0].answer));
    assert.equal(existsSync(`outputs/workbench/${second.id}/v001/manifest.json`), false);
    const archives = readdirSync('local/deleted-episodes').filter((name) => name.startsWith(`${second.id}-`) && name.endsWith('-assets'));
    assert.equal(archives.length, 1);
    assert.equal(json(`local/deleted-episodes/${archives[0]}/outputs/workbench/${second.id}/v001/manifest.json`).kept, true);

    deleteEpisode(second.id);
    deleteEpisode(first.id);
    assert.equal(nextId(episodes()), 'merge-001');
    assert.deepEqual(saveEpisode(first, true).id, first.id);
    deleteEpisode(first.id);
    assert.equal(usedQuestions().filter(({ answer }) => answer === first.items[0].answer).length, 2);
    assert.throws(() => batchIds('pilot'), /非空|没有可制作/);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
