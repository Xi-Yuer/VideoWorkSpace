import React from 'react';
import type { Episode } from '../pipeline/content';
import type { Illustration } from '../pipeline/illustrations';

export function ContentReview({ episode, images, disabled, edit, note, changeNote, save }: {
  episode: Episode; images: Illustration[]; disabled: boolean; edit: (index: number) => void;
  note: string; changeNote: (value: string) => void; save: (review: 'checked' | 'draft') => void;
}) {
  const rows = Array.from({ length: 5 }, (_, index) => {
    const q = episode.items[index];
    const pending = !q?.source?.trim() || /待核|待查/.test(q.source + q.sourceNote);
    const image = images.find(item => item.id === q?.imageId);
    return { q, pending, image };
  });
  return <section id="content-review" className="content-review" aria-labelledby="content-review-title">
    <div className="row gap">
      <h3 id="content-review-title">内容审核</h3>
      <span className={'status ' + episode.review}>{episode.review === 'checked' ? '已核' : episode.review === 'archived' ? '已归档' : '待核'}</span>
    </div>
    <p>逐题核对成语、拼音、释义和出处。题图核验另计，不会因内容已核而自动通过。</p>
    <ul className="review-rows">{rows.map(({ q, pending, image }, index) => <li key={index}>
      <button type="button" className="plain" onClick={() => edit(index)}>第 {index + 1} 题 · {q?.idiom || '未填写'}</button>
      <span>{pending ? '出处待核' : '已填出处'}</span>
      <span>{!image ? '未选题图' : image.checked ? '题图已核' : '题图待核'}</span>
    </li>)}</ul>
    <label className="setting">核对依据
      <textarea value={note} onChange={e => changeNote(e.target.value)} maxLength={800}
        placeholder="例如：核对辞书版本、条目及拼音、释义。" disabled={disabled} />
    </label>
    <div className="tools wrap">
      <button type="button" className="primary" disabled={disabled || !note.trim() || rows.some(row => row.pending)}
        onClick={() => save('checked')}>保存并标为已核</button>
      <button type="button" className="small" disabled={disabled} onClick={() => save('draft')}>
        {episode.review === 'checked' ? '退回待核' : '保存为待核'}
      </button>
    </div>
    {rows.some(row => row.pending) && <p>先补齐待核出处并更新相应备注，才能标为已核。</p>}
  </section>;
}
