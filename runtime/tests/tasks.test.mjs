import test from 'node:test'
import assert from 'node:assert/strict'
import {receipt,tasks} from '../apps/research/tasks.js'
import {init,apply,restore,app} from '../apps/research/state.js'
import {decode} from '../apps/research/store.js'

const act=(s,name,payload,id=crypto.randomUUID())=>apply(s,{id,intent:{name,payload}})
const lib=act(init(),'importSource',decode({file:'brief.txt',bytes:Buffer.from('One').toString('base64')}))
const pins=[{id:'S1',revision:1}]
const p={action:'startSummary',key:crypto.randomUUID(),mode:'offline',pins,base:'0'}
const begin=(s,params,id)=>act(s,params.action,{...params,receipt:receipt(s,params)},id)
const s=begin(lib,p,'one')
const stop=act(s,'cancelSummary',{work:'one'})
const result={work:'one',body:'One [S1@1:L1]'}
const saved=act(s,'finish',result)
test('Request keys are required and bound to the original operation and input',()=>{
 for(const key of [undefined,123,'','user supplied text'])assert.throws(()=>receipt(lib,{...p,key}),/INVALID_KEY/)
 assert.equal(receipt(s,p),null)
 for(const change of [{mode:'live'},{base:'2'},{pins:[]},{action:'startTurn'}])
   assert.throws(()=>receipt(s,{...p,...change}),/KEY_CONFLICT/)
})
test('Cancelling a summary fences a delayed completion and repeated cancellation',()=>{
 assert.throws(()=>act(stop,'finish',result),/STALE_WORK/)
 assert.throws(()=>act(stop,'cancelSummary',{work:'one'}),/STALE_WORK/)
 assert.throws(()=>act(saved,'cancelSummary',{work:'one'}),/STALE_WORK/)
 assert.equal(stop.reports.length,0)
 assert.equal(receipt(stop,p),null)
})
test('Successive summaries preserve receipt, result version and replay protection',()=>{
 const newer=begin(saved,{...p,key:crypto.randomUUID(),base:'1-review'},'two')
 assert.deepEqual(tasks(newer).map(t=>t.id),['two','one'])
 assert.equal(receipt(newer,p),null)
 assert.equal(tasks(newer)[1].version,1)
 assert.throws(()=>act(newer,'finish',result),/STALE_WORK/)
 assert.throws(()=>act(newer,'cancelSummary',{work:'one'}),/STALE_WORK/)
})
test('Restart is idempotent and blocks late completion across both task kinds',()=>{
 const thread=act(s,'createThread',{title:'A',pins,mode:'offline'},'t')
 const q={action:'startTurn',thread:'t',role:'researcher',parent:null,base:'0',key:crypto.randomUUID()}
 const after=restore(begin(thread,q,'turn'))
 assert.deepEqual(tasks(after).map(t=>t.status),['interrupted','interrupted'])
 assert.deepEqual(restore(structuredClone(after)),after)
 assert.equal(receipt(after,q),null)
 assert.equal(receipt(after,p),null)
 assert.throws(()=>act(after,'finish',result),/STALE_WORK/)
 assert.throws(()=>act(after,'endTurn',{thread:'t',turn:'turn',body:result.body}),/STALE_TURN/)
 assert.equal(after.reports.length,0)
})
test('Read-only projection never includes the generated body and cannot mutate work',()=>{
 const view=app.read(saved,'tasks')
 assert.ok(!JSON.stringify(view).includes('One [S1'))
 view[0].status='running'
 assert.equal(tasks(saved)[0].status,'saved')
})
test('Pre-receipt summaries survive migration and can be superseded',()=>{
 const prior=structuredClone(stop)
 delete prior.work.receipt
 const next=begin(restore(prior),{...p,key:crypto.randomUUID()},'two')
 assert.equal(tasks(next)[1].key,'one')
 assert.equal(tasks(next)[1].status,'cancelled')
})
