import React from 'react'
import {AbsoluteFill,Audio,Img,Sequence,Video,useCurrentFrame} from 'remotion'
import {available,fps} from './model.js'

const gold='#e6bf79',ink='#142d2c',paper='#fff3d7'
const serif='"Songti SC","STSong","Noto Serif CJK SC",serif'
const center={display:'flex',alignItems:'center',justifyContent:'center'}
const clamp=n=>Math.min(1,Math.max(0,n))
const ease=n=>1-(1-clamp(n))**3
function Picture({v,p,src}){
  const style={width:'100%',height:'100%',objectFit:'contain',transform:'scale('+(1+p*.065)+')'}
  const video=v.asset.duration
  return <AbsoluteFill>
    {!video&&<Img src={src} style={{...style,objectFit:'cover',position:'absolute',filter:'blur(42px) brightness(.4)',transform:'scale(1.18)'}}/>}
    {video?<Video src={src} muted loop={v.length>video*fps} style={style}/>:<Img src={src} style={style}/>}
    {v.mode==='detail'&&<><svg width="1920" height="1080" style={{position:'absolute'}}>
      <circle cx="960" cy="488" r={135+ease(p*3)*55} stroke={gold} strokeWidth="3" fill="none" opacity={ease(p*5)}/>
      <path d="M1110 370 L1270 208 H1710" stroke={gold} fill="none" strokeWidth="4" pathLength="1" strokeDasharray="1" strokeDashoffset={1-ease(p*3)}/>
    </svg><div style={{position:'absolute',top:126,left:1270,background:ink,padding:'12px 24px',fontSize:38,opacity:ease(p*4-.6)}}>{v.focus||'器物细节'}</div></>}
  </AbsoluteFill>
}
function Diagram({v,p}){
  const time=v.mode==='time'
  return <AbsoluteFill style={{...center,flexDirection:'row',bottom:80,gap:36}}>
    <div style={{position:'absolute',height:3,width:1560,background:gold,transformOrigin:'left',transform:'scaleX('+ease(p*1.6)+')'}}/>
    {v.labels.map((label,i)=>{
      const k=ease(p*3-i*.45)
      return <div key={i} style={{...center,position:'relative',width:340,height:time?190:i===1?112:320,
        padding:28,textAlign:'center',fontSize:label.length>5?48:62,lineHeight:1.35,
        border:'2px solid '+gold,background:time||i===1?ink:'#823f32',color:paper,
        borderRadius:time?3:i===1?55:160,opacity:k,transform:'translateY('+(1-k)*55+'px)'}}>{label}</div>
    })}
  </AbsoluteFill>
}
function Route({points,p}){
  const xs=points.map(a=>a.lon),ys=points.map(a=>a.lat)
  const mid=ns=>(Math.max(...ns)+Math.min(...ns))/2
  const scale=Math.min(1180/Math.max(.1,Math.max(...xs)-Math.min(...xs)),470/Math.max(.1,Math.max(...ys)-Math.min(...ys)))
  const nodes=points.map(a=>({...a,x:960+(a.lon-mid(xs))*scale,y:480-(a.lat-mid(ys))*scale}))
  return <svg viewBox="0 0 1920 1080" style={{position:'absolute',inset:0}}>
    <defs><pattern id="grid" width="90" height="90" patternUnits="userSpaceOnUse"><path d="M90 0H0V90" fill="none" stroke="#c3ba9738" strokeWidth="2"/></pattern></defs>
    <rect x="120" y="146" width="1680" height="696" fill="url(#grid)" stroke="#dfc38966"/>
    <text x="1700" y="218" fill={gold} fontSize="32">↑ 北</text>
    <polyline points={nodes.map(a=>a.x+','+a.y).join(' ')} fill="none" stroke={gold} strokeWidth="5" pathLength="1" strokeDasharray="1" strokeDashoffset={1-clamp(p*1.4)}/>
    {nodes.map((a,i)=><g key={i} transform={'translate('+a.x+' '+a.y+')'} opacity={ease((p-i*.58/Math.max(1,nodes.length-1))*8)}>
      <circle r={25+8*Math.sin(p*13)} fill="#ebc17f44"/><circle r="12" fill={gold}/>
      <text textAnchor="middle" y={i%2?76:-40} fontSize="44" fill={paper}>{a.name}</text>
    </g>)}
  </svg>
}
function Clip({v,origin,offline}){
  const f=useCurrentFrame(),p=f/v.length,url=file=>origin+'/media/'+file
  const ok=available(v),isPhoto=['pan','detail','art'].includes(v.mode)
  const total=v.lines.reduce((n,s)=>n+s.length,0)
  let offset=p*total
  const caption=v.lines.find(s=>(offset-=s.length)<0)||v.lines.at(-1)
  return <AbsoluteFill style={{fontFamily:serif,color:paper,background:'radial-gradient(ellipse at top,#315854,#0b1e20)'}}>
    {v.audio&&<Audio src={url(v.audio)}/>}
    <AbsoluteFill style={{opacity:ease((f+1)/10)}}>
      {!ok?<AbsoluteFill style={{...center,fontSize:60}}>待补画面</AbsoluteFill>:
      isPhoto?<Picture v={v} p={p} src={url(v.asset.file)}/>:
      v.mode==='map'?<Route points={v.points} p={p}/>:
      v.mode==='scroll'?<AbsoluteFill style={{...center,bottom:92}}>
        <div style={{...center,width:1520,minHeight:490,padding:'60px 100px',fontSize:v.text.length>70?48:60,
          lineHeight:1.7,background:'linear-gradient(95deg,#c6a674,#f5e5bf 11%,#eddbb6 88%,#b5986b)',color:ink,
          borderInline:'20px solid #753628',clipPath:'inset(0 '+(1-ease(p*3))*100+'% 0 0)'}}>{v.text}</div>
      </AbsoluteFill>:<Diagram v={v} p={p}/>}
    </AbsoluteFill>
    <AbsoluteFill style={{background:'linear-gradient(180deg,#0008,transparent 18%,transparent 71%,#000c)'}}/>
    <div style={{position:'absolute',top:56,left:84,fontSize:34,letterSpacing:8,borderLeft:'8px solid #bd5943',paddingLeft:20}}>中华上下五千年</div>
    <div style={{position:'absolute',top:56,right:84,fontSize:32,color:gold}}>
      {offline?'离线排版 · 无声':!v.audio?'待补配音':v.mode==='map'?'地点连线示意 · 非实测路径':isPhoto&&v.asset?.generated?'AI 场景示意':isPhoto&&v.asset?.illustration?'画面示意':''}
    </div>
    <div style={{position:'absolute',bottom:96,width:'100%',fontFamily:'PingFang SC,sans-serif',fontSize:56,fontWeight:600,
      textAlign:'center',textShadow:'0 2px 9px #000,0 0 4px #000'}}>{caption}</div>
  </AbsoluteFill>
}
export function Film({movie,origin,offline}){
  return <AbsoluteFill style={{background:ink}}>{movie.clips.map(v=>
    <Sequence key={v.from} from={v.from} durationInFrames={v.length}><Clip v={v} origin={origin} offline={offline}/></Sequence>)}</AbsoluteFill>
}
