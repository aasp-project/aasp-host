import test from 'node:test'
import assert from 'node:assert/strict'
import {finishStream} from '../finish.mjs'
const bytes=s=>new TextEncoder().encode(s)
const marker='data: [DONE]\n'
function fixture(parts){
 let stream,cancelled=false
 const r=new Response(new ReadableStream({
  start(c){stream=c;for(const s of parts)c.enqueue(bytes(s))},
  cancel(){cancelled=true}
 }))
 return {r,stream,cancelled:()=>cancelled}
}
test('SSE split terminator and delayed EOF',async()=>{
 const f=fixture(['data: {}\r\n','data: [DO','NE]\r\n','tail'])
 setTimeout(()=>f.stream.close(),45)
 assert.equal(await finishStream(f.r).text(),'data: {}\r\ndata: [DONE]\r\n')
 assert(!f.cancelled())
})
test('SSE stalled tail is cancelled',{timeout:1500},async()=>{
 const f=fixture([marker])
 const start=performance.now()
 assert.equal(await finishStream(f.r).text(),marker)
 assert(f.cancelled()&&performance.now()-start>=220)
})
test('SSE byte budget stops a long tail',async()=>{
 const f=fixture([marker,'a'.repeat(8192)])
 assert.equal(await finishStream(f.r).text(),marker)
 assert(f.cancelled())
})
test('user abort before and after marker',async()=>{
 for(const part of ['data: {',marker]){
  const f=fixture([part]),ac=new AbortController()
  const result=finishStream(f.r,ac.signal).text()
  setTimeout(()=>ac.abort(),10)
  await assert.rejects(result,{name:'AbortError'})
  assert(f.cancelled())
  const stalled=fixture([part]),timeout=new AbortController()
  const pending=finishStream(stalled.r,timeout.signal).text()
  setTimeout(()=>timeout.abort(new DOMException('deadline','TimeoutError')),10)
  await assert.rejects(pending,{name:'TimeoutError'})
  assert(stalled.cancelled())
 }
})
test('failure before marker propagates and late close preserves completed content',async()=>{
 for(const part of ['data: {"text":"[DONE]"}\n',marker]){
  const f=fixture([part])
  const result=finishStream(f.r).text()
  setTimeout(()=>f.stream.error(Error('reset')),10)
  if(part===marker)assert.equal(await result,part)
  else await assert.rejects(result,/reset/)
 }
})
test('HTTP failures, missing body and consumer cancellation',async()=>{
 for(const r of [new Response('fail',{status:503}),new Response(null)])assert.equal(finishStream(r),r)
 const f=fixture(['data: {}\n'])
 await finishStream(f.r).body.cancel()
 assert(f.cancelled())
})
