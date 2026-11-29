import CatalogPager, {useCatalogSize} from './catalog-pager.jsx';
import ModelPreview from '../device-development-center/model-preview.jsx';
import PortablePreview from './portable-preview.jsx';
import WidgetLibraryHeader from '../sidebar-development/widget-library-header.jsx';
import ResourceClassificationFilters, {useResourceClassification} from '../device-development-center/resource-classification-filters.jsx';
import {readResourceWindow, withControlEntries} from './discovery-pages.js';
import {a as React} from '../../vendor/react.js';
import './discovery.css';
async function api(action,body,signal){const r=await fetch('api/resource-center/'+action,body===undefined?{cache:'no-store',signal}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});const data=await r.json();if(!r.ok)throw Error(data.error||'资源加载失败');return data;}
function entryQuery(item) {
  return new URLSearchParams({resource:item.manifest.resource, version:item.manifest.version, manifestSha256:item.manifestSha256}).toString();
}

export default function ResourceDiscovery({resourceType,searchQuery='',sort='recent',destination,onChanged,onAccount,onLocal,onCreate}){
 const [pageSize,changeSize]=useCatalogSize('online', resourceType);
 const [state,setState]=React.useState(null),[items,setItems]=React.useState([]),[query,setQuery]=React.useState(''),[offset,setOffset]=React.useState(0),[total,setTotal]=React.useState(0),[selected,setSelected]=React.useState(null),[busy,setBusy]=React.useState(false),[loading,setLoading]=React.useState(true),[notice,setNotice]=React.useState(''),[error,setError]=React.useState('');
 const [previewItem,setPreviewItem]=React.useState(null);
 const generation=React.useRef(0),locked=React.useRef(false),alive=React.useRef(true);
 const inflight=React.useRef(null);
 const label=({'model':'模型','device-control':'自定义控件','motion':'动效','device-project':'设备项目'}[resourceType]||'控件');
 const sidebar=resourceType==='sidebar-widget';
 const classified=!sidebar&&resourceType!=='motion';
 const pagedByServer=sort!=='name'&&!classified;
 const serverQuery=sidebar?query:resourceType==='motion'?searchQuery:'';
 const catalog=useResourceClassification(items,resourceType,searchQuery);
 const [options,setOptions]=React.useState(null);
 const filterKey=JSON.stringify(catalog.filters);

 React.useEffect(()=>{alive.current=true;return()=>{alive.current=false;inflight.current?.abort();generation.current++;};},[]);
 async function load(start=0){
   inflight.current?.abort();
   const controller=new AbortController();
   inflight.current=controller;
   const request=++generation.current;
   setLoading(true);
   setError('');
   setItems([]);setTotal(0);setSelected(null);setPreviewItem(null);
   try{
     const status=await api('status',undefined,controller.signal);
     if(request!==generation.current)return;
     setState(status);
     if(!status.configured){setItems([]);setTotal(0);return;}
     const path=pagedByServer?'resources':'catalog-page';
     const params=new URLSearchParams({type:resourceType,q:pagedByServer?serverQuery:(sidebar?query:searchQuery),limit:String(pageSize),...(!pagedByServer&&{...catalog.filters,sort})});
     const requestPage=(offset,limit)=>{params.set('offset',offset);params.set('limit',limit);return api(path+'?'+params,undefined,controller.signal);};
     const read=offset=>pagedByServer?readResourceWindow(requestPage,offset,pageSize):requestPage(offset,pageSize);
     let page=await read(start);
     if(start && !page.items.length){
       start=Math.max(0,(Math.ceil(page.total/pageSize)-1)*pageSize);
       page=await read(start);
     }
     if(request!==generation.current)return;
     const rows=pagedByServer&&resourceType==='device-control'?await withControlEntries(page.items,async(row,signal)=>(await api('package-preview?'+entryQuery(row),undefined,signal)).entry,controller.signal,new Map()):page.items;
     if(request!==generation.current)return;
     setItems(rows);setTotal(page.total);setOffset(start);setOptions(page.options);
   }catch(e){
     if(request===generation.current&&!controller.signal.aborted)setError(e.message);
   }finally{
     if(request===generation.current)setLoading(false);
   }
 }
 React.useEffect(()=>{
   const refresh=()=>load();
   const timer=setTimeout(refresh,180);
   window.addEventListener('ha3d-account-changed',refresh);
   return()=>{clearTimeout(timer);window.removeEventListener('ha3d-account-changed',refresh);inflight.current?.abort();generation.current++;};
 },[serverQuery,resourceType,pagedByServer,searchQuery,filterKey,sort,pageSize]);
 async function install(item){if(locked.current)return;locked.current=true;setBusy(true);setError('');try{const m=item.manifest;if(m.type==='sidebar-widget'&&!destination)throw Error('请先选择本地楼层');const result=await api('install',{resource:m.resource,version:m.version,manifestSha256:item.manifestSha256,...(m.type==='sidebar-widget'?destination:{})});const status=await api('status');if(!alive.current)return;setState(status);setNotice(result.alreadyInstalled?'此版本已安装，本地副本保持不变。':m.type==='model'?'已添加到本地模型库。':m.type==='sidebar-widget'?'已添加到当前楼层的本地控件，请绑定实体后发布到主页。':m.type==='device-project'?'已添加到本地项目，请重新匹配设备和实体。':'已添加到本地资源库。');onChanged?.();}catch(e){if(alive.current)setError(e.message);}finally{locked.current=false;if(alive.current)setBusy(false);}}
 const installed=item=>state?.installations?.some(i=>i.status==='installed'&&i.resource===item.manifest.resource&&i.version===item.manifest.version&&(resourceType!=='sidebar-widget'||i.projectId===destination?.projectId&&i.floorId===destination?.floorId));
 const picture=item=>{const m=item.manifest,f=m.files.find(f=>f.path===m.preview);return f?<img src={'api/resource-center/preview/'+f.sha256} alt={m.name+'预览图'} loading="lazy"/>:<div className="rd-no-preview"><span aria-hidden="true">◇</span><small>暂无预览图</small></div>;};
 const mProduct=m=>m.product?<p className="rd-product">{[m.product.isStandard?'标准品':'非标准品',m.product.brand,m.product.model].filter(Boolean).join(' · ')}</p>:null;
 const installButton=item=><button className="primary" disabled={busy} onClick={()=>install(item)}>{busy?'正在安装…':installed(item)?'已安装 · 检查':'安装到本地'}</button>;
 const details=item=><><h3>{item.manifest.name}</h3><p>{item.manifest.resource.split('/')[0]} · v{item.manifest.version.split('+')[0]}</p>
 {resourceType==='device-control'&&<p>支持属性：{catalog.factsByItem.get(item).attributes.join('、')}</p>}
 <p>{item.manifest.description||'作者尚未填写介绍'}</p><details><summary>版本说明</summary><p>{item.manifest.changelog||'暂无更新说明'}</p><p>{item.manifest.permissions.length?'使用时需在本地绑定实体':'无需实体访问'} · {item.manifest.license}</p></details>{installButton(item)}</>;
 const ordered=items;
 const unavailableControls=resourceType==='device-control'?items.filter(row=>row.controlEntryUnavailable).length:0;
 const current=items.find(i=>i.manifestSha256===selected)||items[0];
 const pager=<CatalogPager size={pageSize} onSizeChange={changeSize} offset={offset} total={total} disabled={busy||loading} onChange={load}/>;
 if(resourceType==='sidebar-widget')return <section className="sb-dev-body rd-widget-workspace" aria-label="在线控件库" aria-busy={loading||busy}>
 <aside className="sb-dev-library"><WidgetLibraryHeader online disabled={busy} query={query} onQuery={setQuery} onLocal={onLocal} onOnline={()=>{}} onCreate={onCreate}/>{items.map(item=><button key={item.manifestSha256} className={'sb-library-row '+(current===item?'active':'')} onClick={()=>setSelected(item.manifestSha256)}><strong>{item.manifest.name}</strong><small>{item.manifest.resource.split('/')[0]} · v{item.manifest.version.split('+')[0]}</small></button>)}{!items.length&&<p className="rd-muted">{loading?'正在加载…':'暂无匹配控件'}</p>}{pager}</aside>
 <section className="sb-code-area rd-widget-info"><div className="sb-section-heading"><h2>{current?.manifest.name||'请选择控件'}</h2>{current&&installButton(current)}</div><div className="sb-widget-sections"><button className="active">资源介绍</button></div>{notice&&<p className="rd-notice" role="status">{notice}</p>}{error&&<p className="rd-error" role="alert">{error} <button onClick={()=>load()}>重试</button></p>}{state&&!state.configured?<div className="rd-panel-empty"><b>尚未配置资源中心</b><button onClick={onAccount}>查看配置</button></div>:current?<div className="rd-resource-info"><h3>基本信息</h3><dl><div><dt>控件名称</dt><dd>{current.manifest.name}</dd></div><div><dt>作者</dt><dd>{current.manifest.resource.split('/')[0]}</dd></div><div><dt>版本</dt><dd>{current.manifest.version.split('+')[0]}</dd></div></dl><h3>资源介绍</h3><p>{current.manifest.description||'暂无介绍'}</p><h3>版本说明</h3><p>{current.manifest.changelog||'暂无更新说明'}</p><p className="rd-muted">安装后在本地配置实体和编辑控件。</p></div>:<div className="rd-panel-empty"><b>{loading?'正在加载在线控件…':'暂无匹配的在线控件'}</b><span>可以调整搜索条件，或稍后再来看看。</span></div>}</section>
 <aside className="sb-dev-inspector"><h2>控件预览</h2>{current?<div className="rd-online-preview">{picture(current)}</div>:<div className="rd-panel-empty"><span>选择在线控件后查看预览</span></div>}</aside>
 </section>;
 return <section className={'rd-library rd-'+resourceType} aria-label={'在线'+label+'库'} aria-busy={loading||busy}>
 {notice&&<p className="rd-notice" role="status">{notice}</p>}{error&&<p className="rd-error" role="alert">{error} <button onClick={()=>load()}>重试</button></p>}
 {state&&!state.configured?<div className="ddc-next-empty"><b>尚未配置资源中心</b><span>安装到本地，即可继续编辑和使用。</span><button onClick={onAccount}>查看配置</button></div>:<>
 {state?.configured&&classified&&<ResourceClassificationFilters catalog={{...catalog,options:options||catalog.options,count:total}}/>}
 {!!unavailableControls&&<p className="rd-notice" role="status">{unavailableControls} 个控件暂时无法读取属性。 <button type="button" onClick={()=>load()}>重试</button></p>}
 {resourceType==='model' && previewItem && <OnlineModelPreview item={previewItem} onClose={()=>setPreviewItem(null)}/>}
 {resourceType==='model'?<div className="ddc-model-grid">{ordered.map(item=><article className="ddc-model-card" key={item.manifestSha256}><div className="ddc-model-card-visual rd-model-image">{picture(item)}<span className="ddc-model-origin">在线模型</span></div><div className="ddc-model-card-body"><h3>{item.manifest.name}</h3><p>{item.manifest.resource.split('/')[0]} · v{item.manifest.version.split('+')[0]}</p><div className="ddc-model-tags"><span>3D 模型</span>{installed(item)&&<span>已安装</span>}</div>{mProduct(item.manifest)}<p className="rd-description">{item.manifest.description||'暂无介绍'}</p><div className="ddc-model-card-actions"><button type="button" onClick={()=>setPreviewItem(item)}>预览</button>{installButton(item)}</div></div></article>)}</div>:null}
 {!ordered.length&&!error&&<div className="ddc-next-empty"><b>{loading?'正在读取在线目录…':'暂无匹配的在线'+label}</b>{!loading&&<span>可以调整搜索条件，或稍后再来看看。</span>}</div>}
 {!!ordered.length&&['device-control','motion','device-project'].includes(resourceType)&&<PortableCatalog items={ordered} installButton={installButton} picture={picture} details={details}/> }
 {pager}</>}
 </section>;
}

