import test from 'node:test'
import assert from 'node:assert/strict'
import {init,apply,restore,base,app} from '../apps/research/state.js'
import {roles,promptFor} from '../apps/research/roles.js'
import {decode} from '../apps/research/store.js'
import {passages} from '../apps/research/passages.js'
const act=(s,name,payload,id=crypto.randomUUID())=>apply(s,{id,intent:{name,payload}})
const source=text=>decode({file:'same.txt',bytes:Buffer.from(text).toString('base64')})
const pin=id=>[{id,revision:1}]
const create=(s,id,src)=>act(s,'createThread',{pins:pin(src),title:'same name',mode:'offline'},id)
const s1=act(init(),'importSource',source('First'))
const s2=act(s1,'importSource',source('Second'))
const both=create(create(s2,'A','S1'),'B','S2')
const start=(s,thread,id,role='researcher',parent=null)=>act(s,'startTurn',{thread,role,parent,base:base(s)},id)
const end=(s,thread,turn,body='First [S1@1:L1]')=>act(s,'endTurn',{thread,turn,body})
const evidence=end(start(both,'A','a'),'A','a')
const write=start(evidence,'A','w','writer','a')
const draft=end(write,'A','w')
const reviewed=end(start(draft,'A','r','reviewer','w'),'A','r')
const adopt=s=>act(s,'adoptDraft',{thread:'A',turn:'r'})
const human=s=>act(s,'editDraft',{pins:pin('S1'),body:'Human [S1@1:L1]',base:base(s)})
test('Two concurrent conversations, one active turn per conversation and no third job',()=>{
 const s=start(start(create(both,'C','S1'),'A','a'),'B','b')
 assert.throws(()=>start(s,'A','x'),/BUSY/)
 assert.throws(()=>start(s,'C','c'),/CAPACITY/)
 assert.throws(()=>act(s,'startSummary',{pins:pin('S1'),base:'0',mode:'offline'}),/CAPACITY/)
 const r=end(end(s,'B','b','Second [S2@1:L1]'),'A','a')
 assert.equal(r.threads[0].turns[0].refs[0].id,'S1')
 assert.equal(r.threads[1].turns[0].refs[0].id,'S2')
})
test('Foreign source and cross-thread or wrong-role parents fail closed',()=>{
 assert.throws(()=>end(start(both,'B','b'),'B','b'),/INVALID_CITATION/)
 assert.throws(()=>start(evidence,'B','b','writer','a'),/BAD_HANDOFF/)
 assert.throws(()=>start(evidence,'A','x','reviewer','a'),/BAD_HANDOFF/)
 assert.throws(()=>start(evidence,'A','x','export','a'),/UNKNOWN_ROLE/)
 assert.throws(()=>act(evidence,'adoptDraft',{thread:'A',turn:'a'}),/BAD_HANDOFF/)
})
test('Only the selected excerpts and validated parent go into the role request',()=>{
 const t=evidence.threads[0]
 const groups=passages(evidence,t.pins,false)
 const prompt=promptFor('writer',groups,t.pins,t.turns[0])
 assert.match(prompt,/Prior researcher/)
 assert.doesNotMatch(prompt,/Second|same name|same.txt/)
 assert.throws(()=>promptFor('writer',groups,t.pins,{body:'[S2@1:L1]'}),/BAD_HANDOFF/)
 assert.deepEqual(Object.values(roles).map(r=>r.tool),['collectEvidence','proposeDraft','reviewEvidence'])
})
test('A review cannot approve or export. Owner adoption is separate and single use',()=>{
 assert.equal(reviewed.reports.length,0)
 const r=adopt(reviewed)
 assert.equal(r.reports[0].decision,'review')
 assert.throws(()=>act(r,'requestExport',{base:base(r),file:'x.md'}),/REVIEW_REQUIRED/)
 assert.throws(()=>adopt(r),/BAD_HANDOFF/)
 assert.deepEqual(r.reports[0].origin,{thread:'A',writer:'w',reviewer:'r'})
})
test('Human edit, review decision and new source fence late output',()=>{
 const edited=end(human(write),'A','w')
 assert.equal(edited.threads[0].turns.at(-1).status,'stale')
 assert.equal(edited.reports[0].body,'Human [S1@1:L1]')
 const w=start(human(evidence),'A','w2','writer','a')
 const approved=act(w,'reviewDraft',{base:base(w),decision:'approved'})
 assert.equal(end(approved,'A','w2').threads[0].turns.at(-1).status,'stale')
 assert.throws(()=>adopt(human(reviewed)),/CONFLICT/)
 const revised=act(reviewed,'refreshSource',{...source('Changed'),id:'S1',revision:1})
 assert.throws(()=>adopt(revised),/SOURCE_CHANGED/)
})
test('Cancellation is scoped and late completions cannot replace a newer turn',()=>{
 const running=start(start(both,'A','a'),'B','b')
 const s=act(running,'cancelTurn',{thread:'A',turn:'a'})
 assert.equal(s.threads[1].turns[0].status,'running')
 assert.throws(()=>end(start(s,'A','new'),'A','a'),/STALE_TURN/)
 assert.equal(restore(s).threads[1].turns[0].status,'interrupted')
})
test('Prior snapshots gain an empty threads projection and retain existing reports',()=>{
 const s=human(s2)
 delete s.serial;delete s.threads
 const r=restore(s)
 assert.deepEqual(app.read(r,'threads'),[])
 assert.equal(app.read(r,'report')[0].body,'Human [S1@1:L1]')
})
