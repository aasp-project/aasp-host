import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {customProfiles} from '../profiles.mjs'

import {liveModel as research} from '../apps/research/managed-model.js'
import {liveModel as todo} from '../apps/todo/managed-model.js'
test('Endpoint identity, permission-safe profile loading and two adapter payloads',async()=>{
 const home=mkdtempSync(join(tmpdir(),'profile-check-')),dir=join(home,'profiles')
 mkdirSync(dir)
 const old=global.fetch
 try{
  function add(name,url,mode=0o600){
   writeFileSync(join(dir,name+'.env'),['LLM_BASE_URL='+url,'LLM_MODEL=fixture-a','LLM_API_KEY=synthetic-only','LLM_API_PROTOCOL=openai-completions','LLM_TOOL_CALLING=true','LLM_STREAM=true'].join('\n'),{mode})
  }
  add('team','https://provider.invalid/v1')
  add('bad','http://provider.invalid/v1')
  add('query','https://provider.invalid/?test=a')
  if(process.platform!=='win32'){
   add('public','https://provider.invalid',0o644)
   const {chmodSync}=await import('node:fs')
   chmodSync(join(dir,'public.env'),0o644)
  }
  const profiles=customProfiles(home)
  assert.equal(profiles.size,1)
  const [[id,p]]=profiles
  add('team','https://alternate.invalid/v1')
  assert(!customProfiles(home).has(id))
  let calls=0
  global.fetch=async(url,opt)=>{
   assert.equal(url,'https://provider.invalid/v1/chat/completions')
   assert.equal(opt.headers.Authorization,'Bearer synthetic-only')
   assert.equal(JSON.parse(opt.body).model,'fixture-a')
   assert.equal(opt.redirect,'error')
   calls++
   return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n')
  }
  for(const [adapter,names] of [[research,['collectEvidence']],[todo,['todo_add','todo_complete','todo_delete','todo_edit','todo_list','todo_plan','todo_reschedule']]]){
   const config=adapter(p)
   await config.request({stream:true,model:config.model,tools:names.map(name=>({function:{name}}))},new AbortController().signal)
  }
  assert.equal(calls,2)
 }finally{global.fetch=old;rmSync(home,{recursive:true,force:true})}
})
