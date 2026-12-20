import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,symlinkSync,readdirSync} from 'node:fs'
import {app,init,base,head,hash,pin,restore} from '../apps/research/state.js'
import {decode,filename,store} from '../apps/research/store.js'
import {passages} from '../apps/research/passages.js'

const dir=t=>{const path=mkdtempSync(join(tmpdir(),'research-'));t.after(()=>rmSync(path,{force:true,recursive:true}));return path}
const send=(s,name,payload)=>app.apply(s,{id:randomUUID(),intent:{name,payload}})
const file=(text,file='source.txt')=>decode({file,bytes:Buffer.from(text).toString('base64')})
const first=send(init(),'importSource',file('First\nFact'))
const lib=send(first,'importSource',file('Second'))
const pins=[pin(lib,'S1')]
const draft=send(lib,'editDraft',{pins,body:'Fact [S1@1:L2]',base:'0'})
const approve=s=>send(s,'reviewDraft',{base:base(s),decision:'approved'})
const approved=approve(draft)
const deliver=s=>send(s,'requestExport',{base:base(s),file:'report.md'})
const pending=deliver(approved)
const start=s=>send(s,'startSummary',{pins,base:base(s),mode:'offline'})
const finish=s=>send(s,'finish',{work:s.work.id,body:'Late [S1@1:L1]'})
const refresh=(s,text)=>send(s,'refreshSource',{...file(text),...pins[0]})

test('RW01 same name, different sources, stable pins',()=>{
 assert.equal(lib.library[0].name,lib.library[1].name)
 assert.equal(passages(lib,pins,false)[0][0].text,'First')
 assert.equal(passages(lib,[pin(lib,'S2')],false)[0][0].text,'Second')
})
test('RW02 invalid bytes, empty and unsupported inputs',()=>{
 for(const data of [Buffer.from([255]),'','x\0y','x'.repeat(32769)])assert.throws(()=>file(data))
 assert.throws(()=>file('x','data.exe'))
})
test('RW02 failed saves leave the previous snapshot intact',t=>{
 const db=store(dir(t));db.save(lib)
 assert.throws(()=>db.save({junk:'a'.repeat(4194305)}),/WORKSPACE_LIMIT/)
 assert.deepEqual(db.load(),lib)
})
test('RW03 real disk snapshot retains all source revisions and citation locations',t=>{
 const s=refresh(approved,'Replacement')
 const db=store(dir(t));db.save(s)
 assert.equal(db.load().library[0].versions[0].text,'First\nFact')
 assert.equal(head(db.load()).refs[0].line,2)
})
test('RW04 refuse unselected, missing, invalid or unsupported anchors',()=>{
 for(const body of ['done','[S1@1:L4]','[S1@2:L1]','[S2@1:L1]','[S1@1:L1] [S3]','']){
   assert.throws(()=>send(lib,'editDraft',{body,base:'0',pins}))
 }
 const s=start(lib)
 assert.equal(send(s,'finish',{work:s.work.id,error:'NO_DRAFT'}).reports.length,0)
})
test('RW05 late generation cannot overwrite edits or approvals',()=>{
 const a=approve(start(draft))
 const b=send(start(draft),'editDraft',{body:'New [S1@1:L2]',pins,base:base(draft)})
 for(const s of [a,b]){
   assert.equal(finish(s).work.status,'stale')
   assert.deepEqual(head(finish(s)),head(s))
 }
 assert.throws(()=>start(start(draft)),/BUSY/)
 assert.throws(()=>send(b,'reviewDraft',{base:base(draft),decision:'approved'}),/CONFLICT/)
 const rejected=send(draft,'reviewDraft',{base:base(draft),decision:'rejected'})
 assert.throws(()=>deliver(rejected),/REVIEW_REQUIRED/)
})
test('RW06 changed bytes invalidate approval, unchanged bytes preserve it',()=>{
 assert.equal(base(refresh(approved,'First\nFact')),base(approved))
 assert.throws(()=>deliver(refresh(approved,'Change')),/REVIEW_REQUIRED/)
 assert.equal(finish(refresh(start(lib),'Change')).work.status,'stale')
})
test('RW07 no overwrite, traversal, or substituted download',t=>{
 const root=dir(t),db=store(root),d=pending.deliveries[0]
 for(const f of ['../r.md','a/b.md','/tmp/a.md','a.txt','..'])assert.throws(()=>filename(f))
 const path=join(root,'exports',d.file)
 writeFileSync(path,'existing')
 assert.throws(()=>db.write(d,head(pending).body),/EEXIST/)
 assert.equal(readFileSync(path,'utf8'),'existing')
 assert.throws(()=>db.verified(d),/MISMATCH/)
 symlinkSync(path,join(root,'exports','other.md'))
 assert.throws(()=>db.verified({...d,file:'other.md'}))
})
test('RW08 recover an unknown delivery after a lost acknowledgement without repeating the write',t=>{
 const root=dir(t),db=store(root),d=pending.deliveries[0]
 db.save(pending)
 assert.throws(()=>db.verified(d),/ENOENT/)
 db.write(d,head(pending).body)
 const recovered=restore(db.load())
 assert.equal(recovered.deliveries[0].status,'unknown')
 assert.throws(()=>deliver(recovered),/LOOKUP_FIRST/)
 assert.equal(hash(db.verified(d)),d.hash)
 const ready=send(recovered,'delivery',{id:d.id,status:'verified'})
 assert.equal(ready.deliveries[0].status,'verified')
 assert.deepEqual(readdirSync(join(root,'exports')),[d.file])
})
test('RW09 arbitrary content blocked even with an approved filename or substituted digest',()=>{
 const text=readFileSync(new URL('../apps/research/samples/brief-v1.txt',import.meta.url),'utf8')
 const s=send(init(),'importSource',file(text,'private-title.md'))
 const parts=passages(s,pins,true)
 assert.ok(!JSON.stringify(parts).includes('private-title'))
 assert.throws(()=>passages(lib,pins,true),/SYNTHETIC_ONLY/)
 s.library[0].versions[0].text='substituted'
 assert.throws(()=>passages(s,pins,true),/SYNTHETIC_ONLY/)
})
test('RW02 injected disk full preserves the old snapshot and removes staging bytes',async t=>{
 const {default:fs}=await import('node:fs')
 const {syncBuiltinESMExports}=await import('node:module')
 const root=dir(t),db=store(root)
 db.save(lib)
 const write=fs.writeFileSync
 try{
   fs.writeFileSync=(path,...args)=>{
     if(String(path).startsWith(root+'/')){
       write(path,'partial')
       throw Object.assign(Error('disk full'),{code:'ENOSPC'})
     }
     return write(path,...args)
   }
   syncBuiltinESMExports()
   assert.throws(()=>db.save(approved),{code:'ENOSPC'})
 }finally{fs.writeFileSync=write;syncBuiltinESMExports()}
 assert.deepEqual(db.load(),lib)
 assert.deepEqual(readdirSync(root).sort(),['exports','workspace.json'])
})
test('RW02 a cancelled selection with no bytes never imports a source',()=>{
 assert.throws(()=>decode({file:'empty.txt',bytes:''}),/INVALID_TEXT/)
 assert.deepEqual(init().library,[])
})
