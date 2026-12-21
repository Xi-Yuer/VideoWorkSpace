import {randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {env,save} from './store.js'
import {base,plan,voice,art,route} from './cloud.js'
import {normalize,probe} from './files.js'
import {search} from './search.js'
import {active,available,commit,modes,split,timeline,fps} from './model.js'

const message=e=>e.message?.includes('HTTP')||/^[\u4e00-\u9fff]/.test(e.message)?e.message.slice(0,100):'请求未完成，请检查网络、配置与账单'
const makeShot=(raw,v)=>({raw,versions:[],current:-1,options:[],draft:v})
export function create({title,text,offline,autoArt}){
  if(typeof text!=='string'||!text.trim())throw Error('请填写文稿')
  return {id:randomUUID(),title:String(title||'').trim().slice(0,80)||text.trim().slice(0,22),
    original:text.trim(),offline:!!offline,autoArt:autoArt===true,shots:[],exports:[],created:Date.now()}
}
function progress(ep,status){
  ep.status=status
  save(ep)
}
async function findOptions(s,v,used,params={}){
  const data=await search(v.queries,used,{focus:v.focus,...params})
  s.searchStats=data.stats
  if(data.options.length)s.options=data.options
  s.searchWarning=data.warning
  return data.options.find(a=>!a.manual&&!used.has(a.file))
}

// A repair never invokes a paid model, replaces chosen media, or rebuilds narration.
async function repair(ep){
  if(ep.offline||!ep.shots.length||ep.shots.some(s=>!active(s)))throw Error('请先完成分镜')
  const used=new Set(ep.shots.map(s=>active(s).asset?.file))
  const missing=ep.shots.filter(s=>!available(active(s)))
  for(const [index,s] of missing.entries()){
    progress(ep,'免费补搜 '+(index+1)+' / '+missing.length)
    const v=active(s)
    const asset=await findOptions(s,v,used)
    if(asset){
      used.add(asset.file)
      commit(s,{...v,asset,mode:'pan'})
      s.warning=''
    }else s.warning='待补画面，查看检索详情'
    save(ep)
  }
}
async function prepare(ep){
  let artBlocked=false
  const lines=split(ep.original)
  while(ep.shots.length<lines.length){
    const start=ep.shots.length,chunk=lines.slice(start,start+12)
    progress(ep,'规划分镜 '+(start+1)+' / '+lines.length)
    const plans=ep.offline?chunk.map(base):await plan(chunk)
    plans.forEach((v,i)=>ep.shots.push(makeShot(chunk[i],v)))
    save(ep)
  }
  const used=new Set(ep.shots.map(s=>active(s)?.asset?.file))
  for(const [i,s] of ep.shots.entries()){
    const before=active(s)
    if(before&&(ep.offline||before.audio&&available(before)))continue
    const v={...(before||s.draft)}
    const warnings=[]
    progress(ep,'制作镜头 '+(i+1)+' / '+lines.length)
    if(ep.offline){
      commit(s,{...v,mode:v.points.length?'map':'scroll'})
      delete s.draft
      continue
    }
    if(!v.audio){
      try{Object.assign(v,await voice(v.text))}
      catch(e){
        // Preserve completed work. Avoid sending the remaining script after a provider failure.
        s.warning=message(e)
        if(!before)commit(s,v)
        delete s.draft
        throw e
      }
    }
    if(!v.asset&&(!before||!before.audio||!available(v))){
      const asset=await findOptions(s,v,used)
      if(asset){
        v.asset=asset
        used.add(asset.file)
      }
      if(!available(v)){
        if(v.labels.length&&/年|世纪|时期/.test(v.text))v.mode='time'
        else if(v.points.length)v.mode='map'
        else if(/[《「“]/.test(v.text))v.mode='scroll'
        else if(ep.autoArt&&!artBlocked){
          try{v.asset=await art(v);v.mode='art'}
          catch(e){
            if([401,403].includes(e.status))artBlocked=true
            warnings.push('火山生图 '+message(e))
          }
        }else if(artBlocked)warnings.push('本轮已暂停生图，请检查 ARK_API_KEY 与模型权限')
      }
    }
    if(!available(v))warnings.push('待补画面')
    if(!before||before.audio!==v.audio||before.asset!==v.asset||before.mode!==v.mode)commit(s,v)
    delete s.draft
    s.warning=warnings.join(' · ')
    save(ep)
  }
}
export async function edit(ep,input){
  const {action,index,n}=input
  if(action==='generate')return prepare(ep)
  if(action==='repair')return repair(ep)
  const s=ep.shots[index]
  if(!Number.isInteger(index)||!s||!active(s))throw Error('请先完成分镜')
  const v={...active(s)}
  if(ep.offline&&['search','art'].includes(action))throw Error('本地示例不调用网络服务')
  if(action==='restore'){
    if(!Number.isInteger(n)||!s.versions[n])throw Error('找不到该版本')
    s.current=n
    s.warning=''
    return
  }
  if(action==='search'){
    const q=String(input.q||'').trim().slice(0,90)
    const original=q===v.queries[0]||!q
    const terms=original?v.queries:[q]
    await findOptions(s,{...v,queries:terms,focus:original?v.focus:''},
      new Set(ep.shots.map(t=>active(t)?.asset?.file)),{refresh:true,pix:input.pix===true})
    s.warning=available(v)?'':'待补画面'
    return
  }
  if(action==='pick'){
    if(!Number.isInteger(n)||!s.options[n])throw Error('候选已失效')
    v.asset=s.options[n]
    v.mode='pan'
  }else if(action==='upload'){
    const source=String(input.source||'').trim()
    if(!source||source.includes('?'))throw Error('填写来源和使用范围，请勿粘贴签名地址')
    v.asset={...await normalize(Buffer.from(input.data,'base64')),title:'本地上传',license:source.slice(0,300)}
    v.mode='pan'
  }else if(action==='art'){
    v.asset=await art(v)
    v.mode='art'
  }else if(action==='text'){
    const text=String(input.text||'').trim()
    if(!text||text.length>120)throw Error('单镜解说需为 1 至 120 字')
    if(!ep.offline)Object.assign(v,await voice(text))
    v.text=text
    if(['time','family','map'].includes(v.mode)&&text!==active(s).text){
      v.mode=v.asset?'pan':'scroll'
      v.labels=[]
      v.points=[]
    }
  }else if(action==='effect'){
    if(!Object.hasOwn(modes,input.mode)||input.mode==='art'&&!v.asset?.generated)throw Error('请选择可用动画')
    v.mode=input.mode
    const terms=String(input.labels||'').split(/[，,]/).map(i=>i.trim()).filter(Boolean)
    if(v.mode==='map'){
      v.points=route(v.text,terms)
      if(!terms.length||v.points.length!==terms.length)throw Error('地点须出现在解说和 local/places.json 中')
    }else if(['time','family'].includes(v.mode)){
      if(terms.length>4||terms.some(t=>t.length>9)||v.mode==='family'&&terms.length!==3)throw Error('每项最多9字，关系图需人物、关系、人物三项')
      v.labels=terms
    }else if(v.mode==='detail')v.focus=terms[0]?.slice(0,12)||v.focus
    if(!available(v))throw Error('请先补充该动画需要的素材或标签')
  }else throw Error('未知操作')
  commit(s,v)
  s.warning=''
}
let bundlePath
export async function render(ep,origin){
  if(ep.offline||!ep.shots.length||ep.shots.some(s=>!active(s)?.audio||!available(active(s))))throw Error('请先补齐正式配音和画面')
  const browserExecutable=env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if(!existsSync(browserExecutable))throw Error('请配置 CHROME_PATH')
  const {bundle}=await import('@remotion/bundler')
  const {selectComposition,renderMedia}=await import('@remotion/renderer')
  bundlePath??=await bundle({entryPoint:resolve('src/index.jsx')})
  const movie=timeline(ep.shots),dir='outputs/'+ep.id+'/'+Date.now()
  const options={serveUrl:bundlePath,browserExecutable,inputProps:{movie,origin}}
  const composition=await selectComposition({...options,id:'History'})
  mkdirSync(dir,{recursive:true})
  const outputLocation=resolve(dir,'video.mp4')
  let last=0
  await renderMedia({...options,composition,outputLocation,codec:'h264',audioCodec:'aac',pixelFormat:'yuv420p',concurrency:2,
    onProgress:({progress:p})=>{
      if(p-last>=0.05){last=p;progress(ep,'导出 '+Math.floor(p*100)+'%')}
    }})
  const info=await probe(outputLocation)
  if(info.width!==1920||info.height!==1080||!(Math.abs(info.seconds-movie.frames/fps)<0.3))throw Error('成片尺寸或时长异常，请核对')
  writeFileSync(dir+'/report.json',JSON.stringify({title:ep.title,original:ep.original,review:'待听审',movie,info},null,2))
  const credits=movie.clips.map((v,i)=>{
    const a=v.asset
    if(!a||!['pan','detail','art'].includes(v.mode))return ''
    return ['镜头 '+(i+1),a.title,a.author,a.source,a.license,a.rights,'画面经过格式转换、缩放或剪辑'].filter(Boolean).join(' · ')
  }).filter(Boolean)
  writeFileSync(dir+'/credits.txt',credits.join('\n'))
  ep.exports.unshift(dir)
}
export async function job(ep,input,origin){
  ep.busy=true
  ep.error=''
  progress(ep,input.action==='render'?'准备导出':'处理中')
  try{
    if(input.action==='render')await render(ep,origin)
    else await edit(ep,input)
    ep.status=ep.offline?'离线排版 · 无声':ep.shots.some(s=>!active(s)?.audio||!available(active(s)))?'待补素材或配音':'可预览'
  }catch(e){ep.error=message(e);ep.status='操作未完成'}
  finally{ep.busy=false;save(ep)}
}
