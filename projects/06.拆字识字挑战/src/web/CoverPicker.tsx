import { Check, Dices, ImagePlus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ArtBoard } from '../pipeline/art';
import './cover-picker.css';

type Props = { id: string; theme: string; disabled?: boolean; onChange: () => void };
type Action = { action: 'prompt'; prompt: string }
  | { action: 'generate'; prompt: string; variation?: boolean }
  | { action: 'select'; item: string | null }
  | { action: 'reuse'; item: string };

const scenes = [
  '山间雨后，石桥下的溪流绕过一簇野菊',
  '秋日书院窗前，几片银杏叶落在空白卷轴旁',
  '薄雪远山，一枝红梅探出院墙',
  '池塘荷叶积着雨珠，蜻蜓停在一角',
  '月下江南水巷，渔灯映入水纹',
  '竹影掠过砚台，毛笔搁在山形笔架上',
];

function idea(theme: string, previous: string) {
  const index = scenes.findIndex((scene) => previous.includes(scene));
  const scene = scenes[index < 0 ? Math.floor(Math.random() * scenes.length) : (index + 1) % scenes.length];
  const style = theme === 'dark-scroll'
    ? '深褐色宣纸上的暗金山水，细金线勾勒，中央底色深而均匀'
    : '暖白宣纸上的浅色青绿水墨，笔触轻盈，中央底色明亮均匀';
  return `竖屏 9:16，${style}。画面下方四分之一描绘：${scene}。顶部和中部留空用于后期排字，边角少量点缀。不要文字、印章、边框、水印或标志。`;
}

async function readBoard(response: Response): Promise<ArtBoard> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw Error(typeof body?.error === 'string' ? body.error : '读取或更新背景失败');
  }
  return response.json();
}

export function CoverPicker(props: Props) {
  return <Picker key={`${props.id}:${props.theme}`} {...props} />;
}

