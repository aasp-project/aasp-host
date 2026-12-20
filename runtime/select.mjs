export async function select({AASP_TRANSPORT='default',AASP_EXECUTOR='default'}={}){
  if(!['default','pi-ai'].includes(AASP_TRANSPORT))throw Error('INVALID_TRANSPORT')
  if(!['default','pi-agent-core'].includes(AASP_EXECUTOR))throw Error('INVALID_EXECUTOR')
  const options={}
  if(AASP_TRANSPORT==='pi-ai')options.transport=(await import('./pi/pi.mjs')).piAI
  if(AASP_EXECUTOR==='pi-agent-core')options.executeTurn=(await import('./pi/executor.mjs')).piTurn
  return options
}
