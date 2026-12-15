import { drawFive } from '../question-mix';
import React, { useState } from 'react';
import { LoaderCircle, Sparkles, X } from 'lucide-react';
import type { Candidate } from '../providers/vocabulary';

export type Selection = { id: string; topic: string; summary: string; items: Candidate[]; scene: string };
export function Picker({
  cost,
  request,
  apply,
  close,
}: {
  cost: number;
  request: (topic: string, resume?: string) => Promise<Selection>;
  apply: (s: Selection) => void;
  close: () => void;
}) {
  const [topic, setTopic] = useState('');
  const [batch, setBatch] = useState<Selection>();
  const [choices, choose] = useState<Candidate[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const resume = batch && batch.topic === topic && batch.items.length < 5 ? batch.id : undefined;
  async function generate() {
    wait(true);
    fail('');
    try {
      const next = await request(topic, resume);
      setBatch(next);
      choose(resume ? choices.flatMap(old => next.items.filter(x => x.word === old.word && x.target === old.target)) : []);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="overlay">
      <section className="modal picker" role="dialog" aria-modal="true" aria-label="按主题挑选">
        <div className="row">
          <h2>
            <Sparkles />
            按主题挑选
          </h2>
          <button disabled={busy} className="icon" onClick={close} aria-label="关闭">
            <X />
          </button>
        </div>
        <p>
          DeepSeek 同时生成词语和完整词条，避开已采用的题目和当前题单，未采用的候选不记入历史。每次预留不超过 ¥{Math.ceil(cost * 1000) / 1000}。
        </p>
        <div className="tools row">
          {['双字词', '三字词', '四字成语'].map(label => (
            <button type="button" className="plain" key={label} disabled={busy}
              onClick={() => setTopic(label)}>{label}</button>
          ))}
        </div>
        <form
          className="topic"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void generate();
          }}
        >
          <input
            autoFocus
            aria-label="选题方向"
            disabled={busy}
            maxLength={40}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="选题方向，如日常动作、情绪或四字成语"
          />
          <button disabled={busy} type="submit" className="primary">
            {busy ? (
              <>
                <LoaderCircle className="spin" />
                选词中
              </>
            ) : resume ? '保留并补题' : batch ? (
              '换一批'
            ) : (
              '生成候选词'
            )}
          </button>
        </form>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {batch && (
          <>
            <p role="status">{batch.summary} 当前有 {batch.items.length} 题可选。
              {batch.items.length < 5 && '可保留合格题再补一批。'}
            </p>
            <div className="row">
              <h3>按出题顺序选择五个词</h3>
              <button
                className="plain"
                disabled={busy || batch.items.length < 5}
                onClick={() => {
                  const candidates = [...batch.items];
                  for (let n = candidates.length; n > 1; n--) {
                    const i = Math.floor(Math.random() * n);
                    [candidates[n - 1], candidates[i]] = [candidates[i], candidates[n - 1]];
                  }
                  choose(drawFive(candidates).available);
                }}
              >
                随机选五个
              </button>
            </div>
            <div className="candidates">
              {batch.items.map((c) => {
                const pos = choices.indexOf(c);
                return (
                  <button
                    key={c.word}
                    className={pos >= 0 ? 'chosen' : ''}
                    aria-pressed={pos >= 0}
                    disabled={busy || (pos < 0 && choices.length === 5)}
                    onClick={() => choose(pos >= 0 ? choices.filter((v) => v !== c) : [...choices, c])}
                  >
                    <b>{c.target} · {c.word}</b>
                    <span>{c.pinyin}</span>
                    <i>{pos >= 0 ? pos + 1 : '+'}</i>
                    <small>
                      {c.entry.pos} · {c.meaning}
                    </small>
                    <small>{c.focus}</small>
                  </button>
                );
              })}
            </div>
            <footer>
              <div>{choices.map((c) => c.word).join('、') || '尚未选择'}</div>
              <button
                className="primary"
                disabled={busy || choices.length !== 5}
                onClick={() => apply({ ...batch, items: choices })}
              >
                使用词单 {choices.length}/5
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}

const scenes = [
  '山间雨刚停，石桥下的溪流绕过一簇野菊',
  '秋日书院窗前，几片银杏叶落在空白的卷轴旁',
  '远山薄雪，红梅一枝探过院墙，小径渐远',
  '池塘荷叶上聚着雨珠，蜻蜓停在一角',
  '月下江南水巷，一盏渔灯映在缓缓荡开的水纹里',
  '竹影掠过砚台，毛笔搁在山形笔架上',
];
export function artIdea(theme: string, previous: string, scene?: string) {
  const idx = scenes.findIndex((s) => previous.includes(s));
  const image =
    scene || scenes[idx < 0 ? Math.floor(Math.random() * scenes.length) : (idx + 1) % scenes.length];
  const style =
    theme === 'dark-scroll'
      ? '深褐色宣纸上的暗金山水，细腻金箔勾线，中部底色深沉均匀'
      : '暖白宣纸上的浅色青绿水墨，笔触轻盈，中部底色明亮均匀';
  return (
    '竖屏 9:16，' +
    style +
    '。画面下方四分之一描绘「' +
    image +
    '」。主体靠下，顶部和中部大面积留白，边角少量点缀。不要文字、印章、边框、水印或标志。'
  );
}
