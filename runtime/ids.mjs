// Pi can merge two stream indices by ID. Observe original OpenAI SSE records
// before that merge, without buffering the response or exposing arguments.
export function guardIds(response,reject){
  if(!response.ok||!response.body)return response
  const ids=new Set(),indices=new Set()
  let rest=''
  function inspect(line){
    if(!line.startsWith('data:'))return
    const data=line.slice(5).trim()
    if(!data||data==='[DONE]')return
    const frame=JSON.parse(data)
    for(const c of frame.choices?.[0]?.delta?.tool_calls??[]){
      if(c.id==null||c.id==='')continue
      const i=c.index??0
      if(!Number.isSafeInteger(i)||i<0||typeof c.id!=='string'||!c.id.trim()||ids.has(c.id)||indices.has(i)){
        const e=Error('DUPLICATE_TOOL_ID')
        reject?.(e)
        throw e
      }
      ids.add(c.id)
      indices.add(i)
    }
  }
  const body=response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
    transform(chunk,controller){
      rest+=chunk
      const lines=rest.split(/\r\n|\n/)
      rest=lines.pop()
      for(const line of lines)inspect(line)
      if(lines.length)controller.enqueue(lines.join('\n')+'\n')
    },
    flush(controller){if(rest){inspect(rest);controller.enqueue(rest)}}
  })).pipeThrough(new TextEncoderStream())
  return new Response(body,{status:response.status,headers:response.headers})
}
