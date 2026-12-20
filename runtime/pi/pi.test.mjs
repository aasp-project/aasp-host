import test from 'node:test'
import assert from 'node:assert/strict'
import {piAI} from './pi.mjs'
import {createAdapters} from '../adapters.mjs'
import {chatCompletions} from '../chat.mjs'
const frame=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n'
const prompt=[{role:'system',content:'test'},{role:'user',content:'test'}]
function input(signal){return {prompt,exchanges:[],tools:[],state:new Map(),signal}}
const config=request=>({model:'fixture',max:512,temperature:0,timeout:3000,request})
test('incremental text before EOF, abort propagates to host request',async()=>{
  const ac=new AbortController()
  let cancelled=false,received
  const cfg=config(async(body,signal)=>{
    received=signal
    return new Response(new ReadableStream({start(c){
      c.enqueue(new TextEncoder().encode(frame({content:'first'})))
    },cancel(){cancelled=true}}))
  })
  const it=piAI(cfg,input(ac.signal))
  assert.equal((await it.next()).value.type,'block-start')
  assert.equal((await it.next()).value.text,'first')
  ac.abort()
  assert.ok(received.aborted)
  assert.equal(cancelled,true)
  await assert.rejects(it.next(),{name:'AbortError'})
})
test('no request on pre-abort',async()=>{
  let n=0
  await assert.rejects(Array.fromAsync(piAI(config(()=>n++),input(AbortSignal.abort()))),{name:'AbortError'})
  assert.equal(n,0)
})
test('no automatic retry on 429',async()=>{
  let n=0
  await assert.rejects(Array.fromAsync(piAI(config(()=>{n++;return new Response('private',{status:429})}),input(new AbortController().signal))),/HTTP 429/)
  assert.equal(n,1)
})
for(const [label,transport] of [['default',undefined],['explicit',chatCompletions],['pi',piAI]]){
  test(label+' serial tool order and results',async()=>{
    const a=createAdapters({transport}),h=a.newAgent(),writes=[]
    const calls=['a','b'].map((id,index)=>({index,id,type:'function',function:{name:'echo',arguments:JSON.stringify({id})}}))
    let count=0,reply
    const cfg=config(async body=>{
      if(++count===1)return new Response(frame({tool_calls:calls},'tool_calls'))
      reply=body.messages.filter(m=>m.role==='tool').map(m=>m.tool_call_id)
      return new Response(frame({content:'ok'},'stop'))
    })
    const turns=new Map([[h.agent.id,{active:()=>true,emit(){}}]])
    const tool={name:'echo',description:'test',parameters:{type:'object',required:['id'],properties:{id:{type:'string'}}},execute:async({id})=>{writes.push(id);return id}}
    try{await h.agent.generate(a.bindModel(cfg,turns,()=>prompt),[tool])}finally{h.dispose()}
    assert.deepEqual(writes,['a','b'])
    assert.deepEqual(reply,writes)
    assert.equal(count,2)
  })
}
for(const [label,body] of [['length',frame({content:'partial'},'length')],['cut',frame({content:'partial'})],
  ['broken args',frame({tool_calls:[{index:0,id:'x',function:{name:'echo',arguments:'{"x":1'}}]},'tool_calls')]]){
  test('reject '+label,async()=>{
    const out=[]
    await assert.rejects(async()=>{for await(const f of piAI(config(()=>new Response(body)),input(new AbortController().signal)))out.push(f)})
    assert.ok(!out.some(f=>f.type==='finish'||f.block?.type==='tool-call'))
  })
}
