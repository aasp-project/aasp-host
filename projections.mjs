// Runs only in a stopped, trusted candidate with scratch storage.
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
const [dir,id]=process.argv.slice(2)
const [moduleName,key]=id==='todo'?['app.js','todo']:['state.js','app']
const app=(await import(pathToFileURL(join(dir,moduleName))))[key]
const names=Object.keys(app.projections)
for(const name of names)app.read(app.init(),name)
process.stdout.write(JSON.stringify({id:app.id,projections:names}))
