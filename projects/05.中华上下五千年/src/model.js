export const fps = 30
export const modes = {pan:'缓慢运镜', detail:'文物细节', scroll:'古籍展开', time:'时间轴', family:'人物关系', map:'路线示意', art:'AI 插画'}
export const active = s => s.versions[s.current]
export function commit(s,v){
  s.current = s.versions.push({...v,at:Date.now()})-1
}
export function split(text,max=52){
  const parts=[]
  for(const line of text.split(/[\r\n]+/)){
    let rest=Array.from(line.trim())
    while(rest.length){
      const window=rest.slice(0,max)
      let cut=window.findIndex(ch=>'。！？；'.includes(ch))+1
      if(!cut && rest.length>max) cut=window.findLastIndex(ch=>'，、：, '.includes(ch))+1
      const piece=rest.splice(0,cut||max).join('').trim()
      if(piece) parts.push(piece)
    }
  }
  return parts
}
export function timeline(shots){
  let frames=0
  const clips=shots.map(s=>{
    const v=active(s), from=frames
    const length=Math.ceil(fps*(v.seconds||Math.max(2,v.text.length/4)))
    frames+=length
    const lines=split(v.text,21)
    return {...v,from,length,lines}
  })
  return {frames,clips}
}
export function available(v){
  if(v.mode==='map')return v.points?.length>0
  if(v.mode==='family')return v.labels?.length>=2
  if(v.mode==='time')return v.labels?.length>0
  if(v.mode==='scroll')return !!v.text
  return !!v.asset?.file
}
export function retained(episodes){
  const used=new Set()
  for(const ep of episodes)for(const shot of ep.shots)for(const v of shot.versions){
    if(v.asset)used.add(v.asset.file)
    if(v.audio)used.add(v.audio)
  }
  return used
}
