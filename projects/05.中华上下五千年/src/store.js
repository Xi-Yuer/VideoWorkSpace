import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,writeFileSync,renameSync,readdirSync,unlinkSync} from 'node:fs'
import {retained} from './model.js'

const config=existsSync('../../tools/new_series.py')?'../../.env':'.env'
if(existsSync(config))process.loadEnvFile(config)
export const env=process.env
mkdirSync('local/media',{recursive:true})
const db=new DatabaseSync('local/history.sqlite')
db.exec(`
 CREATE TABLE IF NOT EXISTS episodes(id TEXT PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS cache(id TEXT PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,kind TEXT,cost REAL,status TEXT,created INTEGER);
 CREATE TABLE IF NOT EXISTS ledger(seq INTEGER PRIMARY KEY,request TEXT,kind TEXT,cost REAL,created INTEGER);
`)
export const hash=x=>createHash('sha256').update(x).digest('hex')
export const media=file=>'local/media/'+file
export const all=()=>db.prepare('SELECT data FROM episodes ORDER BY rowid DESC').all().map(r=>JSON.parse(r.data))
export function save(ep){
  db.prepare('INSERT INTO episodes VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(ep.id,JSON.stringify(ep))
}
export function put(bytes,ext){
  const file=hash(bytes)+'.'+ext
  if(!existsSync(media(file))){
    const tmp='local/'+randomUUID()
    writeFileSync(tmp,bytes)
    renameSync(tmp,media(file))
  }
  return file
}
export function cached(key){
  const row=db.prepare('SELECT data FROM cache WHERE id=?').get(key)
  if(!row)return
  const value=JSON.parse(row.data)
  if(!value.file||existsSync(media(value.file)))return value
}
export function remember(key,value){
  db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?)').run(key,JSON.stringify(value))
  return value
}
export function cleanup(){
  const episodes=all(),used=retained(episodes)
  for(const ep of episodes)for(const s of ep.shots){
    s.options=s.options.filter(a=>used.has(a.file))
    save(ep)
  }
  let removed=0
  for(const f of readdirSync(media('')))if(/^[0-9a-f]{64}\.(jpg|mp4|mp3)$/.test(f)&&!used.has(f)){
    unlinkSync(media(f))
    removed++
  }
  return removed
}
export const spent=()=>db.prepare('SELECT coalesce(sum(cost),0) AS total FROM ledger').get().total
export const pending=()=>db.prepare("SELECT id,kind,created FROM requests WHERE status='pending'").all()
export function unlock(id){
  db.prepare("UPDATE requests SET status='reviewed' WHERE id=? AND status='pending'").run(id)
}
function transaction(fn){
  db.exec('BEGIN IMMEDIATE')
  try{fn();db.exec('COMMIT')}
  catch(e){db.exec('ROLLBACK');throw e}
}
export async function paid(kind,params,cost,fn){
  const id=hash(JSON.stringify([kind,params]))
  const value=cached(id)
  if(value)return value
  transaction(()=>{
    if(db.prepare("SELECT 1 FROM requests WHERE id=? AND status='pending'").get(id))
      throw Error('上次计费状态不明，请在作品列表核账后解锁')
    const limit=Number(env.BUDGET_CNY)
    if(!(cost>=0&&Number.isFinite(cost)&&Number.isFinite(limit)&&limit>0&&spent()+cost<=limit))
      throw Error('缺少单价或超出栏目预算')
    db.prepare("INSERT OR REPLACE INTO requests VALUES(?,?,?,'pending',?)").run(id,kind,cost,Date.now())
    db.prepare('INSERT INTO ledger(request,kind,cost,created) VALUES(?,?,?,?)').run(id,kind,cost,Date.now())
  })
  const data=await fn()
  transaction(()=>{
    remember(id,data)
    db.prepare("UPDATE requests SET status='done' WHERE id=?").run(id)
  })
  return data
}
