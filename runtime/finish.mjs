// Allow a short HTTP tail after the SSE terminator, without interpreting it.
// Neither timeout nor a late transport error may replay a completed request.
export function finishStream(response,signal){
  if(!response.ok||!response.body)return response
  const reader=response.body.getReader()
  let line='',closed=false
  function marker(chunk){
    for(let i=0;i<chunk.length;i++){
      const b=chunk[i]
      if(b===10){
        const match=/^data:[ \t]*\[DONE\][ \t]*\r?$/.test(line)
        line=''
        if(match)return i+1
      }else if(line.length<=64)line+=String.fromCharCode(b)
    }
    return 0
  }
  const cancel=reason=>{void reader.cancel(reason).catch(()=>{})}
  let controller
  function abort(){
    if(closed)return
    closed=true
    controller.error(signal.reason)
    cancel(signal.reason)
  }
  const cleanup=()=>signal?.removeEventListener('abort',abort)
  const body=new ReadableStream({
    start(c){
      controller=c
      if(signal?.aborted)abort()
      else signal?.addEventListener('abort',abort,{once:true})
    },
    async pull(c){
      try{
        const {done,value}=await reader.read()
        if(closed)return
        if(done){closed=true;cleanup();c.close();return}
        const end=marker(value)
        if(!end){c.enqueue(value);return}
        let remaining=8192-(value.length-end)
        const deadline=performance.now()+250
        const timer=setTimeout(()=>cancel('SSE tail timeout'),250)
        try{
          while(!closed&&remaining>0&&performance.now()<deadline){
            const tail=await reader.read()
            if(tail.done)break
            remaining-=tail.value.byteLength
          }
          if(remaining<=0||performance.now()>=deadline)cancel('SSE tail limit')
        }catch{
          // The application terminator was already received.
        }finally{clearTimeout(timer)}
        if(closed)return
        c.enqueue(value.subarray(0,end))
        closed=true;cleanup();c.close()
      }catch(e){
        if(!closed){closed=true;cleanup();c.error(e)}
      }
    },
    cancel(reason){closed=true;cleanup();cancel(reason)}
  })
  return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers})
}
