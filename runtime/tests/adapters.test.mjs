import test from 'node:test'
import assert from 'node:assert/strict'
import {createAdapters} from '../adapters.mjs'
import {runtime} from '../runtime.mjs'
import {lightweight} from '../turn.mjs'
import {todo} from '../apps/todo/app.js'
import {install as todoLoop} from '../apps/todo/loop.js'
import {install as researchLoop} from '../apps/research/agent.js'

function call(id,value=id){
  return {type:'block-end',block:{type:'tool-call',name:'edit',id,arguments:JSON.stringify({value})}}
}
const finish=kind=>({type:'finish',reason:{kind}})
function sample(executeTurn,transport=async function*(_,input){
  if(input.exchanges.length){yield finish('stop');return}
  yield call('a');yield call('b');yield finish('tool-calls')
}){
  const adapters=createAdapters({executeTurn,transport})
  const writes=[],handle=adapters.newAgent(),cancel=new AbortController()
  const turn={active:()=>true,emit(){},signal:cancel.signal}
  const model=adapters.bindModel({timeout:1000},new Map([[handle.agent.id,turn]]),()=>[])
  const tool={name:'edit',parameters:{properties:{value:{type:'string'}},required:['value']},
    async execute({value}){writes.push(value);return 'ok'}}
  return {writes,handle,model,turn,cancel,tool,run:()=>handle.agent.generate(model,[tool])}
}

test('scheduler sees only detached declarations and cannot change arguments',async()=>{
  let retained
  const x=sample(async({requestStep,invokeNext,tools})=>{
    assert.equal(tools[0].execute,undefined)
    tools[0].name='other'
    const step=await requestStep()
    step.calls[0].arguments='{}'
    for(const c of step.calls)await invokeNext(c.id)
    await requestStep()
    retained=requestStep
  })
  await x.run()
  assert.deepEqual(x.writes,['a','b'])
  await assert.rejects(retained(),/abort/i)
})
for(const [name,action,code] of [
  ['reorder',p=>p.invokeNext('b'),/INVALID_TOOL_CALL/],
  ['skip',p=>p.requestStep(),/TOOLS_PENDING/],
  ['return early',async()=>{},/INCOMPLETE_TURN/],
  ['concurrent dispatch',p=>Promise.allSettled([p.invokeNext('a'),p.invokeNext('b')]),/TURN_BUSY/]
])test('guard rejects '+name,async()=>{
  const x=sample(async p=>{await p.requestStep();await action(p)})
  await assert.rejects(x.run(),code)
  assert.deepEqual(x.writes,name==='concurrent dispatch'?['a']:[])
})
test('a swallowed business error still ends the turn',async()=>{
  const x=sample(async p=>{
    await p.requestStep()
    for(const id of ['a','b'])await assert.rejects(p.invokeNext(id),/CONFLICT/)
  })
  x.tool.execute=async()=>{throw Error('CONFLICT')}
  await assert.rejects(x.run(),/CONFLICT/)
  assert.deepEqual(x.writes,[])
})
test('cancellation between response and dispatch blocks mutations',async()=>{
  const x=sample(async p=>{await p.requestStep();x.cancel.abort();await p.invokeNext('a')})
  await assert.rejects(x.run(),/abort/i)
  assert.deepEqual(x.writes,[])
})
test('activity check repeated at dispatch',async()=>{
  const x=sample(async p=>{await p.requestStep();x.turn.active=()=>false;await p.invokeNext('a')})
  await assert.rejects(x.run(),/NO_ACTIVE_TURN/)
  assert.deepEqual(x.writes,[])
})
test('host enforces its own six-request limit',async()=>{
  let requests=0
  const x=sample(undefined,async function*(){yield call(String(++requests));yield finish('tool-calls')})
  await assert.rejects(x.run(),/STEP_LIMIT/)
  assert.equal(requests,6)
  assert.equal(x.writes.length,6)
})
test('same worker rejects concurrent generation and discards state between runs',async()=>{
  const states=new Set()
  const x=sample(undefined,async function*(_,input){
    states.add(input.state)
    assert.deepEqual(input.exchanges,[])
    yield finish('stop')
  })
  const first=x.run()
  await assert.rejects(x.run(),/TURN_BUSY/)
  await first;await x.run()
  assert.equal(states.size,2)
})
test('disposing an instance cancels the injected worker before a late write',async()=>{
  const entered=Promise.withResolvers(),resume=Promise.withResolvers()
  const adapters=createAdapters({executeTurn:async p=>{entered.resolve();await resume.promise;await lightweight(p)}})
  const host=runtime({adapters});host.register(todo)
  const api=host.forApp('todo'),{instance,owner}=api.launch()
  let requests=0
  const running=api.withAgent(instance.id,owner,a=>a.generate({async *stream(){requests++;yield finish('stop')}},[]))
  await entered.promise
  api.dispose(instance.id,owner);resume.resolve()
  await assert.rejects(running,/abort/i)
  assert.equal(requests,0);host.close()
})

