import {workspaces} from '../apps/todo/workspace.js'
import {workspaceStore} from '../apps/todo/storage.js'
import {reconcileTurn} from '../apps/todo/sdk/recovery.js'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

export function receipt(){
  const dir=mkdtempSync(join(tmpdir(),'aasp-check-'))
  const store=workspaceStore(dir),app={id:'todo',describe:()=>({})}
  const w=workspaces(store,new Map(),true,app),x={},key=crypto.randomUUID()
  w.bind(x,{items:[],history:[],messages:[]})
  w.begin(x,'op',key,'synthetic',null)
  return {
    submit(name,payload){
      const id='proposal-1'
      w.commit(x,[...x.record.items,{id,payload}],{id,intent:{name,payload}},'agent')
      return id
    },
    check(interrupted){
      if(!interrupted)w.complete(x,'op','synthetic','done',['todo_plan'])
      const reopened=workspaces(workspaceStore(dir),new Map(),true,app),y={}
      reopened.bind(y,store.load(x.key),x.key)
      const j=reopened.journal(y)
      const entry=interrupted?j.pending:j.messages[0]
      assert.equal(j.messages.length,interrupted?0:1)
      assert.equal(y.record.items.length,1)
      assert.deepEqual(entry.changes,[{name:'plan',id:y.record.items[0].id,target:'t1',version:1,due:'2030-02-03'}])
      const result=reconcileTurn([entry],{requestId:key})
      assert.equal(result.status,interrupted?'interrupted':'completed')
      assert.throws(()=>reopened.begin(y,'again',key,'synthetic',null),/DUPLICATE_REQUEST/)
      return result.status
    },
    close(){rmSync(dir,{recursive:true,force:true})}
  }
}