function Picker({ id, theme, disabled = false, onChange }: Props) {
  const [board, setBoard] = useState<ArtBoard>();
  const [prompt, setPrompt] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const active = useRef(false);
  const posting = useRef(false);
  const heading = useId();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ id, theme });
    void fetch(`/api/art?${query}`, { signal: controller.signal }).then(readBoard).then((data) => {
      if (controller.signal.aborted) return;
      setBoard(data);
      setPrompt(data.prompt);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '读取背景失败');
    });
    return () => controller.abort();
  }, [id, theme, reload]);

  async function act(action: Action) {
    if (!board || disabled || posting.current) return;
    if (action.action === 'select' && action.item === board.selected) return;
    posting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await readBoard(await fetch('/api/art', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, theme, ...action }),
      }));
      if (!active.current) return;
      setBoard(next);
      if (action.action === 'prompt' || action.action === 'generate') setPrompt(next.prompt);
      setNotice(action.action === 'prompt' ? '已保存提示词。'
        : next.reused ? '已复用共享图库中的配图，未调用生图服务。'
          : action.action === 'generate' ? '已生成并选用新背景。' : '');
      if (next.selected !== board.selected) onChange();
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : '更新背景失败');
    } finally {
      posting.current = false;
      if (active.current) setBusy(false);
    }
  }

  const draft = prompt.trim();
  const canEdit = !!board && !disabled && !busy;
  const canChoose = !!board?.saved && !disabled && !busy;
  const cloud = board?.provider === 'bailian' || board?.provider === 'volcengine';
  const pictures = board ? [...board.items, ...board.library] : [];
  const match = pictures.find((item) => board?.reusableIds.includes(item.id) && item.prompt === draft);
  const fee = board?.price == null ? '' : ` · ¥${board.price}`;
  const canGenerate = canChoose && cloud && !board?.problem && !!draft;

  return <section className="cover-picker" aria-labelledby={heading} aria-busy={busy || (!board && !error)}>
    <div className="cover-picker-heading">
      <h2 id={heading}>封面与背景</h2>
      {board && <div className="cover-picker-actions">
        <button type="button" className="text-button" disabled={!canEdit} onClick={() => setPrompt(idea(theme, prompt))}>
          <Dices aria-hidden="true" />换个灵感
        </button>
        <button type="button" className="text-button" disabled={!canEdit} onClick={() => setPrompt(board.defaultPrompt)}>主题原稿</button>
      </div>}
    </div>
    {!board ? <>
      {error ? <>
        <p className="feedback error" role="alert">{error}</p>
        <button type="button" className="button secondary small-button" onClick={() => { setError(''); setReload(reload + 1); }}>重试读取</button>
      </> : <p className="hint" role="status">正在读取背景…</p>}
    </> : <>
      <label className="cover-picker-prompt">
        <span>背景提示词</span>
        <textarea value={prompt} maxLength={4000} rows={4} disabled={!canEdit}
          placeholder="只描述无字竖屏底图，不填写题单或答案"
          onChange={(event) => setPrompt(event.target.value)} />
      </label>
      <div className="cover-picker-actions">
        <button type="button" className="button secondary small-button"
          disabled={disabled || busy || !draft || draft === board.prompt}
          onClick={() => void act({ action: 'prompt', prompt: draft })}>保存提示词</button>
        {cloud && <>
          <button type="button" className="button primary small-button" disabled={match ? !canChoose : !canGenerate}
            onClick={() => void act(match ? { action: 'reuse', item: match.id } : { action: 'generate', prompt: draft })}>
            <ImagePlus aria-hidden="true" />{match ? '免费复用同款' : `云端生成${fee}`}
          </button>
          {match && <button type="button" className="text-button" disabled={!canGenerate}
            onClick={() => void act({ action: 'generate', prompt: draft, variation: true })}>同提示词另生成{fee}</button>}
        </>}
      </div>
      {board.problem && <p className="hint">{board.problem}</p>}
      {cloud && <p className="hint">命中同模型、同提示词的图片可免费复用；另生成会计费，按平台实际账单为准。</p>}
      {!board.saved && <p className="hint">保存本期后可选图或生成。现在可以浏览图库和编辑提示词。</p>}
      <p className="hint">工作区各栏目共用历史背景，同主题优先显示。选用只影响本期，离线也可使用已保存的图片。未选图时使用主题原图，编辑提示词不会更换背景。</p>
      {busy && <p className="hint" role="status">正在更新背景…</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback note" role="status">{notice}</p>}
      <h3 className="cover-picker-library">封面与背景图库 · {pictures.length + 1} 张</h3>
      <div className="cover-picker-grid" role="group" aria-label="各栏目历史背景">
        <div className="cover-picker-card">
          <button type="button" className="cover-picker-thumb" aria-pressed={board.selected === null}
            disabled={!canChoose} onClick={() => void act({ action: 'select', item: null })} aria-label="使用本机主题原图">
            <img src={board.themeUrl} alt="" />
            {board.selected === null && <span className="cover-picker-check"><Check aria-hidden="true" /></span>}
          </button>
          <span className="cover-picker-caption">本机主题原图</span>
        </div>
        {pictures.map((item) => {
          const own = board.items.some((current) => current.id === item.id);
          const selected = board.selected === item.id;
          const source = `${item.project ? `${item.project.replace(/^\d+\./, '')} · ` : ''}${item.theme === 'dark-scroll' ? '暗金书卷' : item.theme === 'ink-paper' ? '浅色水墨' : '共享背景'}`;
          const label = own ? '选用本期配图' : `复用${source}的背景`;
          const pick = () => void act(own ? { action: 'select', item: item.id } : { action: 'reuse', item: item.id });
          return <div key={item.id} className="cover-picker-card">
            <button type="button" className="cover-picker-thumb" aria-pressed={selected} title={item.prompt}
              disabled={!canChoose} onClick={pick} aria-label={label}>
              <img src={item.url} alt="" loading="lazy" />
              {selected && <span className="cover-picker-check"><Check aria-hidden="true" /></span>}
              <span className="cover-picker-origin">{source}{selected ? ' · 本期使用' : ''}</span>
            </button>
            <div className="cover-picker-card-actions">
              <button type="button" className="text-button" disabled={!canChoose} onClick={pick}>{own ? '选用' : '复用'}</button>
              <button type="button" className="text-button" disabled={!canEdit} onClick={() => setPrompt(item.prompt)}>提示词</button>
            </div>
          </div>;
        })}
      </div>
    </>}
  </section>;
}
