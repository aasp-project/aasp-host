import {randomUUID as uid} from 'node:crypto'
import {check,validateIntent} from '@aasp/core'
import {createAdapters} from './adapters.mjs'
export {makeAgent as newAgent} from './turn.mjs'

export function runtime({scheduler=globalThis,adapters=createAdapters()}={}){
  const apps=new Map(),instances=new Map()
  let closed=false
  function register(app){
    check(!closed&&app.id&&!apps.has(app.id),'INVALID_REGISTRATION')
    const entry={app}
    apps.set(app.id,entry)
    return ()=>{
      if(apps.get(app.id)!==entry)return
      apps.delete(app.id)
      for(const x of instances.values())if(x.entry===entry)remove(x)
    }
  }
  function remove(x){
    instances.delete(x.id)
    for(const timer of x.timers)scheduler.clearTimeout(timer)
    for(const worker of x.workers)worker.dispose()
    for(const obs of x.views)try{obs.end()}catch{}
    x.views.clear()
  }
  function forApp(appId){
    const entry=apps.get(appId)
    check(entry,'UNKNOWN_APP')
    const {app}=entry
    function get(id){
      const x=instances.get(id)
      check(x&&x.entry===entry,'INSTANCE_UNAVAILABLE')
      return x
    }
    function owned(id,key){
      const x=get(id)
      check(x.owner===key,'INSTANCE_UNAVAILABLE')
      return x
    }
    function launch({snapshot,persist}={}){
      check(!closed&&apps.get(appId)===entry,'UNKNOWN_APP')
      const id=uid(),owner=uid()
      const state=snapshot===undefined?app.init():app.restore(structuredClone(snapshot))
      instances.set(id,{entry,id,owner,state,persist,views:new Set(),workers:new Set(),timers:new Set()})
      return {instance:{id},owner}
    }
    function apply(x,event,actor){
      const intent=actor!=='effect'
      const next=app.apply(x.state,event)
      const effect=intent?app.effect(event):null
      // Validate projections before publishing a durable commit.
      for(const key of Object.keys(app.projections))app.read(next,key)
      x.persist?.(app.snapshot(next),intent?event:null,actor)
      x.state=next
      if(effect!=null){
        const timer=scheduler.setTimeout(()=>{
          x.timers.delete(timer)
          if(instances.get(x.id)===x)try{apply(x,effect,'effect')}catch{console.warn('Effect was not committed')}
        },120)
        x.timers.add(timer)
      }
      for(const observer of [...x.views]){
        try{observer.send(app.read(next,observer.key))}
        catch{x.views.delete(observer);try{observer.end()}catch{}}
      }
      return event.id
    }
    function submit(id,intent,guard,actor='user'){
      const x=get(id)
      validateIntent(intent)
      const op={id:uid(),intent:structuredClone(intent)}
      guard?.(op.id)
      check(get(id)===x,'INSTANCE_UNAVAILABLE')
      return apply(x,op,actor)
    }
    function read(id,key){return app.read(get(id).state,key)}
    function observe(id,key,send,end=()=>send(null)){
      const x=get(id),obs={key,send,end}
      x.views.add(obs)
      try{send(read(id,key))}catch(e){x.views.delete(obs);throw e}
      return ()=>x.views.delete(obs)
    }
    async function withAgent(id,owner,run){
      const x=owned(id,owner),worker=adapters.newAgent()
      const active=()=>check(x.workers.has(worker)&&instances.get(id)===x,'INSTANCE_UNAVAILABLE')
      x.workers.add(worker)
      try{
        const value=await run(worker.agent,{read:key=>{active();return read(id,key)},
          submit:intent=>{active();return submit(id,intent,null,'agent')}})
        active()
        return value
      }finally{x.workers.delete(worker);worker.dispose()}
    }
    function dispose(id,owner){remove(owned(id,owner));return {instanceId:id,disposed:true}}
    function publish(title,href){
      check(href==='/aasp/'+appId&&/^[a-z0-9-]+$/.test(appId)&&/^[A-Za-z ]+$/.test(title),'INVALID_ROUTE')
      entry.listing={title,href,id:appId}
      return ()=>{delete entry.listing}
    }
    return {launch,submit:(id,intent,guard)=>submit(id,intent,guard),read,observe,withAgent,dispose,publish}
  }
  const core={
    launch(appId){const {instance,owner}=forApp(appId).launch();return {id:instance.id,owner,appId}}
  }
  for(const op of ['read','submit','observe','dispose'])core[op]=(id,...args)=>{
    const x=instances.get(id)
    check(x,'INSTANCE_UNAVAILABLE')
    return forApp(x.entry.app.id)[op](id,...args)
  }
  return {register,forApp,core,
    list:()=>[...apps.values()].filter(e=>e.listing).map(e=>({...e.listing,instances:[...instances.values()].filter(x=>x.entry===e).length})),
    close(){closed=true;apps.clear();for(const x of instances.values())remove(x)}}
}
