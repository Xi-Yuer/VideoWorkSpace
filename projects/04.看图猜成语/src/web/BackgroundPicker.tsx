import React, { useEffect, useState } from 'react';
import { Check, Dices, ImagePlus } from 'lucide-react';
import type { artPublic } from '../pipeline/art';
import { artIdea, composeArt, places, styles } from './art-idea';

export type Backgrounds = ReturnType<typeof artPublic>;
export type BackgroundAction = 'prompt' | 'default-prompt' | 'generate' | 'select' | 'reuse' | 'delete';
const groups = [...new Set(places.map(p => p[0]))];

export function BackgroundPicker({ theme, data, local, prompt, setPrompt, act }: {
  theme: string; data?: Backgrounds; local: boolean; prompt: string;
  setPrompt: (value: string) => void;
  act: (action: BackgroundAction, picture?: string, variation?: boolean) => void;
}) {
  const [group, setGroup] = useState<(typeof groups)[number]>(groups[0]);
  const activePlace = places.find(p => prompt.includes(p[2]));
  const style = styles.findIndex(([name]) => prompt.includes(name));
  useEffect(() => { if (activePlace) setGroup(activePlace[0]); }, [activePlace]);
  const items = [...(data?.items ?? []), ...(data?.library ?? [])].sort((a, b) =>
    Number(b.id === data?.selected) - Number(a.id === data?.selected) ||
    Number(b.theme === theme) - Number(a.theme === theme));
  const price = data?.price ? ` · ¥${data.price}` : '';
  return <section className="background-picker" id="background-picker">
    <div className="row gap">
      <h3>封面与背景</h3>
      <div className="tools wrap">
        <button type="button" className="plain" onClick={() => setPrompt(artIdea(theme, prompt))}><Dices />换个灵感</button>
        <button type="button" className="plain" onClick={() => act('default-prompt')}>主题原稿</button>
      </div>
    </div>
    <div className="art-picker">
      <div className="row"><b>画法</b><small>12 种画法 × 24 个场景</small></div>
      <div className="art-chips">{styles.map(([name, detail], i) =>
        <button key={name} type="button" title={detail} aria-pressed={i === style}
          onClick={() => setPrompt(composeArt(theme, i, activePlace?.[2] ?? places.find(p => p[0] === group)![2]))}>{name}</button>)}</div>
      <div className="art-chips">{groups.map(name =>
        <button key={name} type="button" aria-pressed={name === group} onClick={() => setGroup(name)}>{name}</button>)}</div>
      <div className="art-scenes">{places.filter(p => p[0] === group).map(([, name, scene]) =>
        <button key={name} type="button" title={scene} aria-pressed={activePlace?.[2] === scene}
          onClick={() => setPrompt(composeArt(theme, Math.max(0, style), scene))}>{name}</button>)}</div>
    </div>
    <label className="prompt">背景提示词<textarea value={prompt} maxLength={4000} onChange={e => setPrompt(e.target.value)} /></label>
    <div className="tools wrap">
      <button type="button" className="small" onClick={() => act('generate')}><ImagePlus />{local ? '使用本机主题图' : `生成配图${price}`}</button>
      {!local && items.some(p => p.prompt === prompt.trim()) && <button type="button" className="plain"
        onClick={() => act('generate', undefined, true)}>同提示词另生成{price}</button>}
      <button type="button" className="plain" onClick={() => act('prompt')}>保存提示词</button>
    </div>
    <h3>封面与背景图库{data ? ` · ${items.length} 张` : ''}</h3>
    <p>工作区各栏目共用 AI 无字底图，同主题优先显示。选用只影响本期，不重新生图，也不影响逐题插画。</p>
    {!data && <p>正在读取图库…</p>}
    <div className="art-grid">
      <div className={'art-card' + (!data?.selected ? ' on' : '')}>
        <button type="button" className="art-thumb" onClick={() => act('select', '')} aria-label="使用主题原图">
          <img alt="" src={`/themes/${theme}/preview.png`} />{!data?.selected && <b><Check /></b>}
        </button>
        <button type="button" className="plain" onClick={() => act('select', '')}>主题原图</button>
      </div>
      {items.map(item => {
        const own = data?.items.some(p => p.id === item.id);
        const choose = () => act(own ? 'select' : 'reuse', item.id);
        return <div key={item.id} className={'art-card' + (item.id === data?.selected ? ' on' : '')}>
          <button type="button" className="art-thumb" onClick={choose} title={item.prompt}>
            <img src={item.url} alt="共享背景" loading="lazy" />
            {item.id === data?.selected && <b><Check /></b>}
            <small>{item.project ? `${item.project.replace(/^\d+\./, '')} · ` : ''}{item.theme === 'dark-scroll' ? '暗金书卷' : item.theme === 'ink-paper' ? '浅色水墨' : '共享背景'}{item.id === data?.selected ? ' · 本期使用' : ''}</small>
          </button>
          <div className="art-actions">
            <button type="button" className="plain" onClick={choose}>{own ? '选用' : '复用'}</button>
            <button type="button" className="plain" onClick={() => setPrompt(item.prompt)}>提示词</button>
            {own && <button type="button" className="plain" onClick={() => act('delete', item.id)}>移出本期</button>}
          </div>
        </div>;
      })}
    </div>
  </section>;
}
