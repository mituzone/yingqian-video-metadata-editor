// Import into a temporary plan; no edits until the selected changes pass a round-trip check.
const importLimit=2_000_000;
function readImport(raw,focusOnly=false){
 const s=raw.replace(/^\uFEFF/,'').trim();check(s,'请先选择 JSON 文件，或粘贴 JSON 内容。');check(s.length<=importLimit,'内容过长，请分批导入。');
 let doc;try{doc=JSON.parse(s)}catch(e){let pos=/position (\d+)/.exec(e.message);throw Error('JSON 格式错误'+(pos?'（第 '+s.slice(0,+pos[1]).split('\n').length+' 行）':'')+'，请检查双引号、逗号和括号。')}
 const tree=parseJSON(s);check(tree,'JSON 过大或层级过深，请分批导入。');
 function unique(n){if(n.kind==='object'){let seen=new Set();for(let c of n.kids){check(!seen.has(c.key),'存在重复键：'+c.key+'。请先保留一个值。');seen.add(c.key)}}for(let a of n.kids)unique(a)}unique(tree);
 const get=(node,name)=>node.kids.find(x=>x.key===name),value=n=>n.kind==='null'?null:n.kind==='string'?n.value:s.slice(n.start,n.end);
 let full=get(tree,'全部标签及轨道信息'),focus=get(tree,'重点字段'),list=[],mode='键值 JSON';
 if(full||focus||tree.kind==='array'){
  let target=tree.kind==='array'?tree:focusOnly?focus:full||focus;check(target?.kind==='array','找不到可用的字段列表。');let summary=target===focus;mode=summary?'报告 · 重点字段':'报告 · 标签及轨道';
  for(let [i,n] of target.kids.entries()){
   let k=get(n,'字段'),v=get(n,'当前值'),state=get(n,'状态')?.value,scope=get(n,'来源')?.value,loc=get(n,'路径')?.value;
   check(n.kind==='object'&&k?.kind==='string'&&v,`第 ${i+1} 项需要“字段”和“当前值”。`);if(state==='未读取到'||(summary&&v.kind==='null'&&state!=='待删除'))continue;
   check((scope===undefined||typeof scope==='string')&&(loc===undefined||typeof loc==='string'),`第 ${i+1} 项的路径或来源不正确。`);
   list.push({key:k.value,v:value(v),scope,loc,root:!!scope&&!summary});
  }
 }else{check(tree.kind==='object','请使用 JSON 对象，例如 {"title":"新标题"}。');for(let n of tree.kids)list.push({key:n.key,v:value(n)})}
 check(list.length<=500,'一次最多导入 500 个字段。');check(list.length,'未找到可导入的字段。');
 return {mode,list,source:full&&typeof doc.文件==='string'?doc.文件:'',both:!!(focus&&full)};
}
function planImport(data){
 let sets=extract(),allRows=[...sets[1],...sets[2]],roots=allRows.filter(r=>!r.sub),subRows=allRows.filter(r=>r.sub&&!r.deleted),updates=[],skips=[],same=0,seen=new Set();
 for(let item of data.list){let {key,v,scope,loc,root}=item;
  try{
   check(key.trim()&&key===key.trim()&&key.length<=200&&!/[\x00-\x1f]/.test(key),'字段名无效');
   if(v!==null)check(!v.includes('\0')&&!/[\ud800-\udfff]/u.test(v),'值含无效字符');
   let candidates=roots.filter(r=>r.key===key&&(!scope||r.f.scope===scope));
   if(!root){
    let file=candidates.filter(r=>r.f.scope==='文件');if(file.length)candidates=file;
    if(!candidates.length)candidates=sets[0].filter(r=>!r.missing&&!r.deleted&&norm(label(r))===norm(key));
    if(!candidates.length)candidates=subRows.filter(r=>r.key===key||[r.f.key,...r.sub.path].join('.')===key);
   }
   if(loc&&candidates.some(r=>r.loc===loc))candidates=candidates.filter(r=>r.loc===loc);
   check(candidates.length<=1,'匹配到多个字段，请指定来源或使用完整路径');let r=candidates[0],f=r?.f;
   if(!r){check(!scope||scope==='文件','当前视频没有对应轨道');check(!['rotation','language','handler_name','creation_time','modification_time','compressor_name'].includes(key),'没有对应的轨道属性');check(!loc?.includes(' › '),'当前视频没有此嵌套路径');check(!key.includes('.')||root||!roots.some(t=>key.startsWith(t.key+'.')),'未找到此子字段，请编辑上层标签');if(v===null){same++;continue}check(!root||item.loc!=='uuid / XMP','当前视频没有 XMP 数据包')}
   let old=r?(r.deleted?null:r.v):null,sub=r?.sub;
   if(v===old){same++;continue}
   if(v===null)check(!f?.fixed&&!f?.fixedName,'固定属性不能删除');
   else if(sub&&sub.kind!=='string'){
    let val;try{val=JSON.parse(v)}catch{throw Error('请保持原字段类型：'+sub.kind)}
    let kind=Array.isArray(val)?'array':val===null?'null':typeof val;check(sub.kind==='null'||sub.kind===kind,'请保持原字段类型：'+sub.kind);
   }else if(!sub){if(f?.write)f.write(v);if((f?.fmt==='XML'||key==='XMP')&&xmlDoc(f?.v||''))check(xmlDoc(v),'XML 格式错误');if(parseJSON(old||'')&&/^\s*[\[{]/.test(v))check(parseJSON(v),'嵌套 JSON 无效')}
   let path=sub?.path||[],id=JSON.stringify([f?.id??'add:'+key,path]);check(!seen.has(id),'重复指定了同一字段');seen.add(id);
   updates.push({key,v,old,f,path,loc:r?.loc||'新建文件标签',scope:f?.scope||'文件',action:v===null?'删除':old===null?'新增':'修改'});
  }catch(e){skips.push(key+'：'+e.message)}
 }
 return {updates,skips,same};
}
async function commitImport(selected){
 const next=new Map(ch),extra=ex.map(f=>({...f})),grouped=new Map();let counter=nNew;
 for(let change of selected){let {key,v,f}=change;if(!f){extra.push({id:'new'+counter++,key,v,isNew:true,scope:'文件',loc:'新增 / '+key,fmt:'UTF-8'});continue}if(!grouped.has(f))grouped.set(f,[]);grouped.get(f).push(change)}
 for(let [f,ops] of grouped){let x=valOf(f);
  // A whole-tag replacement and an edit inside that tag must not overwrite each other.
  for(let a of ops)for(let b of ops)if(a!==b&&a.path.length<b.path.length&&a.path.every((p,i)=>p===b.path[i]))throw Error('“'+a.key+'”和“'+b.key+'”是上下级字段，请只勾选其中一项。');
  ops.sort((a,b)=>{for(let i=0;i<Math.min(a.path.length,b.path.length);i++)if(a.path[i]!==b.path[i])return typeof a.path[i]==='number'&&typeof b.path[i]==='number'?b.path[i]-a.path[i]:String(a.path[i]).localeCompare(String(b.path[i]));return b.path.length-a.path.length});
  for(let {path,key,v} of ops){if(!path.length){x=v;continue}let matches=structured(x).filter(q=>JSON.stringify(q.path)===JSON.stringify(path));check(matches.length===1,'无法唯一定位：'+key);let sub=matches[0];x=v===null?sub.remove():sub.replace(v,sub.kind==='string');check(x.length<=importLimit,'修改后的嵌套内容过大。')}
  if(x!==null&&f.write)f.write(x);
  if(f.isNew){let i=extra.findIndex(a=>a.id===f.id);if(x===null)extra.splice(i,1);else extra[i].v=x}else if(x===f.v)next.delete(f.id);else next.set(f.id,x);
 }
 let model=m,ok=$('yes');ok.textContent='正在核对…';let copy=writeVideo(model,next,extra);verify(model,await scan(copy),next,extra);
 if(!dialog.open||ok!==$('yes')||m!==model)return;
 historyPush();ch=next;ex=extra;nNew=counter;tab=selected.every(a=>a.f?.fixed||a.f?.fixedName)?2:1;resetFilter();close();render();toast(`已应用 ${selected.length} 项，可一步撤销。另存副本后才会写入视频。`);
}
function previewImport(raw,fileName,focusOnly=false){
 const data=readImport(raw,focusOnly),{updates,skips,same}=planImport(data);
 let info=`<div class="note import-meta">${esc(data.mode)}${data.source?' · '+esc(data.source):''} → ${esc(m.file.name)}<br>${updates.length} 项变化，${same} 项相同，${skips.length} 项跳过。${demo?'当前目标是示例视频。':''}</div>`;
 if(data.both)info+=`<div class="row spread import-options"><span>${focusOnly?'按报告的“重点字段”匹配':'以“全部标签及轨道信息”的当前值为准'}</span><button id="switchSource" class="ghost purple">${focusOnly?'改用全部标签':'仅用重点字段'}</button></div>`;
 if(skips.length)info+=`<details class="tip" ${updates.length?'':'open'}><summary>查看跳过原因（${skips.length}）</summary>${skips.map(x=>esc(x)).join('<br>')}</details>`;
 if(updates.length)info+=`<div class="row spread import-options"><label class="pick"><input id="pickAll" type="checkbox" checked>全选</label><span>未勾选的项目保持不变</span></div>`;
 const show=v=>v===null?'无':v===''?'（空文本）':esc(v);
 let cards=updates.map((a,i)=>`<div class="review"><label class="pick"><input type="checkbox" data-pick="${i}" checked><b>${esc(a.key)}</b><em class="${a.v===null?'danger':'purple'}">${a.action}</em></label><div class="subtle">${esc(a.scope+' · '+a.loc)}</div><span>当前：${show(a.old)}</span><span class="${a.v===null?'danger':''}">${a.v===null?'将删除此字段':'导入：'+show(a.v)}</span></div>`).join('');
 modal('预览 JSON 导入',info+(cards||'<p>没有待应用的修改。</p>'),'应用修改',async()=>{let ok=$('yes');try{let list=checks.filter(x=>x.checked).map(x=>updates[+x.dataset.pick]);check(list.length,'请先选择要导入的字段。');await commitImport(list)}finally{if(ok===$('yes'))sync()}},'取消','<button id="backImport" style="margin-right:auto">返回编辑</button>');
 let checks=[...dialog.querySelectorAll('[data-pick]')];function sync(){let n=checks.filter(x=>x.checked).length;if($('pickAll')){$('pickAll').checked=n===checks.length;$('pickAll').indeterminate=n>0&&n<checks.length}$('yes').disabled=!n;$('yes').textContent='应用 '+n+' 项'}
 if($('pickAll'))$('pickAll').onchange=e=>{for(let el of checks)el.checked=e.target.checked;sync()};for(let el of checks)el.onchange=sync;sync();$('backImport').onclick=()=>importDialog(raw,fileName);if($('switchSource'))$('switchSource').onclick=()=>{try{previewImport(raw,fileName,!focusOnly)}catch(e){$('err').textContent=e.message}};
}
function importDialog(raw='',fileName=''){
 if(!m||loading)return toast('请等视频打开后再导入。');if(m.block)return msg('当前视频不可编辑',m.block);
 modal('导入 JSON',`<div class="note import-meta">目标：${esc(m.file.name)}${demo?'（示例视频）':''}</div><input id="jsonFile" type="file" accept=".json,application/json" hidden><button class="dash" id="selectJson">${icon('upload')}<div><b id="jsonName">${esc(fileName||'选择或拖入 JSON 文件')}</b><small>UTF-8 · 最大 2 MB</small></div></button><label for="jsonInput" style="margin-top:16px">JSON 内容 <small class="subtle">也可以直接粘贴</small></label><textarea class="mono" id="jsonInput" rows="8" spellcheck="false" placeholder='{
  "title": "旅行记录",
  "artist": "小林",
  "keywords": ["日落", "山湖"]
}'></textarea><div class="note">支持映签导出的报告和普通键值对象。已有字段按名称匹配，新字段添加到文件标签。对象或数组会作为整体写入；用 <b>null</b> 表示删除，未提及的字段不变。</div>`,'预览修改',()=>previewImport($('jsonInput').value,fileName));
 let input=$('jsonInput'),picker=$('jsonFile');input.value=raw;$('selectJson').onclick=()=>picker.click();picker.onchange=()=>{if(picker.files[0])loadJSON(picker.files[0]);picker.value=''};input.oninput=()=>{$('err').textContent=''};input.focus();
}
let fileReadTicket=0;
async function loadJSON(file){if(!file||loading||!m)return;if(!dialog.open)importDialog();let input=$('jsonInput');if(!input)return;let ticket=++fileReadTicket,ok=$('yes');ok.disabled=true;
 try{check(file.size<=importLimit,'文件超过 2 MB，请分批导入。');let raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(ticket!==fileReadTicket||!dialog.open||input!==$('jsonInput'))return;importDialog(raw,file.name);previewImport(raw,file.name)}catch(e){if(ticket===fileReadTicket&&dialog.open)$('err').textContent=e instanceof TypeError?'请使用 UTF-8 编码的 JSON 文件。':e.message}finally{if(ticket===fileReadTicket)ok.disabled=false}}
$('importJSON').onclick=()=>importDialog();
