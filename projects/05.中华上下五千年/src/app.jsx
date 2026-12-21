import React,{useState,useEffect,useRef,useMemo} from 'react'
import {createRoot} from 'react-dom/client'
import {Player} from '@remotion/player'
import {Film} from './film.jsx'
import {active,available,fps,modes,timeline} from './model.js'

async function api(payload){
  const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
  const data=await response.json()
  if(data.error)throw Error(data.error)
  return data
}
const date=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const num=i=>String(i+1).padStart(2,'0')
function App(){
  const [id,select]=useState(null),[state,set]=useState(null),[error,warn]=useState(''),[pending,wait]=useState(false)
  const [draft,write]=useState(''),[title,name]=useState(''),[autoArt,setArt]=useState(null)
  const [epoch,reload]=useState(0)
  useEffect(()=>{
    let disposed=false,timer
    async function load(){
      try{
        const data=await api({action:'state',id})
        if(disposed)return
        set(data)
        if(data.running)timer=setTimeout(load,1400)
      }catch(e){if(!disposed)warn('无法读取作品，请刷新重试')}
    }
    load()
    return ()=>{disposed=true;clearTimeout(timer)}
  },[id,epoch])
  async function run(action,params={}){
    warn('');wait(true)
    try{
      const r=await api({action,id,...params})
      if(action==='create'){setArt(null);write('');name('');select(r.id)}
      if(action==='cleanup')alert('已清理 '+r.removed+' 个未引用文件')
      reload(n=>n+1)
    }catch(e){warn(e.message)}
    finally{wait(false)}
  }
  if(!state)return <main>{error||'正在读取作品…'}</main>
  const busy=pending||state.running
  const open=key=>{warn('');select(key)}
  return <main>
    <header><button className="brand" onClick={()=>open(null)}><b>史</b>中华上下五千年</button>
      <span>本地制作台　 /　 05</span></header>
    {error&&<p className="warning">{error}</p>}
    {id==='new'?<section className="sheet">
      <button onClick={()=>open(null)}>← 作品列表</button>
      <h1>从一篇文稿开始</h1>
      <input aria-label="标题" placeholder="本期标题（可选）" value={title} onChange={e=>name(e.target.value)}/>
      <textarea rows="13" value={draft} placeholder="粘贴原稿，或导入 UTF-8 文本…" onChange={e=>write(e.target.value)}/>
      <div className="row"><label className="btn">导入 TXT<input hidden type="file" accept=".txt" onChange={async e=>{
        const f=e.target.files[0];if(f)write(await f.text())
      }}/></label>
      <button onClick={()=>write(state.example)}>填入示例</button><span>{draft.length} 字</span></div>
      <p>正式生成会把原稿发送至 DeepSeek、检索词发送至素材库、解说发送至火山语音。</p>
      <label><input type="checkbox" checked={autoArt??state.art} onChange={e=>setArt(e.target.checked)}/> 缺图且无法用动画表达时，在预算内调用火山生图（计费）</label>
      <div className="row">
        <button className="primary" disabled={busy||!draft.trim()} onClick={()=>run('create',{title,text:draft,autoArt:autoArt??state.art})}>一键生成预览</button>
        <button disabled={busy||!draft.trim()} onClick={()=>run('create',{title,text:draft,offline:true})}>离线排版 · 无声</button>
      </div>
    </section>:id?state.ep?.id===id?<Editor key={id} ep={state.ep} pix={state.pix} busy={busy} run={run} home={()=>open(null)}/>:<p>正在打开作品…</p>:
    <>
      <div className="row"><h1>我的作品</h1><button className="primary end" onClick={()=>open('new')}>＋ 新建视频</button></div>
      {!state.items.length&&<div className="sheet empty"><h2>还没有作品</h2>新建视频，导入第一篇历史文稿。</div>}
      {state.items.map((e,i)=><button className="work" key={e.id} onClick={()=>open(e.id)}>
        <span>{num(state.items.length-i-1)}</span><strong>{e.title}</strong><small>{date(e.created)}</small><span>{e.status}</span>→
      </button>)}
      {state.pending.map(item=><div key={item.id} className="row warning">
        未确认计费 · {{script:'分镜',voice:'配音',image:'插画'}[item.kind]} · {date(item.created)}
        <button disabled={busy} onClick={()=>confirm('已核对供应商账单？解锁后手动重试可能再次计费，原预估仍保留。')&&run('unlock',{key:item.id})}>已核账，允许重试</button>
      </div>)}
      <footer className="row"><span>栏目预估 ¥{state.cost.toFixed(3)} / ¥{state.budget||'未配置'}　含已预留的请求</span>
        <button className="end" disabled={busy} onClick={()=>confirm('清理未被任何版本引用的候选和缓存文件？清理后重新生成可能收费。')&&run('cleanup')}>清理未使用素材</button></footer>
    </>}
  </main>
}
function Thumb({v}){
  const file=v.asset?.file
  if(file&&['pan','detail','art'].includes(v.mode))return file.endsWith('mp4')?<video muted preload="metadata" src={'/media/'+file}/>:<img src={'/media/'+file}/>
  return <em>{available(v)?modes[v.mode]:'待补'}</em>
}
function Editor({ep,busy,run,home,pix}){
  const [index,choose]=useState(0),[panel,show]=useState('')
  const player=useRef(),frame=useRef(0)
  const ready=ep.shots.length>0&&ep.shots.every(s=>!!active(s))
  const movie=useMemo(()=>ready?timeline(ep.shots):null,[ep,ready])
  useEffect(()=>{
    const p=player.current
    if(!p||!movie)return
    p.seekTo(Math.min(frame.current,movie.frames-1))
    function sync({detail}){
      frame.current=detail.frame
      choose(Math.max(0,movie.clips.findLastIndex(c=>c.from<=detail.frame)))
    }
    p.addEventListener('frameupdate',sync)
    return ()=>p.removeEventListener('frameupdate',sync)
  },[movie])
  const s=ep.shots[index],v=s&&active(s)
  const action=(type,params)=>{player.current?.pause();run(type,{index,...params})}
  const missing=!ready||movie.clips.some(c=>!available(c)||!c.audio)
  return <>
    <div className="row"><button onClick={home}>← 作品</button><h2>{ep.title}</h2><span>{ep.status}</span>
      {ready&&!ep.offline&&movie.clips.some(c=>!available(c))&&<button disabled={busy} onClick={()=>run('repair')}>只补搜缺图 · 免费</button>}
      {(!ready||missing&&!ep.offline)&&<button disabled={busy} onClick={()=>run('generate')}>{ep.autoArt?'继续生成（含计费生图）':'继续生成'}</button>}
      <button className="primary end" disabled={busy||missing||ep.offline} onClick={()=>confirm('已核对史实、素材授权与署名、画面和声音？确认后导出本地 MP4。')&&action('render')}>导出 MP4</button></div>
    {ep.error&&<p className="warning">{ep.error}</p>}
    {ready&&v&&<>
      <Player ref={player} component={Film} inputProps={{movie,origin:location.origin,offline:ep.offline}}
        fps={fps} durationInFrames={movie.frames} compositionWidth={1920} compositionHeight={1080}
        controls style={{width:'100%',maxWidth:'104vh',margin:'0 auto',borderRadius:10,overflow:'hidden'}}/>
      <section className="sheet compact">
        <div className="row"><span>镜头 {num(index)} / {ep.shots.length}　·　{modes[v.mode]}　·　V{s.current+1}</span>
          <strong>{v.text}</strong></div>
        {s.warning&&<p className="warning">{s.warning}</p>}
        <div className="row">{['更换素材','修改解说','动画设置','历史版本'].map(label=>
          <button key={label} className={panel===label?'selected':''} onClick={()=>{player.current.pause();show(panel===label?'':label)}}>{label}</button>)}</div>
        {s.searchStats&&<details><summary>检索详情 · {s.options.length} 个已存候选</summary>
          {s.searchStats.map((line,i)=><div key={i}>{line}</div>)}
          {s.searchWarning&&<p className="warning">{s.searchWarning}</p>}
          {s.searchStats.some(line=>line.startsWith('没有通过'))&&s.options.length>0&&<p>本次未找到新素材，保留上次候选。</p>}
        </details>}
        {panel&&<Controls key={index+'-'+s.current+'-'+panel} {...{panel,s,v,action,busy,pix}} offline={ep.offline}/>}
      </section>
      <nav>{movie.clips.map((c,i)=><button key={i} className={index===i?'selected':''}
        ref={el=>{if(el&&index===i&&el.parentElement){const box=el.parentElement;if(el.offsetLeft<box.scrollLeft||el.offsetLeft+el.offsetWidth>box.scrollLeft+box.clientWidth)box.scrollLeft=el.offsetLeft}}}
        onClick={()=>{player.current.pause();player.current.seekTo(c.from);choose(i)}}>
        <Thumb v={c}/>{num(i)} {!available(c)||!c.audio&&!ep.offline?'· 待补':''}</button>)}</nav>
    </>}
    <details><summary>查看原稿</summary><p style={{whiteSpace:'pre-wrap'}}>{ep.original}</p></details>
    {ep.exports.map(dir=><p key={dir}><a href={'/'+dir+'/video.mp4'} download>下载成片 · {date(Number(dir.split('/').at(-1)))}</a>　<a href={'/'+dir+'/report.json'} download>制作记录与来源</a>　<a href={'/'+dir+'/credits.txt'} download>署名清单</a></p>)}
  </>
}
function Controls({s,v,action,busy,panel,offline,pix}){
  const [q,query]=useState(v.queries[0]),[text,write]=useState(v.text),[mode,pick]=useState(v.mode)
  const [labels,change]=useState((v.mode==='map'?v.points.map(p=>p.name):v.labels).join('，')||v.focus)
  const [source,credit]=useState('')
  function upload(e){
    const file=e.target.files[0]
    if(!file)return
    if(file.size>45000000)return alert('文件上限 45 MB')
    const reader=new FileReader()
    reader.onload=()=>action('upload',{source,data:reader.result.split(',')[1]})
    reader.readAsDataURL(file)
  }
  return <fieldset disabled={busy}>
    {panel==='更换素材'?<>
      {v.asset&&<p>当前素材　{v.asset.title} · {v.asset.license}　{v.asset.source&&<a target="_blank" rel="noreferrer" href={v.asset.source}>查看来源</a>}</p>}
      {!offline&&<div className="row"><input value={q} onChange={e=>query(e.target.value)} aria-label="检索词"/>
        <button onClick={()=>action('search',{q})}>重新检索</button>
        {pix?<button onClick={()=>action('search',{q,pix:true})}>搜 Pixabay 动画</button>:
          <a href="https://pixabay.com/api/docs/" target="_blank" rel="noreferrer">可选 · 申请 Pixabay 动画 Key</a>}
        <button onClick={()=>confirm('发送本句至火山生成插画，可能产生费用。继续？')&&action('art')}>AI 插画</button></div>}
      <div className="row">{s.options.map((a,n)=><article key={a.file}><button onClick={()=>action('pick',{n})}>
        <Thumb v={{asset:a,mode:'pan'}}/>选用此素材</button>
        <a target="_blank" rel="noreferrer" href={a.source}>{a.provider||'素材'} · {a.duration?'视频':a.illustration?'插图':'图片'} · {a.title} · {a.license}{a.manual?' · 弱匹配，需核对':''}</a></article>)}</div>
      <div className="row"><input value={source} placeholder="本地素材的来源及使用范围" onChange={e=>credit(e.target.value)}/>
      <label className="btn">上传图片 / 视频<input hidden type="file" disabled={!source.trim()||busy} accept="image/jpeg,image/png,image/webp,image/gif,video/webm,video/mp4" onChange={upload}/></label></div>
    </>:panel==='修改解说'?<>
      <p>原稿　{s.raw}</p><textarea rows="3" value={text} onChange={e=>write(e.target.value)}/>
      <button onClick={()=>action('text',{text})}>{offline?'更新排版':'保存并重配本句'}</button>
    </>:panel==='动画设置'?<div className="row">
      <select value={mode} onChange={e=>pick(e.target.value)}>{Object.entries(modes).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
      <input value={labels} onChange={e=>change(e.target.value)} placeholder="填写地点、时间节点或人物，逗号分隔"/>
      <button onClick={()=>action('effect',{mode,labels})}>应用动画</button>
    </div>:s.versions.map((item,n)=><div className="row" key={n}><span>V{n+1} · {date(item.at)}</span>
      {modes[item.mode]}　{item.asset?.title}　{item.text}
      <button disabled={n===s.current} onClick={()=>action('restore',{n})}>{n===s.current?'使用中':'恢复'}</button></div>)}
  </fieldset>
}
createRoot(document.getElementById('root')).render(<App/>)
