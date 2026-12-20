import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
const {APP,STEP,BOOT,AASP_HOME:dir,LIVE}=process.env
const live=LIVE==='1',initial=STEP==='initial',upgrade=STEP==='upgrade'
const newer=upgrade||process.env.LATEST==='1'
const {administer,load}=await import(pathToFileURL(APP+'/access.js'))
const root=dir+'/research-accounts',privateFile=dir+'/../fixture'
const source=process.env.SYNTHETIC_FROM
const prior=initial?{}:JSON.parse(readFileSync(source?source+'/fixture':privateFile))
if(source){
  assert.equal(live,false)
  const {mkdirSync,copyFileSync,constants,readdirSync}=await import('node:fs')
  function copy(a,b){
    copyFileSync(a,b,constants.COPYFILE_EXCL)
    assert.ok(readFileSync(a).equals(readFileSync(b)))
  }
  const old=source+'/data/research-accounts'
  prior.code=administer(root,'alice','create')
  administer(root,'alice','allow','destination')
  administer(root,'alice','deny','refresh')
  const a=load(old,'alice').id,b=load(root,'alice').id
  assert.notEqual(a,b)
  mkdirSync(root+'/'+b+'/exports',{recursive:true})
  for(const f of ['workspace.json','exports/verified.md'])copy(old+'/'+a+'/'+f,root+'/'+b+'/'+f)
  const path='/aasp-todo/offline/'
  const files=readdirSync(source+'/data'+path).filter(f=>/^[0-9a-f]{64}[.]json$/.test(f))
  assert.equal(files.length,1)
  mkdirSync(dir+path,{recursive:true})
  copy(source+'/data'+path+files[0],dir+path+files[0])
}
const link=readFileSync(BOOT,'utf8').match(/(?:Private launch|dsh web): (http:\/\/127\.0\.0\.1:\d+\/\S+)/)[1]
const origin=new URL(link).origin
const browser=await createRequire(import.meta.url)('playwright').chromium.launch({channel:'msedge',headless:true,args:['--use-mock-keychain','--disable-background-networking']})
try{
 const ctx=await browser.newContext(),page=await ctx.newPage(),errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 await page.goto(link,{waitUntil:'domcontentloaded'})
 if(live&&initial&&new URL(link).pathname==='/login'){
   // Only this explicit live acceptance run grants access in its disposable profile.
   const url=origin+'/aasp/manage'
   let state=await (await ctx.request.get(url)).json()
   assert(state.connected)
   for(const {id,model} of state.apps){
     if(model)continue
     const res=await ctx.request.post(url,{headers:{origin,'x-aasp-control':'1'},data:{rev:state.rev,cmd:'model',id,value:true}})
     assert.equal(res.status(),200)
     state=await res.json()
   }
 }
 const post=async(app,route,data={},token,status=200)=>{
   const r=await ctx.request.post(origin+'/aasp/'+app+'/'+route,{data,headers:{origin,...(token?{'x-research-session':token}:{})}})
   assert.equal(r.status(),status,route+' '+(data.action||''))
   return route==='download'?r.text():r.json()
 }
 const todo=(route,data,status)=>post('todo',route,data,null,status)
 await page.goto(origin+'/aasp/todo?lang=zh')
 await page.locator('.pick').nth(1).waitFor()
 assert.equal((await page.textContent('#count')).includes('逾期'),newer)
 if(initial){
   if(await page.locator('#sample').isVisible())await page.click('#sample summary')
   else await page.fill('#prompt','Call todo_add once to add Schedule Atlas follow-ups due 2030-01-02. Reply Added.')
   await page.click('#ask')
   if(live&&newer){await page.check('#allowWrite');await page.click('#sendReview button[value=send]')}
   await page.locator('.pick',{hasText:'Schedule Atlas follow-ups'}).waitFor({timeout:160000})
   await page.waitForFunction(()=>!document.querySelector('#ask').disabled,null,{timeout:160000})
 }
 const [{key:workspace}]=await todo('workspaces')
 const {id,owner}=await todo('reopen',{workspace})
 const read=()=>todo('read',{id,key:'items'})
 const journal=await todo('journal',{id,owner})
 if(!initial){
   await todo('journal',{id,owner:prior.owner},400)
   assert.deepEqual(await read(),prior.items)
   assert.deepEqual(journal,prior.journal)
 }
 if(upgrade)await todo('submit',{id,intent:{name:'add',payload:{title:'Upgrade record',due:'2020-01-01'}}})
 const items=await read()
 assert.equal(items.tasks.length,initial||STEP==='failed'?3:4)
 assert.equal(journal.messages.at(-1).changes[0].id,items.tasks.find(t=>t.title==='Schedule Atlas follow-ups').id)
 if(upgrade)await page.locator('#count',{hasText:'逾期 1'}).waitFor()
 console.log('PASS Todo',STEP,items.tasks.length)
 const app='research-workspace'
 let code=prior.code
 if(initial){
   code=administer(root,'alice','create')
   administer(root,'alice','allow','destination')
   if(live)administer(root,'alice','allow','provider')
 }else await post(app,'read',{},prior.token,400)
 await page.goto(origin+'/aasp/'+app+'?lang=zh')
 await page.fill('#user','alice')
 await page.fill('#code',code)
 const logged=page.waitForResponse(origin+'/aasp/'+app+'/login')
 await page.click('#login button')
 const {token}=await (await logged).json()
 await page.locator('#grants',{hasText:'alice'}).waitFor()
 assert.equal((await page.textContent('#taskCount')).includes('已中断'),newer)
 const call=(route,data)=>post(app,route,data,token)
 let s=await call('read')
 const act=async(action,p)=>{s=await call('action',{action,guard:s.access.revision,scope:s.scope,...p})}
 const pins=[{id:'S1',revision:1}]
 if(initial){
   const file='brief-v2.txt'
   await act('importSource',{file,bytes:readFileSync(APP+'/samples/'+file).toString('base64')})
   await act('createThread',{pins,title:'Shared test',mode:live?'live':'offline'})
   await act('startTurn',{thread:s.threads[0].id,role:'researcher',key:crypto.randomUUID(),base:'0',parent:null,consent:live,destination:s.destination?.revision})
   const deadline=Date.now()+160000
   while(s.tasks[0].status==='running'){assert.ok(Date.now()<deadline);await delay(150);s=await call('read')}
   assert.equal(s.tasks[0].status,'ready')
   const evidence=s.threads[0].turns[0]
   assert.ok(evidence.refs.length>0)
   await act('editDraft',{pins,body:evidence.body,base:s.base})
   await act('reviewDraft',{decision:'approved',base:s.base})
   await act('requestExport',{file:'verified.md',base:s.base})
   assert.equal(s.deliveries[0].status,'verified')
   administer(root,'alice','deny','refresh')
   s=await call('read')
 }else{
   for(const k of ['serial','threads','library','reports','deliveries',...(source?[]:['access'])])assert.deepEqual(s[k],prior.s[k],k)
 }
 assert.ok(s.access.denied.includes('refresh'))
 if(upgrade)await act('createThread',{pins,title:'Upgrade thread',mode:'offline'})
 assert.equal(s.threads.length,initial||STEP==='failed'?1:2)
 assert.equal(await call('download',{guard:s.access.revision,scope:s.scope,id:s.deliveries[0].id}),s.reports[0].body)
 assert.deepEqual(errors,[])
 writeFileSync(privateFile,JSON.stringify({code,token,owner,items,journal:await todo('journal',{id,owner}),s}),{mode:0o600})
 console.log('PASS Research',STEP,s.threads.length)
 await ctx.close()
}finally{await browser.close()}
