import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaces} from '../apps/todo/workspace.js'
import {apply,init,restore} from '../apps/research/state.js'

test('Todo persists before publication and rejects stale rollback',()=>{
 let saved, fail=false
 const w=workspaces({save(key,record){if(fail)throw Error('disk');saved=record}},new Map(),false,{})
 const previous={items:[],history:[]},x={record:previous,key:'a'}
 const undo=w.commit(x,[1])
 assert.equal(saved,x.record)
 undo()
 assert.equal(saved,previous)
 assert.equal(x.record,previous)
 fail=true
 assert.throws(()=>w.commit(x,[2]),/disk/)
 assert.equal(x.record,previous)
 fail=false
 const stale=w.commit(x,[3])
 w.save(x,{pendingTurn:true})
 assert.throws(stale,/STALE_ROLLBACK/)
 assert.equal(saved.pendingTurn,true)
})
test('Todo shares concurrent opens and removes failed flights',async()=>{
 const w=workspaces({load:()=>({appId:'todo'})},new Map(),false,{id:'todo'})
 await assert.rejects(w.reopen('x',()=>{throw Error('retry')}),/retry/)
 let count=0
 const open=()=>w.reopen('x',()=>++count)
 assert.deepEqual(await Promise.all([open(),open()]),[1,1])
 assert.equal(await open(),2)
})
test('Research retains untouched thread identity and isolates restored state',()=>{
 const send=(s,id,name,payload)=>apply(s,{id,intent:{name,payload}})
 let s=send(init(),'s','importSource',{file:'x',text:'example'})
 for(const id of ['a','b'])s=send(s,id,'createThread',{pins:[{id:'S1',revision:1}],mode:'offline',title:id})
 const active=send(s,'t','startTurn',{thread:'a',role:'researcher',parent:null,base:'0'})
 assert.equal(s.threads[0].turns.length,0)
 assert.equal(s.threads[1],active.threads[1])
 const p={thread:'a',turn:'t'}
 assert.throws(()=>send(active,'bad','endTurn',p),/INVALID_DRAFT/)
 const done=send(active,'ok','endTurn',{...p,body:'result [S1@1:L1]'})
 const cancelled=send(active,'stop','cancelTurn',p)
 const status=s=>s.threads[0].turns[0].status
 assert.deepEqual([active,done,cancelled,restore(active)].map(status),['running','ready','cancelled','interrupted'])
 const copy=restore(done)
 copy.library[0].versions[0].text='changed'
 assert.equal(s.library[0].versions[0].text,'example')
})
