import {randomUUID} from 'node:crypto'
import {check} from '@aasp/core'

// A scheduler controls sequencing only. The host owns the transcript, budget,
// side-effecting callbacks and the authoritative arguments for each call.
export async function lightweight({requestStep,invokeNext}){
  for(;;){
    const {calls}=await requestStep()
    if(!calls.length)return
    for(const call of calls)await invokeNext(call.id)
  }
}

async function run(agent,adapter,tools,signal,schedule){
  const state=new Map(),seen=new Set(),messages=[],pending=[]
  const declarations=tools.map(({name,description,parameters})=>({name,description,parameters}))
  const local=new AbortController()
  signal=AbortSignal.any([signal,local.signal,adapter.signalFor?.(agent.id)].filter(Boolean))
  let steps=0,finished=false,failed,busy=false
  function fail(error){
    failed??=error??Error('TURN_FAILED')
    local.abort()
    throw failed
  }
  async function exclusive(action){
    if(failed)throw failed
    if(busy)return fail(Error('TURN_BUSY'))
    busy=true
    try{
      signal.throwIfAborted()
      adapter.assertActive?.(agent.id)
      check(!finished,'TURN_FINISHED')
      const value=await action()
      signal.throwIfAborted()
      return value
    }catch(error){return fail(error)}
    finally{busy=false}
  }
  const requestStep=()=>exclusive(async()=>{
    check(!pending.length,'TOOLS_PENDING')
    check(++steps<=6,'STEP_LIMIT')
    const content=[]
    let finish
    const input={state,sessionId:agent.id,messages:structuredClone(messages),tools:structuredClone(declarations),signal}
    for await(const frame of adapter.stream(input)){
      signal.throwIfAborted()
      check(finish===undefined,'INCOMPLETE_STREAM')
      if(frame.type==='block-end')content.push(structuredClone(frame.block))
      if(frame.type==='finish')finish=frame.reason.kind
    }
    signal.throwIfAborted()
    const calls=content.filter(b=>b.type==='tool-call')
    check(finish===(calls.length?'tool-calls':'stop'),'INCOMPLETE_STREAM')
    if(calls.length){
      // Validate the entire batch before any tool is allowed to commit.
      const batch=new Set()
      const ready=calls.map(call=>{
        const {id,name}=call
        check(typeof id==='string'&&id.trim()&&!seen.has(id)&&!batch.has(id),'INVALID_TOOL_CALL')
        batch.add(id)
        const tool=tools.find(t=>t.name===name)
        check(tool,'INVALID_TOOL_CALL')
        let raw
        try{raw=JSON.parse(call.arguments)}catch{throw Error('INVALID_ARGUMENT')}
        const spec=tool.parameters
        check(raw&&typeof raw==='object'&&!Array.isArray(raw)&&spec.required.every(k=>Object.hasOwn(raw,k))&&
          Object.keys(raw).every(k=>Object.hasOwn(spec.properties,k)&&typeof raw[k]==='string'),'INVALID_ARGUMENT')
        return {id,tool,raw}
      })
      messages.push({role:'assistant',content})
      pending.push(...ready)
    }else finished=true
    return structuredClone({content,calls,finish})
  })
  const invokeNext=id=>exclusive(async()=>{
    const call=pending.shift()
    check(call&&call.id&&call.id===id&&!seen.has(id),'INVALID_TOOL_CALL')
    const {tool,raw}=call
    seen.add(id)
    const text=await tool.execute(raw,{agent,signal})
    messages.push({role:'tool',toolCallId:id,content:[{type:'text',text}]})
    return text
  })
  try{
    await schedule({requestStep,invokeNext,signal,tools:structuredClone(declarations)})
    if(failed)throw failed
    signal.throwIfAborted()
    check(finished&&!busy,'INCOMPLETE_TURN')
  }catch(error){throw failed??error}
  finally{local.abort()}
}

export function makeAgent(schedule=lightweight){
  const ctl=new AbortController()
  let running=false
  const agent={id:randomUUID(),async generate(adapter,tools){
    check(!running,'TURN_BUSY')
    running=true
    try{return await run(agent,adapter,tools,ctl.signal,schedule)}
    finally{running=false}
  }}
  return {agent,dispose:()=>ctl.abort()}
}
