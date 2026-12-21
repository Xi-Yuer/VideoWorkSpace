// Reuse subject searches across shots, even if each sentence has different verbs.
const subjects=[
  ['盘古','盤古','Pangu'],['帝江','帝江','Dijiang'],['女娲','女媧','Nuwa'],
  ['伏羲','伏羲','Fuxi'],['嵩山','嵩山','Mount Song'],['元谋人','元謀人','Yuanmou Man'],
  ['兵马俑','兵馬俑','Terracotta Army'],['秦始皇','秦始皇','Qin Shi Huang']
]
export function expand(queries,focus=''){
  const terms=queries.map(t=>t.trim()).filter(Boolean)
  const alias=subjects.find(group=>group.some(t=>terms.some(q=>q.toLowerCase().includes(t.toLowerCase()))))
  const en=terms.find(t=>/[a-z]/i.test(t))||''
  const zh=terms.find(t=>/[一-鿿]/.test(t))
  const short=focus&&focus.length<=10&&zh?.includes(focus)?focus:''
  const main=alias?.[2]||en||short||terms[0]
  const commons=[...new Set([terms[0],...(alias||[]),short,en].filter(Boolean))]
  return {main,commons,terms:[...new Set([...terms,...commons])]}
}
export function score(a,terms){
  const desc=[a.title,a.description].join(' ').toLowerCase().replaceAll('_',' ')
  if(/watermark|水印|collage|screenshot|截图/.test(desc))return -1
  if(terms.includes('盘古')&&/jailbreak|ios jailbreak|huawei|华为|越狱|hotel|plaza|大观|酒店/.test(desc))return -1
  let best=0
  for(const q of terms){
    const words=q.toLowerCase().split(/[\s,，]+/).filter(t=>t.length>1)
    if(!words.length)continue
    const matched=words.filter(t=>desc.includes(t)).length
    if(matched===words.length)best=Math.max(best,10+Math.min(4,words.length))
    else if(matched>=2&&matched/words.length>=.5)best=Math.max(best,5)
  }
  return best?best+Number(a.width>=1920)+Number(a.width>a.height)+Number(!!a.illustration):-1
}
export function references(terms){
  const refs=[]
  if(terms.includes('盘古'))refs.push({title:'盘古 · 三才图会',author:'王圻',source:'https://commons.wikimedia.org/wiki/File:Pangu.jpg',
    url:'https://upload.wikimedia.org/wikipedia/commons/8/82/Pangu.jpg'})
  if(terms.includes('帝江'))refs.push({title:'帝江 · 西山经',author:'胡文焕',source:'https://commons.wikimedia.org/wiki/File:西山經-帝江.svg',
    url:'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9f/西山經-帝江.svg/1920px-西山經-帝江.svg.png'})
  return refs.map(r=>({...r,license:'Public domain',illustration:true,provider:'Commons 古籍'}))
}
