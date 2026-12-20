const fs=require('node:fs'), v8=require('node:v8')
const dir=process.env.AASP_HOME
let last=''
function record(stage){
 const m=process.memoryUsage()
 const spaces=Object.fromEntries(v8.getHeapSpaceStatistics().map(x=>[x.space_name,x.space_used_size]))
 fs.appendFileSync(dir+'/memory.ndjson',JSON.stringify({stage,t:Date.now(),...m,spaces})+'\n',{mode:0o600})
}
setInterval(()=>{
 if(!fs.existsSync(dir+'/marker'))return
 const {stage}=JSON.parse(fs.readFileSync(dir+'/marker'))
 if(stage===last)return
 last=stage
 record(stage)
 if(typeof global.gc==='function'&&(stage.startsWith('fixed')||['idle','collect'].includes(stage))){
   global.gc()
   global.gc()
   record(stage+'GC')
 }
},100).unref()
