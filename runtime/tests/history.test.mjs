import test from 'node:test'
import assert from 'node:assert/strict'
import {history} from '../apps/todo/hrs/history.js'

test('GUI retry evidence is isolated by client, table and key',()=>{
  const a=history(),b=history()
  try{
    const original={epoch:'local',request:{intent:['first']},tick:125.125}
    a.sent.set('op',original)
    a.known.set('op',{status:'running'})
    a.operations.set('op','receipt')
    a.targets.set('op','epoch')
    a.dead.add('op')
    original.request.intent.reverse()
    original.request.intent.push('changed')
    a.sent.get('op').request.intent.pop()
    assert.deepEqual(a.sent.get('op').request.intent,['first'])
    assert.equal(a.sent.get('op').tick,125.125)
    assert.equal(a.known.get('op').status,'running')
    assert.equal(a.operations.get('op'),'receipt')
    assert.equal(a.targets.get('op'),'epoch')
    assert.equal(a.dead.has('op'),true)
    assert.equal(b.sent.has('op'),false)
    assert.equal(b.dead.has('op'),false)
    assert.equal(a.sent.has('other'),false)
  }finally{a.close();b.close()}
})

test('old evidence survives turnover and the closed ledger fails closed',()=>{
  const h=history()
  try{
    h.sent.set('first',{epoch:'old',time:1,tick:2,window:30000})
    for(let i=0;i<2000;i++)h.sent.set(String(i),{epoch:'new',time:10,tick:i})
    assert.deepEqual(h.sent.get('first'),{epoch:'old',time:1,tick:2,window:30000})
    h.close()
    assert.throws(()=>h.sent.get('first'),/CLIENT_CLOSED/)
    assert.throws(()=>h.dead.add('epoch'),/CLIENT_CLOSED/)
  }finally{h.close()}
})
