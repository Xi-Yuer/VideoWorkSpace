import test from 'node:test'
import assert from 'node:assert/strict'
import {expand,score,references} from '../src/queries.js'

test('创世叙事使用主体别名，排除同名技术产品',()=>{
  const q=expand(['盘古挥斧劈混沌','Pangu axe chaos'])
  assert.equal(q.main,'Pangu')
  assert.ok(q.commons.includes('盤古'))
  assert.ok(score(references(q.terms)[0],q.terms)>=10)
  assert.ok(score({title:'Pangu jailbreak'},q.terms)<0)
})
test('帝江插画使用位图预览，普通检索不注入神话图',()=>{
  assert.match(references(expand(['帝江七窍']).terms)[0].url,/\.svg\.png$/)
  assert.deepEqual(references(expand(['铜镜']).terms),[])
})
test('部分词命中只列为人工候选，单一泛词不匹配',()=>{
  const terms=['ancient Chinese bronze vessel']
  const rank=score({title:'Chinese bronze',width:1920,height:1080},terms)
  assert.ok(rank>0&&rank<10)
  assert.ok(score({title:'ancient'},terms)<0)
})
