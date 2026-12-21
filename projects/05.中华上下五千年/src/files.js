import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import {writeFile,readFile,rm} from 'node:fs/promises'
import {put} from './store.js'

const run=promisify(execFile)
export async function probe(file){
  const {stdout}=await run('ffprobe',['-v','error','-protocol_whitelist','file','-show_entries','format=duration:stream=width,height,codec_type','-of','json',file],{timeout:15000})
  const {format,streams}=JSON.parse(stdout)
  const video=streams.find(s=>s.codec_type==='video')
  const seconds=Number(format.duration)
  if(!video&&!(seconds>0))throw Error('无法取得配音时长')
  return {seconds,width:video?.width,height:video?.height}
}
export async function normalize(bytes,online=false){
  const head=bytes.subarray(0,16)
  const gif=head.toString('ascii',0,3)==='GIF'
  const movie=gif||head.toString('ascii',4,8)==='ftyp'||head.readUInt32BE(0)===0x1a45dfa3
  if(!movie&&head.readUInt16BE(0)!==0xffd8&&head.readUInt32BE(0)!==0x89504e47&&head.toString('ascii',8,12)!=='WEBP')throw Error('仅支持 JPEG、PNG、WebP、GIF、MP4 和 WebM')
  const tmp='local/'+randomUUID()
  const ext=movie?'mp4':'jpg',out=tmp+'.'+ext
  try{
    await writeFile(tmp,bytes)
    const {width,height,seconds}=await probe(tmp)
    if(!width||!height||width*height>80000000)throw Error('素材尺寸异常')
    if(online&&(Math.max(width,height)<1280||Math.min(width,height)<720))throw Error('清晰度不足')
    if(movie&&!(seconds>0))throw Error('视频时长无效')
    const args=movie?['-t','30','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart']:['-frames:v','1','-q:v','2']
    await run('ffmpeg',['-v','error','-nostdin','-protocol_whitelist','file','-i',tmp,'-map','0:v:0','-an','-vf',
      "scale='min(2560,iw)':'min(2560,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",...args,out],{timeout:90000})
    return {file:put(await readFile(out),ext),width,height,...(movie?{duration:Math.min(30,seconds)}:{})}
  }finally{await Promise.all([tmp,out].map(f=>rm(f,{force:true})))}
}
