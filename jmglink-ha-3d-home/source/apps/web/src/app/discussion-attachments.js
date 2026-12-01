const MiB = 1024 * 1024;
const singleFileMiB = 10;
const totalFilesMiB = 20;
const allowed = /\.(png|jpe?g|webp|txt|log|json|zip)$/i;
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const statuses = {pending:'正在安全检查', blocked:'已拦截', failed:'检查失败'};
const formatSize = size => size < 1024 ? size+' B' : Math.ceil(size/1024)+' KiB';

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function rasterType(bytes) {
  const starts = (...values) => values.every((v,i) => bytes[i] === v);
  if (starts(137,80,78,71,13,10,26,10)) return 'image/png';
  if (starts(255,216,255)) return 'image/jpeg';
  if (starts(82,73,70,70) && bytes[8]===87 && bytes[9]===69 && bytes[10]===66 && bytes[11]===80) return 'image/webp';
  return '';
}

export function validateDraft(files) {
  if (files.length > 3) throw Error('每次最多添加 3 个附件');
  for (const file of files) {
    if (!allowed.test(file.name)) throw Error('不支持的文件类型：'+file.name);
    if (!file.size || file.size > singleFileMiB*MiB) throw Error('附件不能为空且每个最多 10 MiB：'+file.name);
  }
  if (files.reduce((sum,f)=>sum+f.size,0) > totalFilesMiB*MiB) throw Error('附件总大小最多 20 MiB');
}

function encodeFile(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({name:file.name, data:reader.result.split(',')[1]});
    reader.onerror = () => reject(Error('读取文件失败：'+file.name));
    reader.readAsDataURL(file);
  });
}

export class AttachmentDraft {
  constructor(form, onError) {
    this.files = [];
    this.urls = [];
    const panel = element('fieldset');
    panel.className = 'attachment-draft';
    panel.append(element('legend','附件'));
    const label = element('label','选择文件，或将图片粘贴到正文');
    const picker = element('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = '.png,.jpg,.jpeg,.webp,.txt,.log,.json,.zip';
    label.append(picker);
    this.list = element('ul');
    panel.append(label, element('small','PNG、JPEG、WebP、TXT、LOG、JSON、ZIP · 最多 3 个，单个 10 MiB，合计 20 MiB'), this.list);
    form.querySelector('[type=submit]').before(panel);
    const add = files => {
      try {
        const next = [...this.files,...files];
        validateDraft(next);
        this.files = next;
        this.render();
      } catch (error) { onError(error); }
    };
    picker.onchange = () => { add(picker.files); picker.value=''; };
    form.addEventListener('paste', event => {
      const files = [...(event.clipboardData?.items || [])]
        .filter(item => item.kind==='file' && imageTypes.has(item.type))
        .map(item => item.getAsFile()).filter(Boolean);
      if (!files.length || panel.disabled) return;
      event.preventDefault();
      add(files.map(file => allowed.test(file.name) ? file : new File([file], '粘贴图片.'+file.type.split('/')[1], {type:file.type})));
    });
    this.panel = panel;
  }
  render() {
    this.urls.forEach(url=>URL.revokeObjectURL(url));
    this.urls = [];
    this.list.replaceChildren();
    for (const [i,file] of this.files.entries()) {
      const item = element('li');
      item.append(element('span',file.name+' · '+formatSize(file.size)));
      const remove = element('button','移除');
      remove.type='button';
      remove.setAttribute('aria-label','移除 '+file.name);
      remove.onclick=()=>{ this.files.splice(i,1); this.render(); };
      item.append(remove);
      this.list.append(item);
      if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
        file.slice(0,12).arrayBuffer().then(buffer => {
          const type=rasterType(new Uint8Array(buffer));
          if (!type || !this.list.contains(item)) return;
          const image=element('img');
          image.alt=file.name;
          image.src=URL.createObjectURL(file.slice(0,file.size,type));
          this.urls.push(image.src);
          item.prepend(image);
        }).catch(()=>{});
      }
    }
  }
  clear() { this.files=[]; this.render(); }
  payload() { return Promise.all(this.files.map(encodeFile)); }
}

