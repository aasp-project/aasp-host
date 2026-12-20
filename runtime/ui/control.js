'use strict'
const root=document.querySelector('#app'),modal=document.querySelector('dialog'),notice=document.querySelector('#notice')
let zh=new URLSearchParams(location.search).get('lang')==='zh'||(!location.search&&localStorage.lang==='zh')
let state,tab='apps',pending=false,timer
const t=(a,b)=>zh?b:a
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const paths={
 apps:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 models:'M7 3h10l5 9-5 9H7l-5-9z M8 12l4-4 4 4-4 4z',
 access:'M12 2L3 6v5q0 7 9 11 9-4 9-11V6z M8 12l3 3 5-6',
 spaces:'M2 6q0-2 2-2h6l3 3h7q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z M3 10h18',
 todo:'M5 12l5 5L20 6 M19 13v5q0 3-3 3H6q-3 0-3-3V6q0-3 3-3h9',
 'research-workspace':'M4 3h10l4 4v3 M4 3v18h7 M8 8h5 M8 12h2 M20 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M19 19l3 3',
 frameink:'M3 7V3h4 M17 3h4v4 M21 17v4h-4 M7 21H3v-4 M9 7l8 5-8 5z',
 arrow:'M6 18L18 6 M7 6h11v11',next:'M9 5l7 7-7 7',close:'M6 6l12 12 M6 18L18 6',plus:'M5 12h14M12 5v14',
 host:'M3 4h18v13H3z M8 21h8 M12 17v4',refresh:'M20 11a8 8 0 1 0-2 7 M20 4v7h-7',
 lang:'M2 5h12M8 2v3M4 9l6 6M12 5Q10 14 2 18 M12 21l5-13 5 13M14 17h6',
 gear:'M3 7h4m4 0h10M3 17h10m4 0h4 M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
}
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'
const button=(action,text,id='',value='',cls='')=>`<button class="${cls}" data-action="${action}" data-id="${id}" data-value="${esc(value)}">${text}</button>`
const go=(id,text)=>button('tab',text,id,'','text')
const mark=a=>`<span class="mark ${a.id}">${icon(a.id)}</span>`
const spaceName=w=>w.id==='main'&&w.name==='Personal'?t('Personal','个人空间'):esc(w.name)
const space=id=>spaceName(state.spaces.find(w=>w.id===id))
const actionLink=(a,label,cls='')=>`<a class="button ${cls}" href="/aasp/${a.id}${zh?'?lang=zh':''}">${label} ${icon('arrow')}</a>`
const names=()=>({apps:t('Applications','应用'),models:t('Model','模型'),access:t('Permissions','权限'),spaces:t('Workspaces','工作区')})
const status=a=>a.failed?t('Unavailable','启动失败'):!a.installed?t('Not installed','未安装'):!a.running?t('Stopped','已停止'):a.busy?t('Working','处理中'):t('Running','运行中')
const tag=a=>`<span class="status ${a.running?'on':''}">${status(a)}</span>`
const mode=a=>a.model?t('Live model','真实模型'):t('Model off','未启用模型')
const titles=(title,hint='')=>`<h1>${title}</h1>${hint?'<p class="intro">'+hint+'</p>':''}`
const label=(name,value)=>`<div class="line"><span>${name}</span><b>${value}</b></div>`
const square=(action,k,name,id='')=>`<button title="${name}" aria-label="${name}" class="square" data-action="${action}" data-id="${id}">${icon(k)}</button>`
function apps(){
 const a=state.apps.find(x=>x.id==='todo')
 const guide=a&&state.welcome?`<section class="welcome"><div><h2>${t('Start with Todo','从 Todo 开始')}</h2>
 <p>${a.model?t('Todo uses your connected model. Check its access before sharing data.','Todo 已接入模型，发送数据前请核对授权。'):t('Try a task offline. No API key needed.','试着添加一条模拟任务，无需密钥。')}</p>
 <div class="actions">${a.running?actionLink(a,t('Open Todo','打开 Todo'),'primary'):button(a.installed?'start':'install',t('Set up Todo','启用 Todo'),a.id,'','primary')}${go('models',t('Model settings','模型设置')+icon('next'))}</div></div>
 <svg class="art" viewBox="0 0 360 200" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5">
 <path d="M10 144h75l42-42h135l43-43h45 M30 42h64l38 38h112l48 48h59 M54 173h63l46-46h94l34 34h64"/>
 <circle cx="201" cy="102" r="91"/><circle cx="201" cy="102" r="71" stroke-dasharray="3 7"/></g>
 <g fill="#8973e2"><circle cx="85" cy="144" r="5"/><circle cx="305" cy="59" r="5"/><circle cx="291" cy="161" r="5"/></g>
 <rect x="147" y="48" width="108" height="108" rx="30" fill="white" transform="rotate(-10 201 102)"/><image href="/aasp/node.svg" x="168" y="68" width="66" height="66"/></svg>
 ${square('welcome','close',t('Dismiss guide','关闭引导'))}</section>`:''
 return titles(names().apps)+guide+`<div class="section"><h2>${t('App library','应用库')}</h2><small>${state.apps.filter(a=>a.running).length} / ${state.apps.length} ${t('running','运行中')}</small></div>
 <section class="panel library">${state.apps.map(a=>`<article>${mark(a)}<div class="title"><h3>${a.name}</h3><small>${space(a.space)} · ${mode(a)}</small></div>${tag(a)}<div class="actions">${a.running?actionLink(a,t('Open','打开')):button(a.installed?'start':'install',a.installed?t('Start','启动'):t('Install','安装'),a.id)}${square('manage','gear',t('Manage ','管理 ')+a.name,a.id)}</div></article>`).join('')}</section>`
}
const endpointText=()=>esc(state.endpoint).replace(/\/(?!\/)/g,'/<wbr>')
function sourceName(){
 return state.source==='named'?t('Profile','配置')+' · '+(state.choices.find(v=>v.id===state.selected)?.name||'—'):
 state.source==='env'?t('Launch file','启动配置文件'):state.source==='local'?t('Private local file','本地私有文件'):'—'
}
function models(){
 if(state.offline)return titles(names().models,t('Offline demo · Model connections are disabled for this launch.','离线演示 · 本次启动已禁用模型连接。'))
 const granted=state.apps.some(a=>a.model)
 return titles(names().models,t('Save your settings, then choose which apps may use the model.','保存设置后，在权限页选择可以使用模型的应用。'))+`<section class="panel padded">
 <div class="section"><h2>${state.selected?esc(state.choices.find(v=>v.id===state.selected)?.name||t('Unavailable','不可用')):t('Model connection','模型连接')}</h2><small class="connection-state">${state.connected?t('Configured','已配置'):t('Not configured','未配置')}</small></div>
 ${state.choices.length||state.selected?`<form id="select"><fieldset ${granted?'disabled':''}><label>${t('Provider profile','提供方配置')}<select name="value"><option value="">${t('Local configuration','本机配置')}</option>${state.choices.map(v=>`<option value="${v.id}" ${v.id===state.selected?'selected':''}>${esc(v.name)} · ${esc(v.model)}</option>`).join('')}</select></label><button>${t('Use profile','使用此配置')}</button></fieldset></form>`:''}
 <div class="address">${label(t('Endpoint','端点'),endpointText())}</div>${label(t('Model','模型'),esc(state.model))}${label(t('API protocol','接口协议'),'OpenAI Chat Completions')}
 ${label(t('Source','来源'),esc(sourceName()))}
 <small class="snapshot-note">${t('Restart the host to load changes made outside this window.','外部修改配置文件后，重启宿主才会生效。')}</small>
 <form id="profile"><fieldset ${granted?'disabled':''}>
 ${state.selected?'':`<details class="connection" ${state.connected?'':'open'}><summary>${state.connected?t('Replace connection','更换连接'):t('Set up a connection','配置连接')}</summary>
 <div class="pair"><label>${t('HTTPS base URL','HTTPS 端点')}<input type="url" name="endpoint" placeholder="https://api.example.org/v1"></label>
 <label>${t('Model ID','模型标识')}<input name="model" placeholder="model-id"></label></div>
 <label>API key<input type="password" name="key" autocomplete="new-password" placeholder="${t('Enter a key for this endpoint','填写此端点对应的密钥')}"></label>
 <small>${t('Enter all three values together. The key is stored locally in plaintext.','更换连接时请同时填写三项。密钥以明文保存在本机。')}</small></details>`}
 <h3 class="limits">${t('Request limits','请求参数')}</h3>
 <div class="fields">${[['timeout',t('Timeout (seconds)','超时（秒）'),5,300,1],['max',t('Max tokens','最大 Token'),128,32768,1],['temperature',t('Temperature','温度'),0,2,0.01]].map(([k,n,min,max,step])=>`<label>${n}<input name="${k}" required type="number" value="${state[k]}" min="${min}" max="${max}" step="${step}"></label>`).join('')}</div>
 <div class="actions"><button class="primary">${t('Save settings','保存设置')}</button>${state.source==='local'?button('forget',t('Remove local key','移除本地密钥'),'','','danger'):''}</div></fieldset></form>
 ${granted?'<p>'+t('Revoke model access in Permissions before editing.','请先在权限页撤销模型授权再编辑。')+'</p>':''}
 ${go('access',t('Manage permissions','管理权限')+icon('next'))}</section>`
}
function permissions(){
 const media=state.apps.find(x=>x.id==='frameink')
 return titles(names().access,t('Only authorized apps can send data to a model provider. Calls may cost money.','只有获得模型授权的应用才能将内容发送至模型提供方，可能产生费用。'))+
 (!state.connected?go('models',t('Configure a model first','先配置模型')+icon('next')):'')+
 `<section class="panel">${state.apps.map(a=>`<article>${mark(a)}<div class="title"><h3>${a.name}</h3><small>${space(a.space)} · ${mode(a)}</small></div>${a.installed&&(state.connected||a.model)?button('model',a.model?t('Revoke access','撤销授权'):t('Allow model','允许调用模型'),a.id,!a.model):tag(a)}</article>`).join('')}</section>
 `+(media?`<div class="section"><h2>${t('Media components','媒体组件')}</h2></div>
 <section class="panel"><article><div class="title"><h3>FrameInk</h3><small>${t('Allow installation requests. Each installation still needs confirmation in FrameInk.','允许发起组件安装，仍需在 FrameInk 内逐次确认。')}</small></div>${media.installed?button('components',media.components?t('Revoke','撤销'):t('Allow installs','允许安装'),'frameink',!media.components):''}</article></section>`:'')
}
function spaces(){
 return titles(names().spaces,t('Assign a workspace in each app’s settings. Switching keeps the original data.','在应用设置中选择工作区。切换时原有数据会保留。'))+
 button('create',icon('plus')+t('New workspace','新建工作区'),'','','primary')+
 `<section class="panel">${state.spaces.map(w=>{
 const active=state.apps.filter(a=>a.installed&&a.space===w.id)
 const held=[...state.apps,...state.reserved].filter(a=>!a.installed&&a.space===w.id)
 const hint=w.id==='main'?t('Reinstall to reopen this workspace.','重装后可继续使用此工作区。'):
  held.length?t('To archive, reinstall removed apps and reassign all apps.','归档前请重装，并切换工作区。'):
  t('To archive, switch workspaces in the app settings.','归档前请在应用设置中切换工作区。')
 const note=held.length?`<div class="retained"><strong>${t('Reserved after uninstall','卸载后保留')} · ${held.map(a=>esc(a.name)).join(' · ')}</strong><small>${hint}</small></div>`:active.length&&w.id!=='main'?`<small>${hint}</small>`:''
 return `<article class="assignment">${icon('spaces')}<div class="title"><h3>${spaceName(w)}</h3><small>${w.archived?t('Archived','已归档'):active.map(a=>esc(a.name)).join(' · ')||(!note?t('Unassigned','未分配'):'')}</small>${note}</div><div class="actions">${button('rename',t('Rename','重命名'),w.id)}${w.id!=='main'&&!held.length&&!active.length?button(w.archived?'restore':'archive',w.archived?t('Restore','恢复'):t('Archive','归档'),w.id):''}</div></article>`}).join('')}</section>
 `+(state.apps.some(a=>a.id==='research-workspace')?`<div class="section"><h2>${t('Idle sessions','空闲会话')}</h2></div>
 <form id="idle" class="panel padded"><label>${t('Research idle timeout (seconds)','研究工作区空闲回收时间（秒）')}<input type="number" name="seconds" min="5" max="86400" value="${state.idle}" required></label><small>${t('Saves data and restarts Research when changed. Applies to the current build.','修改将重启 Research 并保留数据，仅当前版本支持。')}</small><button>${t('Apply','应用')}</button></form>`:'')
}
function paint(){
 document.documentElement.lang=zh?'zh-CN':'en'
 root.removeAttribute('aria-busy')
 root.innerHTML=`<aside><div class="brand"><img alt="" src="/aasp/node.svg">AASP</div><nav>${Object.entries(names()).map(([k,v])=>button('tab',icon(k)+v,k,'',tab===k?'selected':'')).join('')}</nav>
 <footer>${icon('host')}<div>${t('Local host','本地宿主')}<small>${state.kernel}</small></div></footer></aside>
 <main><header><span>${t('Local host','本地宿主')} ${icon('next')} ${names()[tab]}</span><div class="actions">${square('refresh','refresh',t('Refresh','刷新'))}${button('lang',icon('lang')+(zh?'EN':'中文'),'','','text')}</div></header>
 <div class="body">${({apps,models,access:permissions,spaces})[tab]()}</div></main>`
 root.querySelector('nav .selected')?.setAttribute('aria-current','page')
}
function show(title,body){
 modal.innerHTML=`<div class="section"><h2 id="heading">${title}</h2>${square('cancel','close',t('Close','关闭'))}</div>${body}`
 modal.setAttribute('aria-labelledby','heading')
 if(!modal.open)modal.showModal()
}
function manage(a){
 show(a.name,`${label(t('Status','状态'),status(a))}${label(t('Instances','实例数'),a.instances)}${label(t('Model access','模型权限'),mode(a))}
 ${label(t('Build','版本'),a.build==='current'?t('Current','当前版本'):t('Previous','上一版本'))}
 ${a.installed?`<form id="space" data-id="${a.id}"><label>${t('Workspace','工作区')}<select name="value">${state.spaces.filter(w=>!w.archived).map(w=>`<option value="${w.id}" ${w.id===a.space?'selected':''}>${spaceName(w)}</option>`).join('')}</select></label>
 <button>${t('Switch workspace','切换工作区')}</button></form>
 <div class="actions">${button(a.running?'stop':'start',a.running?t('Stop app','停止应用'):t('Start app','启动应用'),a.id)}${a.builds.length>1?button('build',a.build==='current'?t('Roll back','回退版本'):t('Upgrade','升级版本'),a.id,a.build==='current'?'previous':'current'):''}</div>
 ${button('remove',t('Uninstall','卸载应用'),a.id,'','danger')}`:button('install',t('Install','安装'),a.id)}`)
}
function toast(msg){notice.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>notice.textContent='',5500)}
async function request(data){
 if(pending)return
 pending=true;root.inert=true;root.setAttribute("aria-busy","true")
 try{
  const r=await fetch('/aasp/manage',data?{method:'POST',headers:{'Content-Type':'application/json','X-AASP-Control':'1'},body:JSON.stringify({rev:state.rev,...data})}:{})
  const v=await r.json()
  if(!r.ok){
   const errors={PROFILE_KEY_REQUIRED:t('Enter a new key for this endpoint.','请为新端点填写独立密钥。'),STALE:t('Settings changed. Refresh and try again.','设置已变化，请刷新后重试。'),BUSY:t('Wait for active work to finish.','请等待进行中的任务结束。'),IN_USE:t('Switch apps to another workspace first.','请先将应用切换到其他工作区。'),DUPLICATE:t('That name is in use.','名称重复。'),NO_PROFILE:t('Set up a valid API key first.','请先配置有效的密钥。'),ROLLED_BACK:t('Startup failed. Check the previous settings.','启动失败，请检查原设置。')}
   toast(errors[v.error]||t('Check your settings and retry.','请检查设置后重试。'));return
  }
  state=v;paint()
  if(data)toast(t('Saved','已保存'))
 }catch{toast(t('Result unknown. Refresh before retrying.','结果未确认，重试前请先刷新。'))}
 finally{pending=false;root.inert=false;root.removeAttribute("aria-busy")}
}
let confirmData
function confirmChange(p){
 const a=state.apps.find(a=>a.id===p.id)
 const copy={
 model:p.value?t('Selected content and task context may be sent to the provider below. API charges may apply.','所选内容及任务上下文可能发送至以下提供方，并产生 API 费用。'):t('The app will restart without model access.','应用将以无模型授权模式重启。'),
 components:t('FrameInk will restart. Installations require separate approval.','FrameInk 将重启，安装仍需单独确认。'),
 remove:t('Uninstall and revoke model and component access? Workspace data and account permissions stay in place.','卸载并撤销应用的模型与组件权限？工作区数据及账号权限将保留。'),
 stop:t('Save your work first. Open app tabs will disconnect.','请先保存工作，已打开的应用页面将断开。'),
 build:t('Switch to the other verified local build. Existing data is retained.','切换到另一个已校验的本地版本，保留已有数据。'),
 forget:t('Deletes the local key. A configured environment file will be used if present.','删除本地密钥。如已配置环境文件，将恢复使用该文件。'),
 archive:t('The workspace will be hidden until restored. Its data stays on disk.','归档后工作区将隐藏，可随时恢复，数据保留在磁盘。'),
 space:t('Switching restarts the app and revokes its grants. Reopen the app to continue.','切换会重启应用并撤销其授权。请重新打开应用。')
 }
 confirmData={...p,rev:state.rev}
 show(a?.name||'AASP',`<p>${copy[p.cmd]}</p>${p.cmd==='model'&&p.value?'<div class="recipient">'+label(t('Endpoint','端点'),endpointText())+label(t('Model','模型'),esc(state.model))+label(t('Source','来源'),esc(sourceName()))+'</div>':''}${a?.id==='todo'&&p.cmd==='model'?'<p class="store-note">'+t('Live and simulated tasks use separate stores.','真实与模拟任务分别存储。')+'</p>':''}<div class="actions">${button('cancel',t('Cancel','取消'))}${button('confirm',p.cmd==='model'&&p.value?t('Allow model','允许调用模型'):t('Confirm','确认'),'','',p.cmd==='remove'?'danger':'primary')}</div>`)
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-action]')
 if(!b||pending)return
 e.preventDefault()
 const {action:cmd,id,value}=b.dataset
 if(cmd==='cancel')return modal.close()
 if(cmd==='lang'){zh=!zh;localStorage.lang=zh?'zh':'en';history.replaceState(null,'','?lang='+localStorage.lang);paint();return}
 if(cmd==='tab'){tab=id;paint();scrollTo(0,0);return}
 if(cmd==='refresh')return request()
 if(cmd==='manage')return manage(state.apps.find(a=>a.id===id))
 if(cmd==='create'||cmd==='rename'){
  const w=state.spaces.find(w=>w.id===id)
  return show(cmd==='create'?t('New workspace','新建工作区'):t('Rename workspace','重命名工作区'),`<form id="${cmd}" data-id="${id}"><label>${t('Name','名称')}<input autofocus required maxlength="48" name="name" value="${esc(w?.name||'')}"></label><button class="primary">${t('Save','保存')}</button></form>`)
 }
 if(cmd==='confirm'){modal.close();return request(confirmData)}
 if(['model','components','remove','stop','build','archive','forget'].includes(cmd))return confirmChange({cmd,id,value:['components','model'].includes(cmd)?value==='true':value})
 modal.close();request({cmd,id})
})
document.addEventListener('submit',e=>{
 e.preventDefault()
 const f=e.target,p={cmd:f.id,id:f.dataset.id,...Object.fromEntries(new FormData(f))}
 for(const k of ['seconds','temperature','max','timeout'])if(k in p)p[k]=Number(p[k])
 if(p.cmd==='profile'&&(p.endpoint||p.model||p.key)&&!(p.endpoint&&p.model&&p.key)){
  return alert(t('Enter the endpoint, model and a fresh key together.','请同时填写端点、模型和新密钥。'))
 }
 if(p.cmd==='space'){
  if(state.apps.find(x=>x.id===p.id).space===p.value)return modal.close()
  return confirmChange(p)
 }
 modal.close();request(p)
})
request()
