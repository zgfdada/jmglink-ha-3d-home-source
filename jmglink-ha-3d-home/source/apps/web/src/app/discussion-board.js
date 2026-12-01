import {AttachmentDraft, PublishedAttachments} from './discussion-attachments.js';
import sheetURL from './discussion-board.css?url';
const html=document.createElement('template');
html.innerHTML=`<link rel="stylesheet" href="${sheetURL}"><div class="bar"><h2>话题列表</h2><div class="controls"></div></div><p role="status" class="status"></p><section></section><div class="pages"></div><form class="setup" hidden><label>发言昵称<input name="nickname" maxlength="32" required></label><p>昵称保存后固定使用，允许与其他用户重名。</p><button class="primary" type="submit">保存昵称并进入</button></form><form class="compose" hidden><label class="category">话题类型<select name="category"><option>话题</option><option>需求</option><option>讨论</option><option>建议</option></select></label><label class="title">话题标题<input name="title" maxlength="100"></label><label><span class="caption"></span><textarea name="body" maxlength="4000" required></textarea></label><button class="primary" type="submit"></button></form>`;
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
class DiscussionBoard extends HTMLElement {
 connectedCallback(){
  if(this.shadowRoot){this.show(this.topicId);return;}
  this.attachShadow({mode:'open'}).append(html.content.cloneNode(true));
  this.$=s=>this.shadowRoot.querySelector(s);
  this.base=this.getAttribute('api')||'/v1/discussions';this.form=this.$('.compose');
  this.draft=new AttachmentDraft(this.form,error=>this.message(error));
  this.setup=this.$('.setup');
  this.setup.onsubmit=async event=>{
   event.preventDefault();
   const button=this.setup.querySelector('button');
   button.disabled=true;
   try{
    await this.api('/profile',{nickname:this.setup.elements.nickname.value});
    await this.show(null);
   }catch(error){this.message(error)}finally{button.disabled=false}
  };
  this.form.onsubmit=async e=>{
   e.preventDefault();
   const payload=Object.fromEntries(new FormData(this.form));const btn=this.form.querySelector('[type=submit]');if(btn.disabled)return;btn.disabled=true;
   const fields=[...this.form.querySelectorAll('input[name=title], textarea, select:not(:disabled)'),this.draft.panel];
   fields.forEach(field=>field.disabled=true);
   const topicId=this.topicId;
   if(this.topicId && this.targetFloor)payload.parentFloor=this.targetFloor;
   try{const creating=!topicId;
    if(this.draft.files.length)payload.attachments=await this.draft.payload();
    const res=await this.api(creating?'':'/'+topicId+'/replies',payload);
    if(this.topicId!==topicId || !this.isConnected)return;
    this.draft.clear();
    this.targetFloor=1;this.form.elements.body.value='';this.form.elements.title.value='';
    await this.show(creating?res.id:this.topicId,creating?0:30*Math.floor((res.floor?res.floor-2:this.replyCount||0)/30),'all');
   }catch(error){this.message(error)}finally{btn.disabled=false;fields.forEach(field=>field.disabled=false);this.form.elements.category.disabled=!!this.topicId}
  };
  this.show(null);
 }
 disconnectedCallback(){this.ticket++;this.published?.dispose();this.draft?.clear()}
 async api(path,body){const r=await fetch(this.base+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||v.message||'请求失败，请重试');return v}
 message(error){this.$('.status').textContent=error.message}
 button(parent,label,fn,primary=false){const b=el('button',label,primary?'primary':'');b.type='button';b.onclick=fn;parent.append(b);return b}
 compose(creating){
  this.form.hidden=false;this.$('.title').hidden=!creating;this.form.elements.title.required=creating;
  this.$('.caption').textContent=creating?'正文内容':'回复内容';
  this.$('.category').hidden=!creating;
  this.form.elements.category.disabled=!creating;
  if(creating)this.form.elements.category.value='话题';
  this.form.querySelector('[type=submit]').textContent=creating?'发表话题':'发表回复';
 }
 target(floor){
  this.targetFloor=floor;
  this.$('.caption').textContent='回复 '+floor+' 楼';
 }
 floorActions(article,floor){
  if(!floor)return;
  const actions=el('div',undefined,'controls floor-actions');
  this.button(actions,'回复 '+floor+' 楼',()=>{this.target(floor);this.form.elements.body.focus()});
  article.append(actions);
 }
 meta(row,op){const n=el('div',undefined,'meta');if(row.floor)n.append(el('strong',row.floor+' 楼'));n.append(el('span',row.label));if(row.official)n.append(el('span','服务端','badge'));if(op)n.append(el('span','楼主','badge'));n.append(el('time',new Date(Number(row.created??row.updated)).toLocaleString('zh-CN',{hour12:false})));return n}
 async show(id,start=0,filter=(id && id===this.topicId?this.replyFilter:'all')){
  this.published?.dispose();
  this.replyFilter=filter||'all';
  const token=this.ticket=(this.ticket||0)+1;
  const old=this.topicId;this.topicId=id;if(old!==id){this.draft.clear();this.targetFloor=1;this.form.elements.body.value='';this.form.elements.title.value=''}
  const area=this.$('section'),bar=this.$('.controls'),pages=this.$('.pages');
  this.setup.hidden=true;this.form.hidden=true;bar.replaceChildren();pages.replaceChildren();area.replaceChildren();this.$('.status').textContent='';
  this.$('h2').textContent=id?'话题详情':'话题列表';
  if(id)this.button(bar,'返回话题列表',()=>this.show(null));this.button(bar,'刷新',()=>this.show(id,start));
  try{
   const profile=await this.api('/profile');
   if(token!==this.ticket)return;
   if(!profile.configured){
    this.$('h2').textContent='设置发言昵称';
    bar.replaceChildren();this.setup.hidden=false;
    this.setup.elements.nickname.value=profile.nickname;
    this.setup.elements.nickname.focus();
    return;
   }
   const pagePath=(id?'/'+id:'')+'?offset='+start+(id?'&filter='+this.replyFilter:'');
   const data=await this.api(pagePath);
   if(token!==this.ticket)return;
   if(!id){
    this.button(bar,'发起话题',()=>{this.compose(true);this.form.elements.title.focus()},true);
    if(!data.items.length)area.append(el('p','还没有话题，欢迎提出第一个建议。'));
    for(const row of data.items){const b=this.button(area,'',()=>this.show(row.id));b.className='row';b.append(el('small',row.category,'badge'),el('strong',row.title),this.meta(row),el('small',row.replies+' 条回复'))}
   }else{
    this.published=new PublishedAttachments(fileId=>this.api('/attachments/'+encodeURIComponent(fileId)));
    this.replyCount=data.topic.replies;
    const article=el('article');article.append(el('small',data.topic.category,'badge'),el('h3',data.topic.title),this.meta(data.topic,true),el('p',data.topic.body,'body'));this.published.append(article,data.topic.attachments);this.floorActions(article,data.topic.floor);area.append(article,el('h3','回复 · '+data.filteredCount));
    const filters=el('div',undefined,'controls filters');
    filters.setAttribute('role','group');filters.setAttribute('aria-label','按发言人筛选回复');
    for(const [value,label] of [['all','全部回复'],['op','只看楼主'],['staff','只看图哥'],['both','楼主和图哥']]){
     const selected=this.replyFilter===value;
     const button=this.button(filters,label,()=>this.show(id,0,value),selected);
     button.setAttribute('aria-pressed',String(selected));
    }
    area.append(filters);
    if(!data.items.length)area.append(el('p','暂无符合条件的回复。'));
    for(const row of data.items){const r=el('article');r.append(this.meta(row,row.author===data.topic.author));if(row.parent_floor)r.append(el('small','回复 '+row.parent_floor+' 楼'));r.append(el('p',row.body,'body'));this.published.append(r,row.attachments);this.floorActions(r,row.floor);area.append(r)}
    this.published.watch(()=>this.api(pagePath));
    this.compose(false);if(data.topic.floor)this.target(this.targetFloor||1);
   }
   if(start)this.button(pages,'上一页',()=>this.show(id,start-30));if(data.more)this.button(pages,'下一页',()=>this.show(id,start+30));
  }catch(error){if(token===this.ticket)this.message(error)}
 }
}
if(!customElements.get('discussion-board'))customElements.define('discussion-board',DiscussionBoard);
