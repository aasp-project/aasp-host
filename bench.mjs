import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,renameSync,statSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
const sustained=process.env.SUSTAINED==='1'
const reopen=process.env.REOPEN==='1'
const dir=process.env.AASP_HOME,live=process.env.BENCH_LIVE==='1'
const origin='http://127.0.0.1:34941',path=origin+'/aasp',root=path+'/research-workspace'
const log=()=>readFileSync(process.env.BOOT,'utf8')
const link=log().match(/Private launch: (http:\/\/127[.]0[.]0[.]1:34941\/[^\s]*)/)[1]
const installed=process.env.GEN+'/apps/research/'
const {administer,load}=await import(installed+'access.js')
const accounts=dir+'/research-accounts'
const {chromium}=createRequire(import.meta.url)('playwright')
const server=await chromium.launchServer({channel:'msedge',headless:true})
const browser=await chromium.connect(server.wsEndpoint())
const marker=stage=>{
 writeFileSync(dir+'/next',JSON.stringify({stage,pid:server.process().pid}))
 renameSync(dir+'/next',dir+'/marker')
 console.log('STAGE',stage)
}
const result={live,node:process.version,edge:browser.version(),cycles:[],sizes:{},errors:[]}
const snapshot=user=>accounts+'/'+load(accounts,user).id+'/workspace.json'
const bytes=()=>statSync(snapshot('alice')).size
const disk=user=>JSON.parse(readFileSync(snapshot(user),'utf8'))
const running=s=>s.threads.filter(t=>t.turns.at(-1)?.status==='running').length
const wait=async fn=>{
 const end=performance.now()+125000
 while(!await fn()){assert.ok(performance.now()<end,'Deadline');await delay(35)}
}
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:940}})
 ctx.setDefaultTimeout(35000)
 const page=await ctx.newPage()
 page.on('pageerror',e=>result.errors.push(e.name))
 await page.goto(link,{waitUntil:'domcontentloaded'})

 await page.waitForURL(path)
 const research=(name,suffix)=>page.getByRole('link',{name,exact:true}).and(page.locator('a[href="/aasp/research-workspace'+suffix+'"]'))
 await research('Open','').click()
 await page.waitForURL(root)
 await page.locator('#login button').waitFor()
 await page.goto(path)
 await page.getByRole('button',{name:'中文',exact:true}).click()
 await research('打开','?lang=zh').click()
 await page.waitForURL(root+'?lang=zh')
 await page.locator('#login button').waitFor()
 console.log('PASS Research Open / 打开')
 const prepare=async user=>{
   const code=administer(accounts,user,'create')
   if(reopen){
     const {mkdirSync,copyFileSync}=await import('node:fs')
     const prior=process.env.PRIOR+'/research-accounts'
     const folder=load(prior,user).id
     mkdirSync(accounts+'/'+load(accounts,user).id,{mode:0o700})
     copyFileSync(prior+'/'+folder+'/workspace.json',snapshot(user))
   }
   if(live)administer(accounts,user,'allow','provider')
   let token
   if(user==='alice'){
     await page.fill('#user',user)
     await page.fill('#code',code)
     const ready=page.waitForResponse(r=>r.url()===root+'/login')
     await page.click('#login button')
     token=(await(await ready).json()).token
     await page.locator('#grants',{hasText:user}).waitFor()
   }else token=(await(await ctx.request.post(root+'/login',{data:{user,code},headers:{origin}})).json()).token
   const post=async(route,data={})=>{
     const r=await ctx.request.post(root+'/'+route,{data,headers:{origin,'x-research-session':token}})
     try{return await r.json()}finally{await r.dispose()}
   }
   let s=await post('read')
   const act=(action,p)=>post('action',{scope:s.scope,guard:s.access.revision,action,...p})
   if(reopen){
     assert.equal(s.tasks.length,user==='alice'?99:96)
     return {post}
   }
   for(const file of ['brief-v2.txt','notes.md'])s=await act('importSource',{file,bytes:readFileSync(installed+'samples/'+file).toString('base64')})
   for(let i=0;i<4;i++){
     s=await act('createThread',{pins:[{id:i%2?'S2':'S1',revision:1}],title:'Case '+i,mode:live&&i<2?'live':'offline'})
     assert.ok(s.threads)
   }
   const start=i=>act('startTurn',{key:crypto.randomUUID(),thread:s.threads[i].id,role:'researcher',parent:null,base:'0',consent:live})
   return {start,act,post}
 }
 const alice=await prepare('alice')
 const bob=live?null:await prepare('bob')
 await page.click('#sync')
 await page.waitForFunction(()=>document.querySelectorAll('#threadList button').length===4)
 result.sizes.before=bytes()
 marker('idle')
 await delay(reopen?18000:4400)
 const cycle=async(stage,count,excess=false,offset=0)=>{
   const startCycle=performance.now()
   const old=disk('alice').serial
   const metrics=await page.evaluate(async({count,excess,offset,live})=>{
     const $=id=>document.getElementById(id)
     const tab=i=>$('threadList').children[i]
     const now=()=>performance.now()
     const observe=fn=>new Promise((resolve,reject)=>{
       const watch=new MutationObserver(()=>{
         if(fn()){clearTimeout(limit);watch.disconnect();resolve(now())}
       })
       const limit=setTimeout(()=>{watch.disconnect();reject(Error('UI timeout '+$('status').textContent.slice(0,60)))},6000)
       watch.observe(document.body,{childList:true,subtree:true})
     })
     const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(now())))
     const ack=[],pending=[],feedback=[]
     const first=now()
     for(let j=0;j<count;j++){
       const i=offset+j
       tab(i).click()
       if(live&&i<2)$('roleConsent').checked=true
       if($('research').disabled)throw Error('unexpected disabled control')
       const running=observe(()=>tab(i).textContent.includes('进行中'))
       const t=now()
       $('research').click()
       if(!tab(i).textContent.includes('处理中'))throw Error('pending indicator absent')
       pending.push(now()-t)
       const painted=frame()
       ack.push((await running)-t)
       feedback.push((await painted)-t)
     }
     const parallel=Array.from($('threadList').children).filter(b=>b.textContent.includes('进行中')).length
     let rejected=null
     if(excess){
       tab(2).click()
       const refusal=observe(()=>$('status').textContent.startsWith('CAPACITY')&&!tab(2).textContent.includes('处理中'))
       const t=now()
       $('research').click()
       rejected=(await refusal)-t
     }
     const switches=[]
     for(let j=0;j<4;j++){
       const i=(j+1)%2
       const t=now()
       tab(i).click()
       if(!tab(i).matches('[aria-pressed=true]')||!$('context').textContent.includes(i?'S2':'S1'))throw Error('wrong selected context')
       switches.push((await frame())-t)
     }
     return {ack,pending,feedback,parallel,rejected,switches,elapsed:now()-first}
   },{count,excess,offset,live})
   assert.equal(metrics.parallel,count)
   if(excess)assert.ok(metrics.rejected!==null)
   await wait(()=>running(disk('alice'))===0)
   const s=disk('alice')
   assert.equal(s.serial,old+2*count)
   for(let j=0;j<count;j++){
     const v=s.threads[offset+j].turns.at(-1)
     assert.equal(v.status,'ready')
     assert.ok(v.refs.every(x=>x.id===((j+offset)%2?'S2':'S1')))
     assert.ok(v.body.includes((j+offset)%2?'2031':'14'))
   }
   assert.equal(s.threads[2].turns.length,0)
   await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#threadList button')).some(b=>b.textContent.includes('进行中')))
   metrics.visibleMs=performance.now()-startCycle
   result.cycles.push({stage,...metrics})
 }
 if(reopen){
   result.counts={}
   for(const user of ['alice','bob']){
     const prior=process.env.PRIOR+'/research-accounts'
     const file=prior+'/'+load(prior,user).id+'/workspace.json'
     assert.ok(readFileSync(file).equals(readFileSync(snapshot(user))))
     const turns=disk(user).threads.flatMap(t=>t.turns)
     result.counts[user]=turns.length
     assert.ok(turns.every(t=>['ready','cancelled'].includes(t.status)))
   }
   result.restored=true
   marker('restored')
   await delay(7000)
 }else if(sustained){
   assert.ok(!live)
   marker('cancelReplace')
   const first=await alice.start(0),second=await alice.start(1)
   assert.equal(running(second),2)
   const turn=first.threads[0].turns[0].id
   assert.equal((await alice.start(3)).error,'CAPACITY')
   const t=performance.now()
   const stop=await alice.act('cancelTurn',{thread:first.threads[0].id,turn})
   assert.equal(stop.threads[0].turns[0].status,'cancelled')
   const next=await alice.start(0)
   result.replacementMs=performance.now()-t
   assert.equal(running(next),2)
   await wait(()=>running(disk('alice'))===0)
   assert.deepEqual(disk('alice').threads[0].turns.map(x=>x.status),['cancelled','ready'])
   result.bursts=[]
   for(let block=1;block<=4;block++){
     marker('block'+block)
     for(let j=0;j<12;j++){
       const start=performance.now()
       const pending=[alice,bob].flatMap(client=>[0,1,2,3].map(i=>client.start(i)))
       const responses=await Promise.all(pending)
       const elapsedMs=performance.now()-start
       const occupied=['alice','bob'].map(u=>running(disk(u)))
       assert.deepEqual(occupied,[2,2])
       const errors=responses.filter(x=>x.error).map(x=>x.error)
       assert.deepEqual(errors,Array(4).fill('CAPACITY'))
       const accepted=responses.filter(x=>!x.error)
       assert.equal(accepted.length,4)
       result.bursts.push({block,elapsedMs,occupied,errors})
       await wait(()=>['alice','bob'].every(u=>running(disk(u))===0))
     }
     result.sizes['block'+block]=bytes()
   }
   await page.click('#sync')
   await page.waitForFunction(()=>document.querySelectorAll('#taskList article').length===99)
   result.sizes.final=bytes()
   result.counts={}
   for(const user of ['alice','bob']){
     const s=disk(user),all=s.threads.flatMap(t=>t.turns)
     assert.equal(all.length,user==='alice'?99:96)
     assert.equal(new Set(all.map(x=>x.receipt.key)).size,all.length)
     assert.ok(all.every(x=>x.id===turn?x.status==='cancelled'&&!x.body:x.status==='ready'&&x.refs.length))
     assert.equal(s.reports.length+s.deliveries.length,0)
     result.counts[user]=all.length
   }
   result.cancelled=1
 }else{
 if(!live){
   for(const [stage,n] of [['active',1],['saturated',2],['excess',2]]){
     marker(stage)
     for(let i=0;i<8;i++)await cycle(stage,n,stage==='excess')
     result.sizes[stage]=bytes()
   }
   marker('twoAccounts')
   result.bursts=[]
   for(let i=0;i<6;i++){
     const before=performance.now()
     const accepted=await Promise.all([alice.start(0),bob.start(0),alice.start(1),bob.start(1)])
     assert.ok(accepted.every(x=>x.serial&&!x.error))
     const occupied=['alice','bob'].map(u=>running(disk(u)))
     assert.deepEqual(occupied,[2,2])
     const denied=await Promise.all([alice.start(0),alice.start(2),bob.start(1),bob.start(2)])
     assert.deepEqual(denied.map(x=>x.error),['BUSY','CAPACITY','BUSY','CAPACITY'])
     result.bursts.push({occupied,errors:denied.map(x=>x.error),elapsedMs:performance.now()-before})
     await wait(()=>['alice','bob'].every(u=>running(disk(u))===0))
   }
   await page.click('#sync')
   await page.waitForFunction(()=>document.querySelectorAll('#taskList article').length===52)
 }else{
   marker('livePair')
   await cycle('livePair',2,true)
 }
 marker('readmit')
 await cycle('readmit',1,false,3)
 result.sizes.final=bytes()
 result.counts={}
 for(const u of live?['alice']:['alice','bob']){
   const s=disk(u),turns=s.threads.flatMap(t=>t.turns)
   assert.equal(turns.length,live?3:u==='alice'?53:12)
   assert.equal(new Set(turns.map(v=>v.receipt.key)).size,turns.length)
   assert.ok(turns.every(v=>v.status==='ready'&&v.refs.length))
   assert.equal(s.reports.length+s.deliveries.length,0)
   result.counts[u]=turns.length
 }
 }
 if(reopen||sustained){
   const fixed=['alice','bob'].map(u=>readFileSync(snapshot(u)))
   const blocks=Number(process.env.FIXED_BLOCKS||10)
   assert(Number.isSafeInteger(blocks)&&blocks>=1&&blocks<=1000)
   for(let k=0;k<=blocks;k++){
     if(k)for(let n=0;n<100;n++){
       const pair=await Promise.all([alice.post('read'),bob.post('read')])
       assert.deepEqual(pair.map(x=>x.tasks.length),[99,96])
       if(!reopen)await delay(30)
     }
     for(const [i,u] of ['alice','bob'].entries())assert.ok(fixed[i].equals(readFileSync(snapshot(u))))
     marker('fixed'+k)
     await delay(reopen?300:900)
   }
   result.fixedReads=200*blocks
 }
 marker('cooldown')
 await delay(sustained?25000:13000)
 marker('collect')
 await delay(4000)
 marker('settled')
 await delay(1000)
 const requests=[...log().matchAll(/^Research request (\S+) (\S+) (\d+)/gm)]
 const responses=[...log().matchAll(/^Research response (\S+) (\S+) (\d+)/gm)]
 const streams=log().split('\n').filter(l=>l.startsWith('AASP Research stream'))
 assert.equal(requests.length,streams.length)
 assert.equal(requests.length,responses.length)
 if(live){
   assert.ok(requests.length>=4&&requests.every(r=>r[2]==='collectEvidence'))
   assert.ok(streams.every(s=>/^AASP Research stream \S+ 200 tools 1$/.test(s.trim())))
   const start=+requests[0][3]
   result.provider=requests.map(r=>({startMs:+r[3]-start,headersMs:+responses.find(x=>x[1]===r[1])[3]-start}))
   const [x,y]=result.provider
   result.overlapMs=Math.min(x.headersMs,y.headersMs)-y.startMs
   assert.ok(result.overlapMs>0)
 }else assert.equal(requests.length,0)
 result.streams=streams.length
 assert.deepEqual(result.errors,[])
 result.pass=true
 console.log('PASS',JSON.stringify(result.counts))
}catch(e){
 console.log('FAIL',e.name,e.message.split('\n')[0].slice(0,110),e.stack.split('\n').filter(x=>x.includes('bench.mjs')).slice(-2))
 process.exitCode=1
}finally{
 marker('done')
 writeFileSync(dir+'/metrics.json',JSON.stringify(result,null,2))
 await browser.close()
 await server.close()
}
