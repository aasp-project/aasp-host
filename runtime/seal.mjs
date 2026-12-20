import {digest,source,catalog} from './bundles.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
const seal={zod:digest('node_modules/zod')}
for(const [id,app] of Object.entries(catalog))seal[id]=Object.fromEntries(app.builds.map(b=>[b,digest(source(id,b))]))
const serialized=JSON.stringify(seal,null,2)+'\n'
if(process.argv.includes('--check')){
 if(readFileSync('bundles.json','utf8')!==serialized)throw Error('SEAL_MISMATCH')
}else writeFileSync('bundles.json',serialized)
