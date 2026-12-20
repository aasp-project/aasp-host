import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {researchTarget,bindMissingResearch} from './runtime/spaces.mjs'

const [module,home,host,selection,action,user,grant]=process.argv.slice(2)
const {current,spaces,target,path,state}=researchTarget(home,host,JSON.parse(selection),action)
if(action==='spaces'){
 console.log(JSON.stringify({current,spaces}))
}else{
 const {administer}=await import(pathToFileURL(module))
 console.error('Research workspace',JSON.stringify(target.name),target.id)
 if(action==='bind')bindMissingResearch(home,state,target.id)
 else {
 const code=administer(join(path,'research-accounts'),user,action,grant)
 if(action==='create'||action==='rotate')console.log(code)
 }
}
