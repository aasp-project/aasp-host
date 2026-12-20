import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chatCompletions} from '../chat.mjs'
const input=(signal,text='demo')=>({signal,prompt:[{role:'user',content:text}],tools:[],exchanges:[],state:new Map()})
async function turn(request,signal,text){
 const events=[]
 for await(const e of chatCompletions({request,model:'fixture'},input(signal,text)))events.push(e)
 return events
}
const response=text=>new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
test('abort before scheduling or while queued never sends',async()=>{
 for(const before of [true,false]){
  let calls=0
  const c=new AbortController()
  if(before)c.abort()
  const out=turn(()=>{calls++;return response('unexpected')},c.signal)
  if(!before)c.abort()
  await assert.rejects(out,{name:'AbortError'})
  assert.equal(calls,0)
 }
})
test('deadline during queue never sends',async()=>{
 let sent=0
 const c=new AbortController()
 const out=turn(()=>{sent++;return response('unexpected')},c.signal)
 queueMicrotask(()=>c.abort(new DOMException('deadline','TimeoutError')))
 await assert.rejects(out,{name:'TimeoutError'})
 assert.equal(sent,0)
})
test('concurrent requests retain independent cancellation and responses',{timeout:3000},async()=>{
 let n=0,release
 const gate=new Promise(ok=>{release=ok})
 const run=async(payload,signal)=>{
  if(++n===8)release()
  await gate
  signal.throwIfAborted()
  return response(payload.messages[0].content)
 }
 const controllers=Array.from({length:8},()=>new AbortController())
 const out=await Promise.all(controllers.map((c,i)=>turn(run,c.signal,'job'+i)))
 assert.equal(n,8)
 out.forEach((events,i)=>assert.equal(events.find(e=>e.type==='block-end').block.text,'job'+i))
})
test('HTTP and truncated stream failures do not replay',async()=>{
 for(const res of [new Response(null,{status:503}),new Response('data: {}\n\n')]){
  let n=0
  await assert.rejects(turn(()=>{n++;return res},new AbortController().signal),/503|INCOMPLETE_STREAM/)
  assert.equal(n,1)
 }
})