const wire=(delta,finish_reason)=>'data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n'
const done=()=>new Response(wire({content:'完成'},'stop')+'data: [DONE]\n\n')
function fragmented(name,args){
  const tool={index:0,id:'one',function:{name,arguments:args.slice(0,3)}}
  const bytes=new TextEncoder().encode(wire({reasoning_content:'trace',tool_calls:[tool]})+
    wire({tool_calls:[{index:0,function:{arguments:args.slice(3)}}]},'tool_calls')+'data: [DONE]\n\n')
  return new Response(new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close()}}))
}
test('Todo reassembles byte splits and only proposes a date change',async()=>{
  const ctx=createAdapters(),requests=[],events=[],actions=[]
  const run=await todoLoop(ctx,{model:'fixture',timeout:2000,async request(body){
    requests.push(body)
    return requests.length===1?fragmented('todo_plan','{"due":"2030-01-03"}'):done()
  }})
  const selected={id:'t1',version:2}
  await run(ctx.newAgent().agent,{active:()=>true,emit:e=>events.push(e),history:[],recent:[],context:'{}',
    read:()=>({tasks:[]}),selected,submit:(op,args)=>{actions.push([op,args]);return 'pending'}},'改期')
  assert.deepEqual(actions,[['plan',{...selected,due:'2030-01-03'}]])
  assert.equal(requests[0].tools.length,7)
  assert.equal(requests[1].messages.at(-2).reasoning_content,'trace')
  assert.equal(requests[1].messages.at(-1).tool_call_id,'one')
  assert.deepEqual(events,[{tool:'todo_plan'},{text:'完成'}])
})
test('Research keeps role scope and validates citations through both injected layers',async()=>{
  let runs=0
  const ctx=createAdapters({executeTurn:async p=>{runs++;await lightweight(p)},
    async *transport(_,input){
      assert.deepEqual(input.tools.map(t=>t.name),['proposeDraft'])
      if(input.exchanges.length){yield finish('stop');return}
      yield {type:'block-end',block:{type:'tool-call',name:'proposeDraft',arguments:JSON.stringify({body:'Four teams [S1@1:L2]'}),id:'r'}}
      yield finish('tool-calls')
    }})
  const r=researchLoop(ctx,{timeout:1000})
  const generate=label=>r.generate(ctx.newAgent().agent,'id',[[{label,text:'Four teams'}]],[{id:'S7',revision:4}],()=>true)
  assert.equal(await generate('[S1@1:L2]'),'Four teams [S7@4:L2]')
  await assert.rejects(generate('[S1@1:L1]'),/INVALID_CITATION/)
  assert.equal(runs,2)
})
for(const [code,response] of [
  ['HTTP 429',()=>new Response('private',{status:429})],
  ['INCOMPLETE_STREAM',()=>new Response(wire({content:'partial'},null))],
  ['EMPTY_RESULT',()=>new Response(wire({},'stop'))],
  ['MODEL_ERROR',()=>new Response('data: broken\n\n')],
  ['TIMEOUT',()=>{throw new DOMException('private','TimeoutError')}],
  ['DNS_ERROR',()=>{throw Error('private',{cause:{code:'ENOTFOUND'}})}]
])test('transport maps '+code+' without retry',async()=>{
  const ctx=createAdapters(),{agent}=ctx.newAgent()
  let attempts=0
  const turn={active:()=>true,emit(){}}
  const adapter=ctx.bindModel({timeout:1000,request(){attempts++;return response()}},new Map([[agent.id,turn]]),()=>[])
  await assert.rejects(agent.generate(adapter,[]),{message:code})
  assert.equal(turn.failure,code);assert.equal(attempts,1)
})

test('no tool runs on a malformed response after the finish frame',async()=>{
  const x=sample(undefined,async function*(){
    yield finish('tool-calls');yield call('late')
  })
  await assert.rejects(x.run(),/INCOMPLETE_STREAM/)
  assert.deepEqual(x.writes,[])
})
test('two host sessions share a transport but never a prompt, exchange or provider state',async()=>{
  const barrier=Promise.withResolvers()
  const states=new Set()
  const ctx=createAdapters({async *transport(_,input){
    const name=input.prompt[0].content
    if(!input.exchanges.length){
      states.add(input.state)
      input.state.set('name',name)
      if(states.size===2)barrier.resolve()
      await barrier.promise
      yield call('same',name);yield finish('tool-calls')
    }else{
      assert.equal(input.state.get('name'),name)
      assert.equal(input.exchanges.at(-1).content[0].text,name)
      yield finish('stop')
    }
  }})
  const turns=new Map()
  const adapter=ctx.bindModel({timeout:2000},turns,t=>[{role:'user',content:t.name}])
  await Promise.all(['x','y'].map(async name=>{
    const handle=ctx.newAgent()
    turns.set(handle.agent.id,{name,active:()=>true})
    const writes=[]
    try{
      await handle.agent.generate(adapter,[{name:'edit',parameters:{properties:{value:{}},required:['value']},
        async execute({value}){writes.push(value);return value}}])
      assert.deepEqual(writes,[name])
    }finally{handle.dispose()}
  }))
  assert.equal(states.size,2)
})
test('Research rejects a different role tool before contacting the transport',async()=>{
  const {prompt}=await import('../apps/research/model.js')
  const ctx=createAdapters(),{agent}=ctx.newAgent()
  const turn={active:()=>true,tool:'reviewEvidence'}
  let requests=0
  const adapter=ctx.bindModel({timeout:1000,request(){requests++}},new Map([[agent.id,turn]]),prompt)
  await assert.rejects(agent.generate(adapter,[{name:'proposeDraft'}]),/MODEL_ERROR/)
  assert.equal(requests,0)
})
