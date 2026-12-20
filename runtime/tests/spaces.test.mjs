import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {researchTarget} from '../spaces.mjs'

function fixture(t){
 const home=mkdtempSync(join(tmpdir(),'research-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const id=randomUUID()
 const spaces=[{id:'main',name:'Personal',archived:false},{id,name:'Lab',archived:false}]
 const apps={'research-workspace':{space:id}}
 const save=()=>writeFileSync(join(home,'host.json'),JSON.stringify({schema:1,rev:1,spaces,apps}))
 return {home,id,spaces,apps,save,target:x=>researchTarget(home,'independent',x)}
}
test('Research uses its own selection and stable IDs',t=>{
 const {target,home,id,spaces,save}=fixture(t)
 assert.equal(target().path,home)
 save()
 assert.equal(target().path,join(home,'spaces',id))
 assert.equal(target('main').path,home)
 assert.throws(()=>target('Lab'),/UNKNOWN/)
 spaces[1].name='New';save()
 assert.equal(target().target.id,id)
 assert.throws(()=>researchTarget(home,'dsh',id),/MAIN_ONLY/)
})
test('invalid assignments never redirect to main',t=>{
 const {target,spaces,save,apps}=fixture(t)
 delete apps['research-workspace'];save()
 assert.throws(()=>target(),/MISSING/)
 apps['research-workspace']={space:'main'}
 spaces[1].archived=true;save()
 assert.throws(()=>target(spaces[1].id),/ARCHIVED/)
 spaces[1].name='personal';save()
 assert.throws(()=>target(),/INVALID/)
 spaces[1].name='Lab';spaces[1].id='main';save()
 assert.throws(()=>target(),/INVALID/)
})
test('missing metadata and linked workspace roots fail closed',t=>{
 const {target,home,save}=fixture(t)
 symlinkSync(home,join(home,'spaces'),'dir')
 assert.throws(()=>target(),/MISSING/)
 save()
 assert.throws(()=>target(),/INVALID_WORKSPACE_PATH/)
})
