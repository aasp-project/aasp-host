import {finishStream} from '../finish.mjs'
import {guardIds} from '../ids.mjs'
import {stream} from '@earendil-works/pi-ai/api/openai-completions'

// The only network capability is config.request. Pi never receives the host credential.
export async function* piAI(config,{prompt,exchanges,tools,state,signal}){
  signal.throwIfAborted()
  const model={id:config.model,name:config.model,api:'openai-completions',provider:'aasp',
    baseUrl:'https://aasp.invalid/v1',reasoning:true,input:['text'],maxTokens:config.max,
    cost:{input:0,output:0,cacheRead:0,cacheWrite:0},
    compat:{supportsDeveloperRole:false,supportsStore:false,supportsStrictMode:false,
      supportsReasoningEffort:false,maxTokensField:'max_tokens',supportsUsageInStreaming:false}}
  const assistant={api:model.api,provider:model.provider,model:model.id,role:'assistant',stopReason:'stop',timestamp:0}
  const messages=prompt.slice(1).map(m=>m.role==='user'?{...m,timestamp:0}:
    {...assistant,content:[{type:'text',text:m.content}]})
  if(prompt[0]?.role!=='system'||prompt.slice(1).some(m=>!['user','assistant'].includes(m.role)))throw Error('INVALID_PROMPT')
  for(const m of exchanges){
    if(m.role==='tool'){
      const call=state.get(m.toolCallId)
      messages.push({role:'toolResult',toolCallId:m.toolCallId,toolName:call.name,content:m.content,isError:false,timestamp:0})
    }else messages.push(state.get(m.content.find(c=>c.type==='tool-call').id).message)
  }
  let failure,sent=false,text='',done
  const raw=new Map()
  const events=stream(model,{messages:[{...prompt[0],toolsAdded:tools,timestamp:0},...messages]},{
    apiKey:'local-bridge',signal,maxRetries:0,temperature:config.temperature,maxTokens:config.max,
    async fetch(url,init){
      try{
        signal.throwIfAborted()
        if(sent||String(url)!==model.baseUrl+'/chat/completions'||init.method!=='POST')throw Error('INVALID_REQUEST')
        sent=true
        const body=JSON.parse(init.body)
        const response=await config.request(body,signal)
        if(!response.ok)failure=Error('HTTP '+response.status)
        return guardIds(finishStream(response,signal),e=>{failure=e})
      }catch(e){failure=e;throw e}
    }
  })
  for await(const e of events){
    signal.throwIfAborted()
    if(e.type==='error')throw failure??Error(e.error.errorMessage?.includes('without finish_reason')?'INCOMPLETE_STREAM':'MODEL_ERROR')
    if(e.type==='text_delta'&&e.delta){
      if(!text)yield {type:'block-start',index:0,blockType:'text'}
      text+=e.delta
      yield {type:'text-delta',index:0,text:e.delta}
    }
    if(e.type==='toolcall_delta')raw.set(e.contentIndex,(raw.get(e.contentIndex)||'')+e.delta)
    if(e.type==='done')done=e.message
  }
  if(failure)throw failure
  if(!['tool_calls','stop'].includes(done?.rawStopReason))throw Error('INCOMPLETE_STREAM')
  const calls=[]
  for(const [i,c] of done.content.entries()){
    if(c.type!=='toolCall')continue
    const args=raw.get(i)
    if(!c.id||!c.name||!args)throw Error('INVALID_TOOL_CALL')
    JSON.parse(args) // Reject incomplete JSON even if Pi can repair it.
    calls.push({type:'tool-call',id:c.id,name:c.name,arguments:args})
    state.set(c.id,{name:c.name,message:done})
  }
  if(!calls.length&&!text)throw Error('EMPTY_RESULT')
  if((done.rawStopReason==='tool_calls')!==Boolean(calls.length))throw Error('INCOMPLETE_STREAM')
  if(text)yield {type:'block-end',index:0,block:{type:'text',text}}
  let index=text?1:0
  for(const block of calls){
    yield {type:'block-start',index,blockType:'tool-call'}
    yield {type:'tool-call-delta',index,id:block.id,name:block.name,argumentsDelta:block.arguments}
    yield {type:'block-end',index,block}
    index++
  }
  const u=done.usage
  if(u?.totalTokens)yield {type:'usage',usage:{inputTokens:u.input+u.cacheRead+u.cacheWrite,outputTokens:u.output}}
  yield {type:'finish',reason:{kind:calls.length?'tool-calls':'stop'}}
}
