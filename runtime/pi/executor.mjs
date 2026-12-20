import {runAgentLoop} from '@earendil-works/pi-agent-core'
import {createAssistantMessageEventStream} from '@earendil-works/pi-ai'

// Pi schedules opaque tickets. Only the host broker can resolve a ticket,
// validate authoritative arguments and record the application's actual result.
const model={id:'broker',api:'openai-completions',provider:'aasp',name:'broker',
  baseUrl:'https://broker.invalid',input:['text'],reasoning:false,contextWindow:8192,
  maxTokens:2048,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}

export async function piTurn({requestStep,invokeNext,signal}){
  let failure,ended=false
  const active=()=>{
    if(failure)throw failure
    signal.throwIfAborted()
  }
  const dispatch={name:'dispatch',label:'Dispatch',description:'Execute the next authorized host ticket',
    parameters:{type:'object',properties:{},required:[],additionalProperties:false},
    async execute(id){
      active()
      try{
        await invokeNext(id)
        return {content:[{type:'text',text:'ack'}],details:{}}
      }catch(e){failure=e;throw e}
    }}
  async function next(){
    active()
    const {calls}=await requestStep()
    active()
    const message={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:model.cost},
      content:calls.length?calls.map(({id})=>({type:'toolCall',id,name:'dispatch',arguments:{}})):[{type:'text',text:'complete'}],
      stopReason:calls.length?'toolUse':'stop'}
    const stream=createAssistantMessageEventStream()
    stream.push({type:'done',reason:message.stopReason,message})
    return stream
  }
  await runAgentLoop([{role:'user',content:'run',timestamp:Date.now()}],{messages:[],tools:[dispatch]},
    {model,convertToLlm:x=>x,toolExecution:'sequential'},async event=>{
      active()
      if(event.type==='tool_execution_end'&&event.isError)throw Error('INVALID_TOOL_CALL')
      if(event.type==='agent_end')ended=true
    },signal,next)
  active()
  if(!ended)throw Error('INCOMPLETE_TURN')
}
