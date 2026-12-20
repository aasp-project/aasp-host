import test from 'node:test'
import assert from 'node:assert/strict'
import {client} from '@aasp/client'
import {runtime,newAgent} from '../runtime.mjs'
import {todo} from '../apps/todo/app.js'
import {app as research} from '../apps/research/state.js'

const add={name:'add',payload:{title:'sample',due:'2030-01-01'}}
function pair(t){
 const service=runtime()
 service.register(todo)
 const release=service.register(research)
 t.after(()=>service.close())
 return {service,api:client(service.core),a:service.forApp('todo'),b:service.forApp(research.id),release}
}
test('Client SDK launches both applications, shares task and isolates application access',async t=>{
 const {api,a,b,release,service}=pair(t)
 const task=await api.launch('todo'),workspace=await api.launch(research.id)
 const first=api.attach(task.id),second=api.attach(task.id)
 const stream=second.events('items')
 assert.equal((await stream.next()).value.value.tasks.length,0)
 const receipt=await first.submit(add)
 assert.equal((await stream.next()).value.value.tasks[0].id,receipt)
 first.detach()
 await assert.rejects(first.read('items'),/DETACHED/)
 assert.throws(()=>b.read(task.id,'library'),/INSTANCE_UNAVAILABLE/)
 assert.throws(()=>a.dispose(task.id,workspace.owner),/INSTANCE_UNAVAILABLE/)
 release()
 assert.throws(()=>b.launch(),/UNKNOWN_APP/)
 service.register(research)
 assert.throws(()=>b.launch(),/UNKNOWN_APP/)
 await assert.rejects(api.read(workspace.id,'library'),/INSTANCE_UNAVAILABLE/)
 assert.equal((await second.read('items')).tasks.length,1)
 await api.dispose(task)
 assert.deepEqual((await stream.next()).value,{type:'disposed'})
 await stream.return()
})
test('persistence failure does not publish a snapshot or consume state',t=>{
 const {a}=pair(t)
 const {instance:{id}}=a.launch({persist(){throw Error('DISK')}})
 let calls=0
 a.observe(id,'items',()=>calls++)
 assert.throws(()=>a.submit(id,add),/DISK/)
 assert.equal(calls,1)
 assert.deepEqual(a.read(id,'items').tasks,[])
})
test('agent handles expire at completion and disposal fences pending work',async t=>{
 const {a}=pair(t)
 const {instance:{id},owner}=a.launch()
 const actions=await a.withAgent(id,owner,(_,hooks)=>hooks)
 assert.throws(()=>actions.submit(add),/INSTANCE_UNAVAILABLE/)
 const wait=Promise.withResolvers()
 const job=a.withAgent(id,owner,async(_,hooks)=>{await wait.promise;hooks.submit(add)})
 a.dispose(id,owner)
 wait.resolve()
 await assert.rejects(job,/INSTANCE_UNAVAILABLE/)
})
test('snapshot restore uses new handles, returned projections cannot mutate state',t=>{
 const {a}=pair(t)
 let snapshot
 const x=a.launch({persist(v){snapshot=v}})
 a.submit(x.instance.id,add)
 a.dispose(x.instance.id,x.owner)
 const restored=a.launch({snapshot})
 assert.notEqual(x.owner,restored.owner)
 assert.notEqual(x.instance.id,restored.instance.id)
 a.read(restored.instance.id,'items').tasks[0].title='outside'
 assert.equal(a.read(restored.instance.id,'items').tasks[0].title,'sample')
})
test('agent only calls allowed tools and rejects repeated call IDs',async()=>{
 const h=newAgent()
 const stream=async function*(){
   yield {type:'block-end',block:{type:'tool-call',name:'write',id:'same',arguments:'{}'}}
   yield {type:'finish',reason:{kind:'tool-calls'}}
 }
 let calls=0
 const tools=[{name:'write',parameters:{properties:{},required:[]},execute(){calls++;return 'ok'}}]
 await assert.rejects(h.agent.generate({stream},[]),/INVALID_TOOL_CALL/)
 await assert.rejects(h.agent.generate({stream},tools),/INVALID_TOOL_CALL/)
 assert.equal(calls,1)
 h.dispose()
 await assert.rejects(h.agent.generate({stream},tools),/abort/i)
})
test('application release cancels scheduled effects and stale callbacks',()=>{
 let job,cancelled=false,writes=0
 const service=runtime({scheduler:{setTimeout(fn){job=fn;return fn},clearTimeout(){cancelled=true}}})
 const release=service.register(todo)
 const app=service.forApp('todo')
 const {instance:{id}}=app.launch({persist(){writes++}})
 const target=app.submit(id,add)
 app.submit(id,{name:'plan',payload:{id:target,version:1,due:'2030-01-02'}})
 release()
 assert.ok(cancelled)
 job()
 assert.equal(writes,2)
 service.close()
})
