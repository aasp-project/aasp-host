import {setImmediate as nextTurn} from 'node:timers/promises'
import {finishStream} from './finish.mjs'
import {guardIds} from './ids.mjs'
import {check} from '@aasp/core'
async function* frames(response){
  if(!response.ok)throw Error('HTTP '+response.status)
  let buf=''
  for await(const part of response.body.pipeThrough(new TextDecoderStream())){
    buf+=part
    while(buf.includes('\n')){
      const pos=buf.indexOf('\n'),line=buf.slice(0,pos).trim()
      buf=buf.slice(pos+1)
      if(!line.startsWith('data:'))continue
      const json=line.slice(5).trim()
      if(json==='[DONE]')return
      yield JSON.parse(json)
    }
  }
}
const textOf=m=>m.content.filter(c=>c.type==='text').map(c=>c.text).join('')
function message(m,reasonById){
  if(m.role==='tool')return {role:'tool',content:textOf(m),tool_call_id:m.toolCallId}
  const out={role:m.role,content:textOf(m)}
  const calls=m.content.filter(c=>c.type==='tool-call')
  if(calls.length){
    out.tool_calls=calls.map(c=>({type:'function',id:c.id,function:{name:c.name,arguments:c.arguments}}))
    const reason=reasonById.get(calls[0].id)
    if(reason)out.reasoning_content=reason
  }
  return out
}
// OpenAI-compatible wire format stays behind this transport.
export async function* chatCompletions(config,{prompt,exchanges,tools:catalog,signal,state}){
  const {model,temperature,max,request}=config
  const messages=[...prompt,...exchanges.map(m=>message(m,state))]
  const tools=catalog.map(({name,description,parameters})=>({type:'function',function:{name,description,parameters}}))
  // Give the HTTP client a chance to return the previous socket to its pool.
  signal?.throwIfAborted()
  await nextTurn()
  signal?.throwIfAborted()
  const response=await request({model,temperature,max_tokens:max,stream:true,messages,tools},signal)
  let text='',reason='',finish,usage
  const calls=new Map()
  for await(const frame of frames(guardIds(finishStream(response,signal)))){
    if(frame.usage)usage=frame.usage
    const choice=frame.choices?.[0]
    if(!choice)continue
    const delta=choice.delta||{}
    if(delta.content){
      if(!text)yield {type:'block-start',index:0,blockType:'text'}
      text+=delta.content
      yield {type:'text-delta',index:0,text:delta.content}
    }
    reason+=delta.reasoning_content||''
    for(const part of delta.tool_calls||[]){
      const i=part.index??0,c=calls.get(i)||{id:'',name:'',arguments:''}
      if(part.id)c.id=part.id
      c.name+=part.function?.name||''
      c.arguments+=part.function?.arguments||''
      calls.set(i,c)
    }
    if(choice.finish_reason)finish=choice.finish_reason
  }
  check(finish==='stop'||finish==='tool_calls','INCOMPLETE_STREAM')
  check(calls.size||text,'EMPTY_RESULT')
  if(text)yield {type:'block-end',index:0,block:{type:'text',text}}
  let index=text?1:0
  for(const c of calls.values()){
    check(c.id&&c.name&&c.arguments)
    if(reason)state.set(c.id,reason)
    yield {type:'block-start',index,blockType:'tool-call'}
    yield {type:'tool-call-delta',index,id:c.id,name:c.name,argumentsDelta:c.arguments}
    yield {type:'block-end',index,block:{type:'tool-call',...c}}
    index++
  }
  if(usage)yield {type:'usage',usage:{inputTokens:usage.prompt_tokens,outputTokens:usage.completion_tokens}}
  yield {type:'finish',reason:{kind:calls.size?'tool-calls':'stop'}}
}