function PortableCatalog({items,installButton,picture,details}){
 const [selected,setSelected]=React.useState(null),[entry,setEntry]=React.useState(null),[error,setError]=React.useState('');
 const current=items.find(i=>i.manifestSha256===selected)||items[0];
 const query=current?entryQuery(current):'';
 React.useEffect(()=>{let active=true;setEntry(current?.entry||null);setError('');if(current&&!current.entry&&current.manifest.type==='device-control')api('package-preview?'+query).then(d=>{if(active)setEntry(d.entry);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[query,current?.entry]);

 return <div className="rd-portable-workspace"><aside>{items.map(item=><button key={item.manifestSha256} className={item===current?'active':''} onClick={()=>setSelected(item.manifestSha256)}>{picture(item)}<strong>{item.manifest.name}</strong><small>v{item.manifest.version.split('+')[0]}</small></button>)}</aside>{current&&<article><div className="rd-portable-preview">{current.manifest.type==='device-project'?<DeviceCatalogPreview key={query} item={current} picture={picture}/>:current.manifest.type==='motion'?picture(current):error?<p role="alert">{error}</p>:entry?<PortablePreview key={query} entry={entry}/>:<p>正在加载预览…</p>}</div>{details(current)}</article>}</div>;
}

function useOnlinePreview(item,started){
  const [progress,setProgress]=React.useState(null);
  const [result,setResult]=React.useState(null);
  const [error,setError]=React.useState('');
  React.useEffect(()=>{
    if(!started)return;
    const controller=new AbortController();
    const signal=controller.signal;
    let objectUrl;
    async function loadPreview(){
      const query=entryQuery(item);
      const {entry,manifest}=await api('package-preview?'+query,undefined,signal);
      const device=manifest.type==='device-project';
      const source=device?entry.model:entry;
      const model=source?{...source.model,...entry.project?.appearance}:null;
      if(source?.asset){
        const file=manifest.files.find(f=>f.path===source.asset);
        if(!file)throw Error('资源缺少模型文件');
        let received=0;
        setProgress({received,total:file.size});
        const response=await fetch('api/resource-center/package-model?'+query+'&stream=1',{signal});
        if(!response.ok)throw Error('模型下载失败');
        const reader=response.body.getReader(),chunks=[];
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          received+=value.byteLength;
          chunks.push(value);
          setProgress({received,total:file.size});
        }
        if(received!==file.size)throw Error('模型下载不完整');
        if(signal.aborted)return;
        objectUrl=URL.createObjectURL(new Blob(chunks,{type:file.mediaType}));
        model.source={...source.model.source,url:objectUrl};
      }
      if(!signal.aborted)setResult({entry,model});
    }
    loadPreview().catch(e=>{if(!signal.aborted)setError(e.message);});
    return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[item,started]);
  return {progress,result,error,reset:()=>{setError('');setProgress(null);}};
}

function DownloadProgress({progress}){
  return <div className="rd-download-progress" role="status">
    <progress aria-label="模型下载进度" value={progress?.received} max={progress?.total||1}/>
    <span>{progress ? (<>已下载 {(progress.received/1e6).toFixed(2)} MB / 共 {(progress.total/1e6).toFixed(2)} MB</>) : '正在读取模型信息…'}</span>
  </div>;
}

function DeviceCatalogPreview({item,picture}){
  const [started,setStarted]=React.useState(false);
  const {progress,result,error,reset}=useOnlinePreview(item,started);
  if(result)return <PortablePreview {...result}/>;
  return <div className="rd-device-cover">
    {picture(item)}
    {!started?<button className="primary" onClick={()=>setStarted(true)}>预览</button>:
      error?<div role="alert">{error} <button onClick={()=>{reset();setStarted(false);}}>返回缩略图</button></div>:
      <DownloadProgress progress={progress}/>}
  </div>;
}

function OnlineModelPreview({item,onClose}) {
  const dialog = React.useRef(null);
  const {progress,result,error}=useOnlinePreview(item,true);
  React.useEffect(()=>{
    const element=dialog.current;
    element.showModal();
    return ()=>element.close();
  },[]);
  return <dialog className="ddc-model-modal rd-model-dialog" ref={dialog} aria-label="在线模型预览"
    onCancel={onClose} onClick={event=>{if(event.target===dialog.current)onClose();}}>
    <div><header><div><h2>{item.manifest.name}</h2><p>在线模型</p></div>
      <button type="button" aria-label="关闭模型预览" onClick={onClose}>×</button></header>
      {error ? <p role="alert">{error}</p> : result ? <ModelPreview model={result.model}/> : <div className="rd-dialog-loading"><DownloadProgress progress={progress}/></div>}
    </div>
  </dialog>;
}