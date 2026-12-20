import {readFileSync,readdirSync,lstatSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {parseEnv} from 'node:util'
import {createHash} from 'node:crypto'

// Only the OS owner can add custom endpoints. Never reuse the built-in key.
export function customProfiles(home){
 const root=join(home,'profiles')
 mkdirSync(root,{recursive:true,mode:0o700})
 const profiles=new Map()
 const dir=lstatSync(root)
 if(!dir.isDirectory()||(process.platform!=='win32'&&(dir.mode&0o022)))return profiles
 for(const file of readdirSync(root)){
  if(!/^[A-Za-z0-9_-]{1,40}\.env$/.test(file))continue
  try{
   const path=join(root,file),stat=lstatSync(path)
   if(!stat.isFile()||stat.size>16384||(process.platform!=='win32'&&(stat.mode&0o077)))throw Error()
   const e=parseEnv(readFileSync(path,'utf8'))
   const u=new URL(e.LLM_BASE_URL)
   if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!/^\/[A-Za-z0-9._/-]*$/.test(u.pathname)||
     !/^[A-Za-z0-9_.:/-]{1,140}$/.test(e.LLM_MODEL||'')||!/^[!-~]{8,512}$/.test(e.LLM_API_KEY||'')||
     e.LLM_API_PROTOCOL!=='openai-completions'||e.LLM_TOOL_CALLING!=='true'||e.LLM_STREAM!=='true')throw Error()
   const endpoint=u.href.replace(/\/$/,'')
   const id=createHash('sha256').update(JSON.stringify([file,endpoint,e.LLM_MODEL])).digest('hex')
   profiles.set(id,{name:file.slice(0,-4),LLM_MODEL:e.LLM_MODEL,LLM_API_KEY:e.LLM_API_KEY,
    LLM_BASE_URL:endpoint,LLM_API_PROTOCOL:e.LLM_API_PROTOCOL,LLM_STREAM:'true',LLM_TOOL_CALLING:'true'})
  }catch{console.warn('Skipped an invalid or non-private model profile')}
 }
 return profiles
}
