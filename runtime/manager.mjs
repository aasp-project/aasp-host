import {readHost,workspaceRoot} from './spaces.mjs'
import {customProfiles} from './profiles.mjs'
import fs from 'node:fs'
import {join} from 'node:path'
import {parseEnv} from 'node:util'
import {createHash,randomUUID} from 'node:crypto'
import {catalog,installer,known} from './bundles.mjs'
import {runtime} from './runtime.mjs'
const ids=Object.keys(catalog)
const requireThat=(ok,code='INVALID')=>{if(!ok)throw Error(code)}
function configured(e){
 const url=new URL(e.LLM_BASE_URL)
 requireThat(url.protocol==='https:'&&!url.username&&!url.password&&!/[?#]/.test(url.href)&&/^\/[A-Za-z0-9._/-]*$/.test(url.pathname)&&
   /^[A-Za-z0-9_.:/-]{1,140}$/.test(e.LLM_MODEL||'')&&/^[!-~]{8,512}$/.test(e.LLM_API_KEY||'')&&
   e.LLM_API_PROTOCOL==='openai-completions'&&e.LLM_STREAM==='true'&&e.LLM_TOOL_CALLING==='true','INVALID_PROFILE')
 return {...e,LLM_BASE_URL:url.href.replace(/\/$/,'')}
}
function atomic(file,value){
 const tmp=file+'.'+randomUUID()
 try{
  fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx',flush:true})
  fs.renameSync(tmp,file)
 }finally{fs.rmSync(tmp,{force:true})}
}
export async function manager(home,adapters,allowed){
 const bundles=installer(home),running=new Map(),errors=new Set()
 const file=join(home,'host.json'),vault=join(home,'.model-key.json')
 const env=process.env.AASP_MODEL_ENV
 const offline=process.env.AASP_DEMO_OFFLINE==='1'
 const custom=offline?new Map():customProfiles(home)
 function privateFile(path){
  const stat=fs.lstatSync(path)
  requireThat(stat.isFile()&&(process.platform==='win32'||!(stat.mode&0o077)),'PRIVATE_PROFILE_REQUIRED')
  return fs.readFileSync(path,'utf8')
 }
 // Files are inputs at startup, never a second source of truth during a grant.
 const session=randomUUID()
 const revision=()=>session+'/'+state.rev
 function load(read){
  try{return Object.freeze(configured(read()))}
  catch{return null}
 }
 const external=!offline&&env?load(()=>parseEnv(privateFile(env))):null
 // undefined means absent. A malformed vault must not fall through to --live.
 let local=!offline&&fs.lstatSync(vault,{throwIfNoEntry:false})
   ?load(()=>JSON.parse(privateFile(vault))):undefined
 const source=()=>offline?'none':state.selected?'named':local!==undefined?'local':env?'env':'none'
 const profile=()=>offline?null:state.selected?custom.get(state.selected)??null:local===undefined?external:local
 const binding=(v=profile())=>v?createHash('sha256').update(JSON.stringify(
   [source(),state.selected||'',v.LLM_BASE_URL,v.LLM_MODEL])).digest('hex'):null
 const ready=()=>!!profile()?.LLM_API_KEY
 const defaults={schema:1,rev:0,welcome:true,timeout:120,temperature:0,max:4096,idle:300,
  spaces:[{id:'main',name:'Personal',archived:false}],apps:Object.fromEntries(ids.map(id=>[id,{installed:true,enabled:true,build:'current',model:false,components:false,space:'main'}]))}
 let state=readHost(home,defaults),locked=false
 requireThat(state.schema===1&&Number.isSafeInteger(state.rev),'BAD_STATE')
 const savedApps=JSON.stringify(state.apps)
 for(const a of Object.values(state.apps)){
  if(!ready()||!a.model||a.binding!==binding()){
   if(a.model||a.binding){a.model=false;a.binding=null}
  }
 }
 const research='research-workspace'
 const available=Object.fromEntries(ids.map(id=>[id,state.apps[id]||defaults.apps[id]]))
 for(const [id,a] of Object.entries(state.apps)){
  requireThat(Object.hasOwn(known,id),'UNKNOWN_APP')
  if(!ids.includes(id)||!a.installed)
   available[id]={...a,installed:false,enabled:false,model:false,components:false,binding:null}
 }
 if(ids.includes(research)&&!state.apps[research]&&state.spaces.length>1)
  throw Error('MISSING_RESEARCH_ASSIGNMENT')
 if(JSON.stringify(available)!==savedApps){
  state={...state,apps:available,rev:state.rev+1}
  atomic(file,state)
 }
 const list=()=>[...running.values()].flatMap(x=>x.app.list())
 const busy=x=>x&&(x.active>0||x.guards.some(f=>f()))
 function view(){
  const chosen=ready()?profile():null
  return {...state,rev:revision(),offline,choices:[...custom].map(([id,v])=>({id,name:v.name,endpoint:v.LLM_BASE_URL,model:v.LLM_MODEL})),connected:ready(),source:source(),
   model:chosen?.LLM_MODEL||'—',endpoint:chosen?.LLM_BASE_URL||'—',kernel:process.env.AASP_EXECUTOR==='pi-agent-core'?'Pi':'Lightweight',
   reserved:Object.entries(state.apps).filter(([id])=>!ids.includes(id)).map(([id,a])=>({id,space:a.space,name:known[id].name})),
   apps:ids.map(id=>({...state.apps[id],id,name:catalog[id].name,builds:catalog[id].builds,
    running:running.has(id),failed:errors.has(id),busy:!!busy(running.get(id)),
    instances:list().find(x=>x.id===id)?.instances??0}))}
 }
 async function stop(id){
  const x=running.get(id)
  if(!x)return
  running.delete(id)
  x.life.abort()
  let failed=false
  for(const fn of x.releases.reverse())try{await fn?.()}catch{failed=true}
  x.app.close()
  if(failed)throw Error('STOP_FAILED')
 }
 async function start(id,s){
  const a=s.apps[id]
  if(!a.installed)return
  const entry=bundles.install(id,a.build)
  if(!a.enabled)return
  const userHome=workspaceRoot(home,s,a.space)
  fs.mkdirSync(userHome,{recursive:true,mode:0o700})
  const app=runtime({adapters}),life=new AbortController(),peer={principal:{kind:'owner'},signal:life.signal}
  const x={app,life,modelGate:new AbortController(),peer,guards:[],releases:[],routes:new Map(),active:0}
  const model=a.model?profile():null

  requireThat(!a.model||model&&a.binding===binding(model),'NO_PROFILE')
  const ctx={modelSignal:x.modelGate.signal,home:userHome,agentApp:app,managed:true,components:a.components,idleMs:s.idle*1000,
   profile:model?{...model,LLM_TIMEOUT_MS:s.timeout*1000,LLM_MAX_TOKENS:s.max,LLM_TEMPERATURE:s.temperature}:null,
   newAgent:adapters.newAgent,bindModel:adapters.bindModel,busy:f=>x.guards.push(f),
   effect(fn){x.releases.push(fn())},
   webServer:{protocol:'http:',register({path,handler}){
    requireThat(path==='/aasp/'+id&&!x.routes.has(path))
    x.routes.set(path,handler)
    return ()=>x.routes.delete(path)
   }},
   bail(_,name,request){
    if(name==='webserver/authorize'&&!life.signal.aborted&&allowed(request.headers)&&!request.signal?.aborted&&!request.socket?.destroyed)return {kind:'allow',peer}
   }}
  running.set(id,x)
  try{
   const plugin=await import(entry)
   await (plugin.applyManaged??plugin.apply)(ctx)
   requireThat(app.list().some(v=>v.id===id))
   errors.delete(id)
  }catch(e){await stop(id);throw e}
 }
 for(const id of ids)try{await start(id,state)}catch(e){errors.add(id);console.warn('Application unavailable',id,e.code||'START_FAILED')}
 if(state===defaults)atomic(file,state)
 async function change(p){
  requireThat(!locked,'BUSY')
  requireThat(p.rev===revision(),'STALE')
  locked=true
  const next=structuredClone(state),id=p.id,cmd=p.cmd
  const targets=[]
  let staged=local
  try{
   requireThat(!offline||!['profile','select','forget'].includes(cmd),'OFFLINE')
   if(cmd==='welcome')next.welcome=false
   else if(cmd==='select'){
    requireThat(!ids.some(k=>state.apps[k].model),'REVOKE_FIRST')
    requireThat(p.value===''||custom.has(p.value))
    next.selected=p.value
   }else if(cmd==='profile'||cmd==='forget'){
    requireThat(!state.selected||(!p.key&&cmd==='profile'))
    requireThat(!ids.some(k=>state.apps[k].model),'REVOKE_FIRST')
    if(cmd==='forget')staged=undefined
    else{
     requireThat(Number.isInteger(p.timeout)&&p.timeout>=5&&p.timeout<=300&&Number.isInteger(p.max)&&p.max>=128&&p.max<=32768&&Number.isFinite(p.temperature)&&p.temperature>=0&&p.temperature<=2)
     // A settings-only update must not silently ignore a different destination.
     if(!p.key&&(p.endpoint||p.model))throw Error('PROFILE_KEY_REQUIRED')
     if(p.key){
      requireThat(typeof p.key==='string'&&typeof p.endpoint==='string'&&typeof p.model==='string')
      const candidate=configured({LLM_BASE_URL:p.endpoint,LLM_MODEL:p.model,LLM_API_KEY:p.key,
       LLM_API_PROTOCOL:'openai-completions',LLM_TOOL_CALLING:'true',LLM_STREAM:'true'})
      const prior=ready()?profile():null
      requireThat(!prior||prior.LLM_BASE_URL===candidate.LLM_BASE_URL||
        prior.LLM_API_KEY!==candidate.LLM_API_KEY,'PROFILE_KEY_REQUIRED')
      staged=Object.freeze(candidate)
     }
     requireThat(p.key||ready(),'NO_PROFILE')
     Object.assign(next,{max:p.max,timeout:p.timeout,temperature:p.temperature})
    }
   }else if(cmd==='idle'){
    requireThat(Number.isInteger(p.seconds)&&p.seconds>=5&&p.seconds<=86400)
    next.idle=p.seconds;if(ids.includes('research-workspace'))targets.push('research-workspace')
   }else if(['create','archive','restore','rename'].includes(cmd)){
    let space=next.spaces.find(w=>w.id===id)
    if(cmd==='create'){
     requireThat(next.spaces.length<64)
     space={id:randomUUID(),archived:false};next.spaces.push(space)
    }
    requireThat(space)
    if(['create','rename'].includes(cmd)){
     requireThat(typeof p.name==='string'&&p.name.trim()&&p.name.length<=48&&!/[\x00-\x1f]/.test(p.name))
     space.name=p.name.trim()
     requireThat(!next.spaces.some(w=>w!==space&&w.name.toLowerCase()===space.name.toLowerCase()),'DUPLICATE')
    }else{
     requireThat(id!=='main'&&!Object.values(next.apps).some(a=>a.space===id),'IN_USE')
     space.archived=cmd==='archive'
    }
   }else{
    requireThat(ids.includes(id))
    const a=next.apps[id]
    requireThat(a.installed||cmd==='install')
    switch(cmd){
     case 'install':requireThat(!a.installed);a.installed=true;a.enabled=true;break
     case 'remove':a.installed=a.enabled=a.model=a.components=false;break
     case 'start':a.enabled=true;break
     case 'stop':a.enabled=false;break
     case 'build':requireThat(catalog[id].builds.includes(p.value));a.build=p.value;break
     case 'space':
      requireThat(next.spaces.some(w=>w.id===p.value&&!w.archived))
      a.space=p.value;a.model=false;a.components=false;break
     case 'model':case 'components':
      requireThat(typeof p.value==='boolean'&&(cmd==='model'||id==='frameink'))
      if(cmd==='model'&&p.value)requireThat(ready(),'NO_PROFILE')
      if(cmd==='model')a.binding=p.value?binding():null
      a[cmd]=p.value;break
     default:throw Error('INVALID')
    }
    targets.push(id)
   }
   // Commit revocation before draining. Never restore a grant on restart failure.
   if(cmd==='model'&&!p.value){
    next.rev++
    atomic(file,next)
    state=next
    const current=running.get(id)
    current?.modelGate.abort()
    for(let n=0;n<100&&busy(current);n++)await new Promise(resolve=>setTimeout(resolve,25))
    try{await stop(id);await start(id,next)}catch{errors.add(id)}
    return view()
   }
   for(const k of targets)requireThat(!busy(running.get(k)),'BUSY')
   for(const a of Object.values(next.apps))if(!a.model&&a.binding)a.binding=null
   next.rev++
   try{
    for(const k of targets){await stop(k);await start(k,next)}
    atomic(file,next)
    if(staged!==local){
     try{
      if(staged===undefined)fs.rmSync(vault,{force:true})
      else atomic(vault,staged)
     }catch(e){atomic(file,state);throw e}
     local=staged
    }
   }catch(e){
    for(const k of targets){
     try{await stop(k);await start(k,state)}catch{errors.add(k)}
    }
    throw Error('ROLLED_BACK')
   }
   const prior=state;state=next
   for(const k of targets){
    if(!next.apps[k].installed||prior.apps[k].build!==next.apps[k].build){
     errors.delete(k)
     bundles.remove(k,prior.apps[k].build)
    }
   }
   return view()
  }finally{locked=false}
 }
 async function route(req,res,url){
  if(locked){res.writeHead(503);return res.end()}
  for(const x of running.values())for(const [path,handler] of x.routes){
   if(url.pathname!==path&&!url.pathname.startsWith(path+'/'))continue
   const counted=req.method==='POST'&&!url.pathname.endsWith('/events')
   if(counted)x.active++
   try{return await handler(req,res,x.peer)}finally{if(counted)x.active--}
  }
  res.writeHead(404);res.end()
 }
 return {view,change,list,route,close:async()=>{for(const id of ids)await stop(id)}}
}
