import {randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const check=(ok,code='INVALID_WORKSPACE_STATE')=>{if(!ok)throw Error(code)}
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const stat=p=>lstatSync(p,{throwIfNoEntry:false})
export function readHost(home,fallback){
 const file=join(home,'host.json'),info=stat(file)
 if(!info){
  check(!stat(join(home,'spaces')),'MISSING_WORKSPACE_STATE')
  return fallback
 }
 check(info.isFile())
 const s=JSON.parse(readFileSync(file,'utf8'))
 check(s?.schema===1&&Number.isSafeInteger(s.rev)&&s.rev>=0&&Array.isArray(s.spaces)&&
       s.apps&&typeof s.apps==='object'&&!Array.isArray(s.apps))
 const ids=new Set(),names=new Set()
 for(const w of s.spaces){
  check(w&&(w.id==='main'||typeof w.id==='string'&&uuid.test(w.id))&&!ids.has(w.id)&&
   typeof w.archived==='boolean'&&typeof w.name==='string'&&w.name.trim()&&
   !/[\x00-\x1f]/.test(w.name)&&!names.has(w.name.trim().toLowerCase()))
  ids.add(w.id);names.add(w.name.trim().toLowerCase())
 }
 check(s.spaces.some(w=>w.id==='main'&&!w.archived))
 for(const a of Object.values(s.apps))check(s.spaces.some(w=>w.id===a?.space&&!w.archived))
 return s
}
export function workspaceRoot(home,state,id){
 const w=state.spaces.find(w=>w.id===id)
 check(w,'UNKNOWN_WORKSPACE')
 check(!w.archived,'ARCHIVED_WORKSPACE')
 let path=home
 for(const part of id==='main'?[]:['spaces',id]){
  path=join(path,part)
  const info=stat(path)
  check(!info||info.isDirectory(),'INVALID_WORKSPACE_PATH')
 }
 return path
}
export function researchTarget(home,host,requested,action){
 check(['independent','dsh'].includes(host),'UNSUPPORTED_HOST')
 const fresh={spaces:[{id:'main',name:'Personal',archived:false}],apps:{'research-workspace':{space:'main'}}}
 const state=host==='independent'?readHost(home,fresh):fresh
 const current=state.apps['research-workspace']?.space
 if(action==='spaces')return {current:current??null,spaces:state.spaces}
 if(action==='bind')check(host==='independent'&&!current&&requested,'INVALID_BIND')
 else check(current,'MISSING_RESEARCH_ASSIGNMENT')
 const id=requested??current
 check(host!=='dsh'||id==='main','DSH_MAIN_ONLY')
 const path=workspaceRoot(home,state,id)
 return {state,target:state.spaces.find(w=>w.id===id),path}
}

// Only for a newly enrolled app with no existing assignment. Caller holds the profile lock.
export function bindMissingResearch(home,state,id){
 check(!state.apps['research-workspace'],'INVALID_BIND')
 workspaceRoot(home,state,id)
 state.apps['research-workspace']={space:id,installed:true,enabled:true,build:'current',model:false,components:false}
 state.rev++
 const file=join(home,'host.json'),tmp=file+'.'+randomUUID()
 try{
  writeFileSync(tmp,JSON.stringify(state),{mode:0o600,flag:'wx',flush:true})
  renameSync(tmp,file)
 }finally{rmSync(tmp,{force:true})}
}
