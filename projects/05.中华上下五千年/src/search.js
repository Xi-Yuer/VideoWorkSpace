import {cached,hash,remember,env} from './store.js'
import {normalize} from './files.js'
import {expand,references,score} from './queries.js'

const metAPI='https://collectionapi.metmuseum.org/public/collection/v1/'
const day=86400000
const cooldown=new Map()
const scenes=[
  [/风云|云雾|云海|白云/,'clouds'],[/雨露|雨水/,'rain'],[/星辰|星空|银河/,'stars'],
  [/江河|河流/,'river'],[/树木|森林/,'forest'],[/宇宙|混沌/,'cosmos'],[/山川|五岳/,'mountains']
]
const plain=x=>String(x||'').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').trim().slice(0,240)
const hosts=new Set(['upload.wikimedia.org','thumb.wikimedia.org','images.metmuseum.org',
  'openaccess-cdn.clevelandart.org','live.staticflickr.com','cdn.pixabay.com','pixabay.com',
  'images-assets.nasa.gov','images.rawpixel.com','ids.si.edu'])
function trusted(url){
  if(!URL.canParse(url))return false
  const u=new URL(url)
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&
    (hosts.has(u.hostname)||/^farm\d+\.staticflickr\.com$/.test(u.hostname))
}
function reason(e){
  const code=e.cause?.code||e.code
  if(e.name==='TimeoutError')return '连接超时'
  if(typeof code==='string'&&/^[A-Z_]+$/.test(code))return code
  if(/^(HTTP \d{3}|[一-鿿])/.test(e.message)&&e.message.length<70)return e.message
  return '连接或解析失败'
}
async function get(url,binary=false,hops=0){
  const host=new URL(url).hostname
  const pause=cooldown.get(host)
  if(pause?.until>Date.now())throw Error(pause.message)
  const res=await fetch(url,{signal:AbortSignal.timeout(binary?25000:10000),redirect:'manual',
    headers:{'User-Agent':env.HISTORY_USER_AGENT||'ChinaHistoryStudio/1.1 (local documentary editor)'}}).catch(e=>{
      cooldown.set(host,{until:Date.now()+30000,message:'暂不可用 · '+reason(e)})
      throw e
    })
  if(!res.ok){
    await res.body?.cancel()
    if(res.status===429)cooldown.set(host,{until:Date.now()+Math.max(60,Number(res.headers.get('retry-after'))||60)*1000,message:'HTTP 429 限流冷却中'})
    if(binary&&hops<3&&res.status>=300&&res.status<400&&res.headers.has('location')){
      const next=new URL(res.headers.get('location'),url).href
      if(trusted(next))return get(next,true,hops+1)
    }
    throw Error('HTTP '+res.status)
  }
  if(!binary)return res.json()
  const chunks=[]
  let size=0
  for await(const bytes of res.body){
    size+=bytes.length
    if(size>45000000)throw Error('文件过大')
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}
async function commons(q){
  const params=new URLSearchParams({format:'json',action:'query',generator:'search',gsrsearch:q,gsrnamespace:'6',gsrlimit:'20',
    prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:'1920',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl|Attribution|Restrictions|ImageDescription'})
  const data=await get('https://commons.wikimedia.org/w/api.php?'+params)
  if(data.error)throw Error('接口拒绝查询')
  const list=[]
  for(const row of Object.values(data.query?.pages||{})){
    const i=row.imageinfo?.[0],m=i?.extmetadata
    if(!m||!i.descriptionurl||!['image/jpeg','image/png','image/webp','image/svg+xml','image/gif','video/webm','video/mp4'].includes(i.mime))continue
    const license=plain(m.LicenseShortName?.value),author=plain(m.Attribution?.value||m.Artist?.value)
    if(!/^(public domain|cc0( 1.0)?|cc by [1-4]\.0)$/i.test(license)||m.Restrictions?.value)continue
    const rights=m.LicenseUrl?.value||''
    if(/^cc by/i.test(license)&&(!author||!rights.includes('creativecommons.org/licenses/by/')))continue
    const url=i.mime==='image/svg+xml'||(i.size>45000000&&i.mime.startsWith('image/'))?i.thumburl:i.url
    list.push({title:row.title.replace(/^File:/,''),author,license,rights,source:i.descriptionurl,
      url,width:i.width,height:i.height,description:plain(m.ImageDescription?.value)})
  }
  return list
}
async function met(q){
  const data=await get(metAPI+'search?hasImages=true&q='+encodeURIComponent(q))
  const ids=(data.objectIDs||[]).slice(0,5)
  const records=await Promise.allSettled(ids.map(id=>get(metAPI+'objects/'+Number(id))))
  if(ids.length&&records.every(r=>r.status==='rejected'))throw records[0].reason
  return records.filter(r=>r.status==='fulfilled').map(r=>r.value)
    .filter(o=>o.isPublicDomain&&o.primaryImage&&o.objectURL)
    .map(o=>({title:o.title,author:o.artistDisplayName||'The Met',license:'CC0',source:o.objectURL,url:o.primaryImage,
      description:[o.culture,o.dynasty,o.objectDate,o.objectName].filter(Boolean).join(' ')}))
}
async function cleveland(q){
  const data=await get('https://openaccess-api.clevelandart.org/api/artworks/?cc0&has_image=1&limit=16&q='+encodeURIComponent(q))
  return data.data.filter(o=>o.share_license_status==='CC0'&&o.images?.web?.url&&o.accession_number)
    .map(o=>({title:o.title,author:o.creators?.[0]?.description||'Cleveland Museum of Art',license:'CC0',
      source:'https://www.clevelandart.org/art/'+encodeURIComponent(o.accession_number),url:o.images.web.url,
      description:plain([o.culture,o.dynasty,o.creation_date,o.description].join(' '))}))
}
async function openverse(q){
  const params=new URLSearchParams({q,license:'by,cc0,pdm',page_size:'20',mature:'false'})
  const data=await get('https://api.openverse.org/v1/images/?'+params)
  return data.results.filter(o=>['cc0','pdm','by'].includes(o.license)&&!o.mature&&
    (o.license!=='by'||(o.creator&&/^https?:\/\/creativecommons.org\/licenses\/by\//.test(o.license_url))))
    .map(o=>({title:plain(o.title),author:plain(o.creator),source:o.foreign_landing_url,
      license:o.license==='by'?'CC BY '+o.license_version:o.license.toUpperCase(),rights:o.license_url,
      url:o.url,width:o.width,height:o.height,description:plain(o.tags?.map(t=>t.name).join(' '))}))
}
// The key is only sent to Pixabay. No bulk task calls this provider.
async function animation(q){
  if(!env.PIXABAY_API_KEY)throw Error('缺少 PIXABAY_API_KEY')
  const params=new URLSearchParams({q:q.slice(0,100),lang:/[一-鿿]/.test(q)?'zh':'en',key:env.PIXABAY_API_KEY,video_type:'animation',safesearch:'true',per_page:'8'})
  const data=await get('https://pixabay.com/api/videos/?'+params)
  return data.hits.flatMap(o=>{
    const video=[o.videos.large,o.videos.medium].find(v=>v?.width>=1280&&v.size<=45000000)
    if(!video)return []
    return [{title:plain(o.tags),source:o.pageURL,url:video.url,author:plain(o.user),license:'Pixabay Content License',
      rights:'https://pixabay.com/service/license-summary/',illustration:true}]
  })
}

async function lookup(provider,fn,q,refresh){
  const key=hash('lookup-v3'+JSON.stringify([provider,q]))
  const hit=cached(key)
  const pix=provider==='Pixabay'
  if(hit&&(!refresh||pix)&&Date.now()-hit.time<(pix?day:hit.rows.length?7*day:3600000))return hit
  const raw=await fn(q)
  const rows=raw.filter(r=>trusted(r.url)&&/^https:\/\//.test(r.source)&&!r.source.includes('?'))
    .map(r=>({...r,provider,illustration:r.illustration||/illustration|animation|drawing|painting|woodcut|\.gif$|插画|動畫|动画|绘画/i.test(r.title+' '+r.description+' '+r.url)}))
  return remember(key,{rows,rawCount:raw.length,time:Date.now()})
}

export async function search(queries,used,{refresh=false,focus='',pix=false}={}){
  const {commons:words,main,terms}=expand(queries,focus)
  if(!main)throw Error('请填写检索词')
  const scene=scenes.find(([pattern])=>pattern.test(queries.join(' ')))?.[1]
  const stats=[],errors=new Set(),options=[],seen=new Set()
  async function provider(name,fn,query){
    try{
      const {rows,rawCount}=await lookup(name,fn,query,refresh)
      stats.push(name+' '+query+' · '+rows.length+' 条可选来源'+(rawCount>rows.length?'，跳过不支持的链接 '+(rawCount-rows.length)+' 条':''))
      return rows
    }catch(e){
      const problem=name+' '+reason(e)
      errors.add(problem)
      stats.push(problem)
      return []
    }
  }
  async function select(rows){
    const ranked=rows.map(row=>({row,rank:pix?10:score(row,row.background?[scene]:terms)}))
      .filter(x=>x.rank>=0).sort((a,b)=>b.rank-a.rank)
    stats.push('相关候选 '+ranked.length)
    for(const {row,rank} of ranked){
      const {url,...meta}=row
      if(options.length>=6)break
      if(seen.has(url)||!trusted(url))continue
      if(seen.size>=12)break
      seen.add(url)
      try{
        const id=hash('asset:'+url)
        const asset=cached(id)||remember(id,await normalize(await get(url,true),true))
        if(!options.some(a=>a.file===asset.file)){
          options.push({...meta,...asset,manual:rank<10||!!row.background})
        }
        if(options.filter(a=>!used.has(a.file)&&!a.manual).length>=3||options.length>=6)break
      }catch(e){errors.add(row.provider+' 素材处理 '+reason(e))}
    }
  }
  if(pix){
    await select(await provider('Pixabay',animation,scene||main))
  }else{
    const rows=await Promise.all([provider('Commons',commons,main),provider('Openverse',openverse,main),
      provider('克利夫兰',cleveland,main),provider('大都会',met,main)])
    await select([...references(terms),...rows.flat()])
    if(!options.some(a=>!a.manual&&!used.has(a.file))){
      if(scene){
        const backgrounds=await provider('Openverse',openverse,scene)
        await select(backgrounds.map(r=>({...r,background:true,illustration:true})))
      }
      // Sequential fallback avoids a burst of parallel requests against Commons.
      const extra=words.filter(w=>w!==main)
      for(const word of [...extra.slice(0,3),main+' animation']){
        if(options.length>=6||seen.size>=12)break
        if([...errors].some(e=>/^Commons (HTTP 429|暂不可用|连接超时|ENOTFOUND|ECONN)/.test(e)))break
        await select(await provider('Commons',commons,word))
        if(options.some(a=>!a.manual&&!used.has(a.file))||seen.size>=12)break
      }
    }
  }
  options.sort((a,b)=>Number(a.manual)-Number(b.manual)||Number(used.has(a.file))-Number(used.has(b.file)))
  const warning=[...errors].join(' · ')
  if(!options.length)stats.push('没有通过筛选的高清素材，可换短关键词')
  if(options.length&&options.every(a=>a.manual||used.has(a.file)))stats.push('仅有弱匹配或已使用素材，可手动选用')
  return {options,warning,stats}
}
