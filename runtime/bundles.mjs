import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const base=fileURLToPath(new URL('.',import.meta.url))
export const known={
 todo:{name:'Todo',folder:'todo',builds:['current']},
 'research-workspace':{name:'Research Workspace',folder:'research',builds:['current']},
 frameink:{name:'FrameInk',folder:'frameink',builds:['current']}
}
const enrolled=JSON.parse(fs.readFileSync(join(base,'enrolled.json'),'utf8'))
export const catalog=Object.fromEntries(Object.entries(known).filter(([id])=>enrolled.includes(id)))
export function digest(root){
 const h=createHash('sha256')
 function walk(dir){
  for(const d of fs.readdirSync(join(root,dir),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
   const name=join(dir,d.name)
   if(d.isDirectory())walk(name)
   else if(d.isFile()){
    const hash=createHash('sha256').update(fs.readFileSync(join(root,name))).digest('hex')
    h.update(JSON.stringify([name.replaceAll('\\','/'),hash]))
   }else throw Error('INVALID_PACKAGE')
  }
 }
 walk('')
 return h.digest('hex')
}
export function source(id,build){
 if(!Object.hasOwn(catalog,id)||!catalog[id].builds.includes(build))throw Error('BAD_BUILD')
 return join(base,'apps',catalog[id].folder)
}
export function installer(home){
 const expected=JSON.parse(fs.readFileSync(join(base,'bundles.json'),'utf8'))
 const dir=join(home,'.installed')
 fs.mkdirSync(join(dir,'node_modules'),{recursive:true,mode:0o700})
 function ensure(src,dest,sum){
  if(!fs.existsSync(dest)){
   const stage=join(dir,'.stage-'+randomUUID())
   try{
    fs.cpSync(src,stage,{recursive:true})
    if(digest(stage)!==sum)throw Error('BAD_DIGEST')
    fs.renameSync(stage,dest)
   }finally{fs.rmSync(stage,{recursive:true,force:true})}
  }
  if(digest(dest)!==sum)throw Error('BAD_DIGEST')
 }
 const dest=(id,b)=>join(dir,id+'-'+expected[id][b])
 return {
  install(id,b){
   const src=source(id,b)
   ensure(join(base,'node_modules/zod'),join(dir,'node_modules/zod'),expected.zod)
   ensure(src,dest(id,b),expected[id][b])
   return pathToFileURL(join(dest(id,b),'index.js')).href
  },
  remove(id,b){source(id,b);fs.rmSync(dest(id,b),{recursive:true,force:true})}
 }
}