export class PublishedAttachments {
  constructor(fetchAttachment) {
    this.fetchAttachment = fetchAttachment;
    this.pending = new Map();
    this.urls = [];
    this.closed = false;
    this.observer = new IntersectionObserver(entries => {
      for (const {target,isIntersecting} of entries) {
        if (isIntersecting) { this.observer.unobserve(target); target.loadPreview?.(); }
      }
    });
  }
  append(parent,attachments=[]) {
    for (const attachment of attachments || []) {
      const row = element('div');
      row.className='published-attachment';
      parent.append(row);
      this.render(row,attachment);
    }
  }
  render(row,a) {
    row.replaceChildren(element('span',a.name+' · '+formatSize(a.size)));
    if (a.status!=='ready') {
      row.append(element('small',statuses[a.status] || '不可用'));
      if (a.status==='pending') this.pending.set(a.id,row);
      return;
    }
    const isImage=imageTypes.has(a.mime);
    const button=element('button',isImage?'查看原图':'下载附件');
    button.type='button';
    row.append(button);
    let content;
    const getContent=() => content ||= this.fetchAttachment(a.id).then(data => {
      if (this.closed) return null;
      if (typeof data.data!=='string' || data.data.length>Math.ceil(singleFileMiB*MiB/3)*4) throw Error('附件数据无效');
      const bytes=Uint8Array.from(atob(data.data),ch=>ch.charCodeAt(0));
      if (bytes.length!==a.size) throw Error('附件大小不符');
      if (isImage && (a.mime!==data.mime || rasterType(bytes)!==a.mime)) throw Error('图片格式校验失败');
      const blob=new Blob([bytes],{type:isImage?a.mime:'application/octet-stream'});
      const url=URL.createObjectURL(blob);
      this.urls.push(url);
      return url;
    }).catch(error=>{content=null;throw error;});
    const feedback=element('small');
    feedback.setAttribute('role','status');
    row.append(feedback);
    if (isImage) {
      row.loadPreview=async()=>{
        try {
          const url=await getContent();
          if (!url || this.closed) return;
          const img=element('img');
          img.alt=a.name;
          img.src=url;
          button.prepend(img);
        } catch(error){feedback.textContent=error.message;}
      };
      this.observer.observe(row);
    }
    button.onclick=async()=>{
      button.disabled=true;
      try {
        const url=await getContent();
        if (!url || this.closed) return;
        feedback.textContent='';
        if (isImage) {
          const dialog=element('dialog');
          dialog.className='attachment-viewer';
          dialog.setAttribute('aria-label',a.name);
          const image=element('img');
          image.alt=a.name;
          image.src=url;
          const close=element('button','关闭原图');
          close.type='button';
          close.onclick=()=>dialog.close();
          dialog.onclose=()=>dialog.remove();
          dialog.append(close,image);
          row.append(dialog);
          dialog.showModal();
        } else {
          const link=element('a');
          link.download=a.name;
          link.href=url;
          row.append(link);
          link.click();
          link.remove();
        }
      } catch(error){feedback.textContent=error.message;} finally{button.disabled=false;}
    };
  }
  watch(readPage) {
    const refresh=async()=>{
      try {
        const page=await readPage();
        if (this.closed) return;
        for (const post of [page.topic,...page.items]) {
          for (const a of post.attachments || []) {
            const row=this.pending.get(a.id);
            if (row && a.status!=='pending') { this.pending.delete(a.id); this.render(row,a); }
          }
        }
      } catch { /* A temporary outage leaves the last known status visible. */ }
      if (!this.closed && this.pending.size) this.timer=setTimeout(refresh,5000);
    };
    if (this.pending.size) this.timer=setTimeout(refresh,3000);
  }
  dispose() {
    this.closed=true;
    clearTimeout(this.timer);
    this.observer.disconnect();
    this.urls.forEach(url=>URL.revokeObjectURL(url));
    this.pending.clear();
  }
}
