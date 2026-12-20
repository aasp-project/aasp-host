import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {accounts,administer,load,required} from '../apps/research/access.js'
import {store} from '../apps/research/store.js'
import {hash} from '../apps/research/state.js'

function setup(t){
 const root=mkdtempSync(join(tmpdir(),'research-access-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const admin=(op,rule)=>administer(root,'alice',op,rule)
 const code=admin('create')
 const peer=new AbortController()
 const dir=accounts(root)
 const login=()=>dir.login('alice',code,peer)
 const token=login()
 const access=(value=token)=>dir.access(value,peer)
 return {root,admin,code,dir,peer,token,login,access}
}
test('Codes are not saved as plaintext and credentials are bound to a peer',t=>{
 const {root,code,dir,token,peer,access}=setup(t)
 assert.ok(!readFileSync(join(root,'alice.json'),'utf8').includes(code))
 assert.throws(()=>dir.access(token,new AbortController()),/DENIED/)
 const lease=access()
 dir.logout(token,peer)
 assert.ok(!lease.allowed(['history']))
 assert.throws(()=>access(),/DENIED/)
})
for(const key of ['account','app','history'])test(key+' withdrawal invalidates all sessions and regrant requires fresh login',t=>{
 const {access,admin,login}=setup(t)
 const first=access(),two=login()
 admin('deny',key)
 assert.throws(()=>access(two),/DENIED/)
 assert.throws(login,/DENIED/)
 assert.ok(!first.allowed([]))
 admin('allow',key)
 assert.throws(()=>access(),/DENIED/)
 assert.ok(access(login()).allowed(['history']))
})
test('Refresh withdrawal fences only the specified original, even after regrant',t=>{
 const {admin,access}=setup(t)
 const current=access()
 const rules=id=>required({action:'refreshSource',id})
 admin('deny','refresh:S1')
 assert.ok(!current.allowed(rules('S1')))
 assert.ok(current.allowed(rules('S2')))
 assert.ok(current.allowed(['history']))
 admin('allow','refresh:S1')
 assert.ok(!current.allowed(rules('S1')))
 assert.ok(access().allowed(rules('S1')))
})
test('Stored thread mode controls external permission. Caller cannot downgrade it',t=>{
 const {admin,access}=setup(t)
 const id=crypto.randomUUID(),s={threads:[{id,mode:'live'}]}
 const needed=required({action:'startTurn',thread:id,mode:'offline',role:'writer'},s)
 assert.ok(!access().allowed(needed))
 admin('allow','provider')
 const queued=access()
 assert.ok(queued.allowed(needed))
 admin('deny','provider')
 admin('allow','provider')
 assert.ok(!queued.allowed(needed))
 assert.ok(access().allowed(needed))
 admin('deny','thread:'+id)
 assert.ok(!access().allowed(needed))
})
test('Staged file remains unpublished after destination withdrawal',t=>{
 const {admin,root,access}=setup(t)
 const db=store(join(root,'data'))
 admin('allow','destination')
 const queued=access()
 const d={file:'report.md',hash:hash('report')}
 assert.throws(()=>db.write(d,'report',()=>{
   admin('deny','destination')
   return queued.allowed(required({action:'requestExport'}))
 }),/DENIED/)
 assert.deepEqual(readdirSync(join(root,'data','exports')),[])
})
test('Malformed policy or different application identity fails closed',t=>{
 const {root,access}=setup(t)
 const prior=access(),policy=load(root,'alice')
 const path=join(root,'alice.json')
 writeFileSync(path,JSON.stringify({...policy,app:'another-app'}))
 assert.ok(!prior.allowed(['history']))
 writeFileSync(path,'{}')
 assert.throws(()=>access(),/DENIED/)
})
test('Review, new import and thread execution are distinct from reading retained history',t=>{
 const {admin,access}=setup(t)
 for(const rule of ['review','import','run'])admin('deny',rule)
 for(const action of ['reviewDraft','importSource','startSummary'])
   assert.ok(!access().allowed(required({action})))
 assert.ok(access().allowed(required({action:'locate'})))
})
