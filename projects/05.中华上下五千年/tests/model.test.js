import test from 'node:test'
import assert from 'node:assert/strict'
import {active,available,commit,retained,split,timeline} from '../src/model.js'

test('短句、重复句、超长段落不漏字',()=>{
  const source='读史。读史。'+'甲'.repeat(130)+'。'
  const lines=split(source)
  assert.equal(lines.join(''),source)
  assert.equal(lines[0],lines[1])
  assert.ok(lines.every(s=>s.length<=52))
  assert.deepEqual(split('  '),[])
})
test('按实际时长向上取整，重配只移动后续起点',()=>{
  const shots=[1.01,2,3].map(seconds=>({versions:[{seconds,text:'示例'}],current:0}))
  assert.deepEqual(timeline(shots).clips.map(v=>v.from),[0,31,91])
  commit(shots[1],{seconds:3,text:'新旁白'})
  assert.deepEqual(timeline(shots).clips.map(v=>v.from),[0,31,121])
})
test('恢复旧版后两个版本的媒体均受保护',()=>{
  const s={versions:[]}
  commit(s,{audio:'voice',asset:{file:'first'}})
  commit(s,{...active(s),asset:{file:'second'}})
  s.current=0
  assert.equal(active(s).asset.file,'first')
  assert.deepEqual(retained([{shots:[s]}]),new Set(['first','second','voice']))
})
test('缺少地点或画面不能导出',()=>{
  assert.equal(available({mode:'pan'}),false)
  assert.equal(available({mode:'map',points:[]}),false)
  assert.equal(available({mode:'time',labels:['年份']}),true)
})
