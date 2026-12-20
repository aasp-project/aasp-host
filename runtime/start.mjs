import {DatabaseSync} from 'node:sqlite'
import {execFile} from 'node:child_process'
import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {once} from 'node:events'
import {createAdapters} from './adapters.mjs'
import {manager} from './manager.mjs'
import {select} from './select.mjs'
process.umask(0o077)
const home=resolve(process.env.AASP_HOME||'./local-data')
mkdirSync(home,{recursive:true,mode:0o700})
const owner=new DatabaseSync(resolve(home,'.host-lease.sqlite'))
try{owner.exec('BEGIN EXCLUSIVE')}catch{
 owner.close()
 throw Error('This workspace is already open or cannot be locked. Close the other AASP host before restarting.')
}
const port=Number(process.env.PORT||34930)
const token=()=>randomBytes(32).toString('hex')
let login=token()
const cookie='aasp_'+port+'='+token()
const allowed=h=>h.cookie?.split(/; */).includes(cookie)
const host=await manager(home,createAdapters(await select(process.env)),allowed)
const assets={'/aasp':['index.html','text/html'],'/aasp/control.js':['control.js','text/javascript'],'/aasp/control.css':['control.css','text/css'],'/aasp/node.svg':['node.svg','image/svg+xml']}
const server=createServer(async(req,res)=>{
 try{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  if(req.headers.host!=='127.0.0.1:'+port){res.writeHead(403);return res.end()}
  const url=new URL(req.url,'http://'+req.headers.host)
  if(req.method==='GET'&&login&&url.pathname==='/login'&&url.searchParams.get('key')===login){
   login=null
   res.writeHead(303,{'Set-Cookie':cookie+'; HttpOnly; Path=/aasp; SameSite=Strict',Location:'/aasp'})
   return res.end()
  }
  if(!allowed(req.headers)){res.writeHead(401);return res.end()}
  if(req.method==='GET'&&Object.hasOwn(assets,url.pathname)){
   const [file,type]=assets[url.pathname]
   res.setHeader('Content-Type',type+'; charset=utf-8')
   return res.end(readFileSync(new URL('./ui/'+file,import.meta.url)))
  }
  const json=(obj,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
  if(req.method==='GET'&&url.pathname==='/aasp/apps.json')return json(host.list())
  if(url.pathname==='/aasp/manage'){
   if(req.method==='GET')return json(host.view())
   if(req.method!=='POST'||req.headers.origin!==url.origin||req.headers['content-type']!=='application/json'||req.headers['x-aasp-control']!=='1')return json({error:'DENIED'},403)
   let raw='';req.setEncoding('utf8')
   for await(const chunk of req){raw+=chunk;if(raw.length>4096)return json({error:'INVALID'},413)}
   try{return json(await host.change(JSON.parse(raw)))}catch(e){
    return json({error:['BUSY','STALE','DUPLICATE','IN_USE','REVOKE_FIRST','NO_PROFILE','PROFILE_KEY_REQUIRED','ROLLED_BACK'].includes(e.message)?e.message:'INVALID'},409)
   }
  }
  await host.route(req,res,url)
 }catch{if(!res.headersSent)res.writeHead(500);res.end()}
})
let closing=false
async function close(){
 if(closing)return
 closing=true;server.close();server.closeAllConnections();try{await host.close()}finally{owner.close()}
}
try{
 server.listen(port,'127.0.0.1');await once(server,'listening')
 const link='http://127.0.0.1:'+port+'/login?key='+login
 console.log('Private launch: '+link)
 if(process.env.AASP_OPEN_BROWSER==='1'&&process.platform==='darwin'){
  execFile('/usr/bin/open',[link],err=>{if(err)console.error('Open the private launch link in your browser.')})
 }
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>close().catch(()=>{process.exitCode=1}))
}catch(e){await close();throw e}
