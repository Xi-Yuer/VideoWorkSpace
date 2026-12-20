import React, { useState } from 'react';
import { styles, places, composeArt } from './art-idea';

const groups = [...new Set(places.map((p) => p[0]))];

export function ArtPicker({
  theme,
  prompt,
  update,
}: {
  theme: string;
  prompt: string;
  update: (v: string) => void;
}) {
  const [category, select] = useState<string>('');
  const activeStyle = styles.findIndex(([name]) => prompt.includes(name));
  const activePlace = places.findIndex(([, , scene]) => prompt.includes(scene));
  React.useEffect(() => {
    if (activePlace >= 0) select(places[activePlace][0]);
  }, [activePlace]);
  const scene = prompt.match(/描绘「([^」]+)」/)?.[1];
  const activeCategory = category || places[activePlace]?.[0] || groups[0];
  const first = places.find((p) => p[0] === activeCategory)!;
  return (
    <div className="art-picker">
      <div className="row">
        <b>画法</b>
        <small>12 种画法 × 24 个场景</small>
      </div>
      <div className="art-chips">
        {styles.map(([name, detail], i) => (
          <button
            type="button"
            key={name}
            title={detail}
            aria-pressed={i === activeStyle}
            onClick={() => update(composeArt(theme, i, scene || first[2]))}
          >
            {name}
          </button>
        ))}
      </div>
      {activeStyle >= 0 && <p>{styles[activeStyle][1]}</p>}
      <div className="art-groups">
        {groups.map((group) => (
          <button
            type="button"
            key={group}
            onClick={() => select(group)}
            aria-pressed={group === activeCategory}
          >
            {group}
          </button>
        ))}
      </div>
      <div className="art-places">
        {places.map(
          ([group, name, detail], i) =>
            group === activeCategory && (
              <button
                type="button"
                key={name}
                aria-pressed={activePlace === i}
                onClick={() => update(composeArt(theme, Math.max(0, activeStyle), detail))}
              >
                <strong>{name}</strong>
                <span>{detail}</span>
              </button>
            ),
        )}
      </div>
      <p>点选画法或场景会更新下方提示词，可继续编辑。点击「生成配图」才会调用生图服务。</p>
    </div>
  );
}
