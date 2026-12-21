import {createServer} from 'node:http'
import {createReadStream,statSync,readFileSync} from 'node:fs'
import {extname} from 'node:path'
import {build} from 'esbuild'
import {all,cleanup,env,save,spent,pending,unlock} from './store.js'
import {create,job} from './pipeline.js'

const host='127.0.0.1:'+Number(env.HISTORY_PORT||4181),origin='http://'+host
const page='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>中华上下五千年 · 制作台</title><link rel="stylesheet" href="/style.css"><body><div id="root"></div><script src="/app.js"></script></body></html>'
await build({entryPoints:['src/app.jsx'],outfile:'.cache/app.js',bundle:true,minify:true,define:{'process.env.NODE_ENV':'"production"'}})
const types={'.jpg':'image/jpeg','.mp3':'audio/mpeg','.mp4':'video/mp4','.js':'text/javascript','.css':'text/css','.json':'application/json','.txt':'text/plain;charset=utf-8'}
function stream(req,res,path){
  const {size}=statSync(path)
  const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
  const start=range?Number(range[1]):0,end=range?.[2]?Math.min(size-1,Number(range[2])):size-1
  if(start>end)return res.writeHead(416).end()
  res.setHeader('Accept-Ranges','bytes')
  if(range)res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`)
  res.writeHead(range?206:200,{'Content-Type':types[extname(path)],'Content-Length':end-start+1})
  const file=createReadStream(path,{start,end})
  file.on('error',()=>res.destroy()).pipe(res)
  res.on('close',()=>file.destroy())
}
async function body(req){
  let size=0
  const chunks=[]
  for await(const chunk of req){
    size+=chunk.length
    if(size>61000000)throw Error('文件过大')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
let running=false
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  const json=(data,status=200)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  const path=req.url.split('?')[0]
  if(req.headers.host!==host)return res.writeHead(403).end()
  try{
    if(req.method==='GET'&&/^\/media\/[a-f0-9]{64}\.(jpg|mp3|mp4)$/.test(path)){
      res.setHeader('Access-Control-Allow-Origin','*')
      return stream(req,res,'local'+path)
    }
    if(req.headers.origin&&req.headers.origin!==origin)return res.writeHead(403).end()
    if(req.method==='GET'){
      if(path==='/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page)
      if(path==='/app.js')return stream(req,res,'.cache/app.js')
      if(path==='/style.css')return stream(req,res,'src/style.css')
      if(/^\/outputs\/[a-f0-9-]{36}\/\d+\/(video\.mp4|report\.json|credits\.txt)$/.test(path))return stream(req,res,path.slice(1))
    }
    if(path!=='/api'||req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return res.writeHead(403).end()
    const input=await body(req)
    const episodes=all()
    let ep=episodes.find(e=>e.id===input.id)
    if(input.action==='state')return json({
      ep,running,pix:!!env.PIXABAY_API_KEY,items:episodes.map(({id,title,status,created})=>({id,title,status,created})),
      budget:env.BUDGET_CNY,cost:spent(),pending:running?[]:pending(),art:env.HISTORY_AUTO_ART==='1',
      example:readFileSync('content/example.txt','utf8')
    })
    if(running)return json({error:'请等待当前任务完成'},409)
    if(input.action==='unlock'){unlock(input.key);return json({})}
    if(input.action==='cleanup')return json({removed:cleanup()})
    if(input.action==='create'){
      ep=create(input)
      input.action='generate'
    }
    if(!ep)return json({error:'找不到作品'},404)
    running=true
    job(ep,input,origin).finally(()=>{running=false}).catch(()=>console.error('本地任务保存失败，请检查磁盘'))
    return json({id:ep.id})
  }catch(e){if(!res.headersSent)json({error:/^[\u4e00-\u9fff]/.test(e.message)?e.message:'请求或文件不可用'},400)}
})
server.listen(Number(env.HISTORY_PORT||4181),'127.0.0.1',()=>{
  for(const ep of all())if(ep.busy){ep.busy=false;ep.status='任务中断，请继续生成';save(ep)}
  console.log('中华上下五千年 '+origin)
})
