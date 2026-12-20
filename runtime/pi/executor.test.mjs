import test from 'node:test'
import assert from 'node:assert/strict'
import {createAdapters} from '../adapters.mjs'
import {piTurn} from './executor.mjs'
import {select} from '../select.mjs'
import {receipt} from './receipt.mjs'
import {setTimeout as wait} from 'node:timers/promises'

const call=(id,value=id)=>({type:'tool-call',id,name:'edit',arguments:JSON.stringify({value})})
function setup(plan,action){
  const abort=new AbortController(),writes=[],steps=[]
  const ctx=createAdapters({executeTurn:process.env.TEST_LIGHT?undefined:piTurn,async *transport(_,input){
    steps.push(input.exchanges)
    const calls=await plan(steps.length,input)
    for(const block of calls)yield {type:'block-end',block}
    yield {type:'finish',reason:{kind:calls.length?'tool-calls':'stop'}}
  }})
  const h=ctx.newAgent(),turn={active:()=>true,emit(){},signal:abort.signal}
  const model=ctx.bindModel({timeout:2000},new Map([[h.agent.id,turn]]),()=>[])
  const tool={name:'edit',parameters:{properties:{value:{type:'string'}},required:['value']},
    async execute({value},{signal}){
      await action?.(value,signal)
      writes.push(value)
      return 'business-'+value
    }}
  return {abort,writes,steps,h,turn,run:()=>h.agent.generate(model,[tool])}
}
const pair=n=>n===1?[call('a'),call('b')]:[]
for(const [kind,bad,code] of [
  ['duplicate',call('a'),/INVALID_TOOL_CALL/],
  ['empty ID',call(' '),/INVALID_TOOL_CALL/],
  ['unknown',{...call('b'),name:'other'},/INVALID_TOOL_CALL/],
  ['invalid',call('b',1),/INVALID_ARGUMENT/]
])test('preflight '+kind,async()=>{
  const t=setup(()=>[call('a'),bad])
  await assert.rejects(t.run(),code)
  assert.deepEqual(t.writes,[])
  assert.equal(t.steps.length,1)
})
test('cross-step duplicate rejects whole second batch',async()=>{
  const t=setup(n=>n===1?[call('a')]:[call('b'),call('a')])
  await assert.rejects(t.run(),/INVALID_TOOL_CALL/)
  assert.deepEqual(t.writes,['a'])
  assert.equal(t.steps.length,2)
})
test('ordered async tools return host results, never internal ack',async()=>{
  let active=0,peak=0
  const t=setup(pair,async()=>{peak=Math.max(peak,++active);await wait(4);active--})
  await t.run()
  assert.equal(peak,1)
  assert.deepEqual(t.writes,['a','b'])
  assert.deepEqual(t.steps[1].slice(1).map(m=>m.content[0].text),['business-a','business-b'])
})
test('original error stops queued tools and inference, fresh generation recovers',async()=>{
  const t=setup(n=>n<=2?pair(1):[],()=>{if(t.steps.length===1)throw Error('SAVE_FAILED')})
  await assert.rejects(t.run(),/SAVE_FAILED/)
  assert.deepEqual(t.writes,[])
  assert.equal(t.steps.length,1)
  await t.run()
  assert.deepEqual(t.writes,['a','b'])
})
test('second tool failure does not replay first',async()=>{
  const t=setup(pair,v=>{if(v==='b')throw Error('STALE_TASK')})
  await assert.rejects(t.run(),/STALE_TASK/)
  assert.deepEqual(t.writes,['a'])
  assert.equal(t.steps.length,1)
})
test('reentrant generation is rejected, separate agents remain isolated',async()=>{
  const gate=Promise.withResolvers()
  const a=setup(async n=>{await gate.promise;return pair(n)}),b=setup(pair)
  const pending=a.run()
  await assert.rejects(a.run(),/TURN_BUSY/)
  await b.run()
  assert.deepEqual(a.writes,[])
  gate.resolve()
  await pending
  assert.deepEqual(a.writes,['a','b'])
  assert.deepEqual(b.writes,['a','b'])
})
test('pre-abort blocks provider',async()=>{
  const t=setup(pair)
  t.abort.abort()
  await assert.rejects(t.run(),{name:'AbortError'})
  assert.equal(t.steps.length,0)
})
test('late model response after cancellation cannot write',async()=>{
  const entered=Promise.withResolvers(),gate=Promise.withResolvers()
  const t=setup(async()=>{entered.resolve();await gate.promise;return pair(1)})
  const pending=t.run()
  await entered.promise
  t.abort.abort()
  gate.resolve()
  await assert.rejects(pending)
  assert.deepEqual(t.writes,[])
})
test('dispose during cooperative tool blocks pending work',async()=>{
  const entered=Promise.withResolvers()
  const t=setup(pair,async(_,signal)=>{entered.resolve();await wait(2000,null,{signal})})
  const pending=t.run()
  await entered.promise
  t.h.dispose()
  await assert.rejects(pending,{name:'AbortError'})
  assert.deepEqual(t.writes,[])
  assert.equal(t.steps.length,1)
})
test('loss of authority before second tool stops write',async()=>{
  const t=setup(pair,()=>{t.turn.active=()=>false})
  await assert.rejects(t.run(),/NO_ACTIVE_TURN/)
  assert.deepEqual(t.writes,['a'])
})
test('six provider step budget',async()=>{
  const t=setup(n=>[call(String(n))])
  await assert.rejects(t.run(),/STEP_LIMIT/)
  assert.equal(t.steps.length,6)
})
test('disk receipt survives loss of final response and blocks replay',async()=>{
  const proof=receipt()
  try{
    const t=setup(n=>{if(n===2)throw Error('HTTP 503');return [call('p')]},
      ()=>proof.submit('plan',{id:'t1',version:1,due:'2030-02-03'}))
    await assert.rejects(t.run(),/HTTP 503/)
    assert.equal(proof.check(true),'interrupted')
    assert.equal(t.steps.length,2)
  }finally{proof.close()}
})
test('two indices cannot share ID even if merged fragments would form valid JSON',async()=>{
  const ctx=createAdapters(await select(process.env.TEST_LIGHT?{}:{AASP_EXECUTOR:'pi-agent-core',AASP_TRANSPORT:'pi-ai'}))
  const h=ctx.newAgent(),turn={active:()=>true,emit(){}}
  const calls=['{"value":','"ok"}'].map((args,index)=>({id:'collision',index,function:{name:'edit',arguments:args}}))
  const data='data: '+JSON.stringify({choices:[{delta:{tool_calls:calls},finish_reason:'tool_calls'}]})+'\n\n'
  const model=ctx.bindModel({model:'fixture',timeout:2000,request:async()=>new Response(data)},new Map([[h.agent.id,turn]]),
    ()=>[{role:'system',content:'test'},{role:'user',content:'test'}])
  let writes=0
  await assert.rejects(h.agent.generate(model,[{name:'edit',description:'test',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']},execute:()=>{writes++}}]),/DUPLICATE_TOOL_ID/)
  assert.equal(writes,0)
})
