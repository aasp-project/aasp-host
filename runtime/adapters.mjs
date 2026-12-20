import {check} from '@aasp/core'
import {chatCompletions} from './chat.mjs'
import {makeAgent,lightweight} from './turn.mjs'

/**
 * Internal host contract. The transport emits normalized response frames.
 * The scheduler has no credential-bearing config or raw tool callbacks.
 * @typedef {{name:string,description:string,parameters:object}} ToolSpec
 * @typedef {{type:'tool-call',id:string,name:string,arguments:string}} Call
 * @typedef {{type:'text',text:string}|Call} Block
 * @typedef {{content:Block[],calls:Call[],finish:'stop'|'tool-calls'}} Step
 * @typedef {{prompt:object[],exchanges:object[],tools:ToolSpec[],signal:AbortSignal,state:Map}} Input
 * @typedef {{requestStep:()=>Promise<Step>,invokeNext:(id:string)=>Promise<string>,signal:AbortSignal,tools:ToolSpec[]}} Turn
 * @typedef {(config:object,input:Input)=>AsyncIterable<object>} Transport
 * @typedef {(turn:Turn)=>Promise<void>} Executor
 */
/** @param {{transport?:Transport,executeTurn?:Executor}} options */
export function createAdapters({transport=chatCompletions,executeTurn=lightweight}={}){
  check(typeof transport==='function'&&typeof executeTurn==='function','INVALID_ADAPTER')
  return Object.freeze({
    newAgent:()=>makeAgent(executeTurn),
    bindModel(config,turns,policy){
      const current=id=>{
        const turn=turns.get(id)
        check(turn?.active(),'NO_ACTIVE_TURN')
        return turn
      }
      async function* stream({state,sessionId,messages,tools,signal}){
        const turn=current(sessionId)
        try{
          const combined=AbortSignal.any([AbortSignal.timeout(config.timeout),signal])
          combined.throwIfAborted()
          const prompt=policy(turn,tools)
          // Only the broker can append to messages. No ambient Web history.
          const input={prompt,exchanges:messages,tools,signal:combined,state}
          const scoped=turn.beforeSend?{...config,request(...args){
            combined.throwIfAborted()
            check(current(sessionId)===turn,'NO_ACTIVE_TURN')
            turn.beforeSend()
            return config.request(...args)
          }}:config
          for await(const frame of transport(scoped,input)){
            combined.throwIfAborted()
            current(sessionId)
            if(frame.type==='text-delta')turn.emit({text:frame.text})
            yield frame
          }
          combined.throwIfAborted()
        }catch(e){
          turn.failure=/^(HTTP \d+|DUPLICATE_TOOL_ID|STEP_LIMIT|INCOMPLETE_STREAM|EMPTY_RESULT)$/.test(e.message)?e.message:
            e.name==='TimeoutError'?'TIMEOUT':e.cause?.code==='ENOTFOUND'?'DNS_ERROR':'MODEL_ERROR'
          throw Error(turn.failure)
        }
      }
      return {stream,assertActive:current,signalFor:id=>current(id).signal}
    }
  })
}
