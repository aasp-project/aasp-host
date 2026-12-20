import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaces} from '../apps/todo/workspace.js'
import {reconcileTurn} from '../apps/todo/sdk/recovery.js'
import {lifecycle} from '../apps/todo/sdk/lifecycle.js'
function setup(){
 let saved,fail=false
 const w=workspaces({save(_,record){if(fail)throw Error('SAVE_FAILED');saved=structuredClone(record)}},new Map(),true,{id:'todo',describe:()=>({})})
 const x={}
 w.bind(x,{items:[],history:[],messages:[]})
 const key=crypto.randomUUID()
 w.begin(x,'op',key,'sample',null)
 const add=(actor='agent')=>w.commit(x,['item'],{id:'item',intent:{name:'add'}},actor)
 return {w,x,add,key,read:()=>saved,block:()=>{fail=true}}
}
test('tool effect and receipt restored together after process loss',()=>{
 const {w,x,add,key,read}=setup()
 add()
 assert.equal(w.journal(x).pending.phase,'running')
 const restored={}
 w.bind(restored,read())
 const j=w.journal(restored)
 assert.equal(j.pending.phase,'interrupted')
 assert.equal(j.pending.changes[0].id,restored.record.items[0])
 assert.equal(reconcileTurn([j.pending],{requestId:key}).hasChanges,true)
 assert.throws(()=>w.begin(restored,'again',crypto.randomUUID(),' sample ',null),/DUPLICATE/)
})
test('rollback removes the effect and the matching proof, user edits cannot become tool receipts',()=>{
 const {w,x,add,read}=setup()
 add()()
 assert.deepEqual(read().items,[])
 add('user')
 assert.deepEqual(w.journal(x).pending.changes,[])
})
test('disk error at tool write leaves no false receipt',()=>{
 const {add,block,read}=setup()
 block()
 assert.throws(add,/SAVE_FAILED/)
 assert.deepEqual(read().pending.changes,[])
})
test('terminal write failure keeps durable evidence',()=>{
 const {w,x,add,block,read}=setup()
 add()
 block()
 assert.throws(()=>w.complete(x,'op','sample','done',[]),/SAVE_FAILED/)
 assert.equal(read().pending.changes.length,1)
 assert.equal(read().messages.length,0)
})
test('completion replaces pending evidence, reused request blocked and prior formats preserved',()=>{
 const {w,x,add,key}=setup()
 add()
 w.complete(x,'op','sample','done',['todo_add'])
 const j=w.journal(x)
 assert.equal(j.pending,null)
 assert.equal(reconcileTurn(j.messages,{requestId:key}).status,'completed')
 assert.throws(()=>w.begin(x,'new',key,'different',null),/DUPLICATE/)
 const old={record:{messages:[],history:[{actor:'agent',name:'add'}],pendingTurn:true}}
 assert.equal(w.journal(old).pending,null)
})
test('two views retain independent drafts, conflict detected on refresh, detach and reattach',async()=>{
 let state={version:1}
 const c=lifecycle({attach:()=>({read:async()=>state,detach(){}})},{host:'h',principal:'p',conflict:(base,fresh)=>base.version!==fresh.version})
 const a=c.attach('i'),b=c.attach('i')
 await a.refresh()
 a.edit('mine',state)
 state={version:2}
 await b.refresh()
 await a.refresh()
 assert.equal(a.snapshot().draft.conflict,true)
 assert.equal(a.snapshot().draft.value,'mine')
 assert.equal(b.snapshot().draft,null)
 b.stop()
 const newView=c.attach('i')
 await newView.refresh()
 assert.equal(newView.snapshot().value.version,2)
 c.revoke()
 assert.equal(c.resources(),0)
 assert.equal(a.snapshot().draft,null)
})
test('settled window stays bounded while unresolved operations survive',async()=>{
 let i=0
 const c=lifecycle({attach:()=>({submit:async()=>{if(!i++)throw Error('lost');return String(i)},detach(){}})},{host:'h',principal:'p',committed:true})
 const a=c.attach('i')
 await assert.rejects(a.submit({name:'add'}),/lost/)
 for(let k=0;k<1000;k++)await a.submit({name:'add'})
 assert.equal(c.operations().length,100)
 assert.equal(c.operations().filter(x=>x.review).length,1)
 c.revoke()
})
