import test from 'node:test'
import assert from 'node:assert/strict'
import {locate} from '../apps/research/locate.js'
import {init,apply} from '../apps/research/state.js'
import {tasks} from '../apps/research/tasks.js'
const pin={id:'S1',revision:1},pins=[pin],refs=[{...pin,line:2}]
const version=text=>({file:'same.md',text})
const turn=(id,role,parent)=>({id,role,parent,status:'ready',body:'fact [S1@1:L2]',refs})
function fixture(){
 return {...init(),scope:'local',
   library:[{id:'S1',versions:[version('a\r\noriginal'),version('b\nchanged')]},{id:'S2',versions:[version('other')]}],
   threads:[{id:'a',mode:'offline',title:'same',pins,turns:[turn('x','researcher',null),turn('w','writer','x'),turn('r','reviewer','w')]},
     {id:'b',mode:'offline',title:'same',pins:[{id:'S2',revision:1}],turns:[]}],
   reports:[{version:1,pins,refs,author:'writer',decision:'approved',body:'fact [S1@1:L2]',origin:{thread:'a',writer:'w',reviewer:'r'}}],
   deliveries:[{id:'d',version:1,file:'out.md',status:'verified',hash:'digest'}]}
}
const get=(s,key)=>locate(s,{scope:'local',key})
const keys=(s,id)=>get(s,id).related.map(x=>x.key)
test('All relationships are reversible, including adoption, handoff and delivery',()=>{
 const s=fixture(),before=structuredClone(s)
 const queue=new Set(['report/1'])
 for(const a of queue)for(const b of keys(s,a)){
   assert.ok(keys(s,b).includes(a))
   queue.add(b)
 }
 for(const k of ['source/S1/1/2','thread/a','task/w','turn/x','task/r','delivery/d'])assert.ok(queue.has(k))
 for(const k of ['source/S1/2','source/S2/1','thread/b'])assert.ok(!queue.has(k))
 assert.deepEqual(s,before)
})
test('Pinned CRLF line survives revision changes and cannot drift by title',()=>{
 const s=fixture()
 assert.equal(get(s,'source/S1/1/2').body,'original')
 assert.equal(get(s,'source/S1/2').body,'b\nchanged')
 assert.equal(get(s,'thread/same'),null)
 assert.equal(get(s,'source/same.md'),null)
})
test('Removed source, line, thread and report yield no substitute or dangling backlinks',()=>{
 const s=fixture()
 s.library.shift()
 s.threads.shift()
 s.reports=[]
 for(const k of ['source/S1/1','source/S1/1/2','report/1','turn/r','thread/a','task/w'])assert.equal(get(s,k),null)
 assert.deepEqual(keys(s,'delivery/d'),[])
})
test('Missing revision does not resolve against a later revision',()=>{
 const s=fixture()
 s.library[0].versions[0]=null
 assert.equal(get(s,'source/S1/1/2'),null)
 assert.ok(!keys(s,'report/1').some(k=>k.startsWith('source/')))
})
test('Wrong scope, malformed and ambiguous targets are unavailable',()=>{
 const s=fixture()
 for(const key of [null,{},'','report/01','report/1?edit','../report/1','source/S1/1/0','task/__proto__','x'.repeat(500)])
   assert.equal(get(s,key),null)
 assert.equal(locate(s,{scope:'other',key:'report/1'}),null)
 s.reports.push(structuredClone(s.reports[0]))
 assert.equal(get(s,'report/1'),null)
 assert.deepEqual(keys(s,'delivery/d'),[])
})
test('Superseded summaries keep pinned inputs and old unlinked cancellations remain unlinked',()=>{
 const s=fixture()
 s.work={id:'old',pins,mode:'offline',status:'cancelled'}
 const next=apply(s,{id:'next',intent:{name:'startSummary',payload:{base:'1-approved',pins:[{id:'S2',revision:1}],mode:'offline'}}})
 assert.deepEqual(keys(next,'task/old'),['source/S1/1'])
 assert.deepEqual(keys(next,'task/next'),['source/S2/1'])
 delete next.history[0].pins
 assert.deepEqual(keys(next,'task/old'),[])
 assert.equal(tasks(next).length,5)
})
test('Legacy saved summary can use its exact report revision without matching body text',()=>{
 const s=fixture()
 delete s.reports[0].origin
 s.history=[{id:'old',role:'summary',status:'saved',version:1}]
 assert.ok(keys(s,'source/S1/1').includes('task/old'))
 assert.ok(keys(s,'report/1').includes('task/old'))
 assert.ok(!keys(s,'report/1').includes('thread/a'))
})
