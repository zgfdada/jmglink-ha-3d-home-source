import {a as React} from '../../vendor/react.js';
import {FLOOR_MATERIALS} from '../../../../../packages/schema/src/room-flooring.js';
import {CABINET_FINISH_MATERIALS, CABINET_FINISH_STYLES} from '../../../../../packages/schema/src/cabinet-finishes.js';
import {floorPatternTile} from '../../domain/room-flooring-texture.js';
import {LocalCatalogPage} from '../resource-center/catalog-pager.jsx';
import ResourceDiscovery from '../resource-center/discovery.jsx';
import '../../styles/texture-library.css';

export const TEXTURE_LIBRARIES = {cabinet_texture:'柜体与柜门纹理库', floor_texture:'地砖纹理库'};
const libraryChanged = 'ha3d-texture-library-changed';
const materialsFor = kind => kind === 'floor_texture' ? FLOOR_MATERIALS : CABINET_FINISH_MATERIALS;

function stockTextures(kind) {
  if (kind === 'cabinet_texture') return CABINET_FINISH_STYLES.map(style => ({
    id:style.id, name:style.label, kind, material:style.material, builtin:true, style,
  }));
  return FLOOR_MATERIALS.flatMap(m => m.styles.map(style => ({
    id:m.id + '/' + style.id, name:style.label, kind, material:m.id, builtin:true, style,
  })));
}

async function api(path, data, method = data ? 'POST' : 'GET') {
  const response = await fetch('./api/' + path, {method, cache:'no-store',
    ...(data && {headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)})});
  if (response.status === 204) return;
  const result = await response.json();
  if (!response.ok) throw Error(result.message || result.error || '纹理操作失败');
  return result;
}

function imageData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

async function thumbnail(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

function Swatch({texture}) {
  const {kind, imageUrl, material, style} = texture;
  const src = React.useMemo(() => imageUrl || (kind === 'floor_texture' && style &&
    floorPatternTile({material, style:style.id})?.url), [kind, imageUrl, material, style]);
  return src ? <img src={src} alt="" loading="lazy"/> :
    <span className="cabinet-finish-sample" data-motif={style?.motif}
      style={{'--cabinet-sample-color':style?.color}}/>;
}

function TextureForm({kind, texture, onClose, onDone}) {
  const sharing = Boolean(texture);
  const [name, setName] = React.useState(texture?.name || '');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError('');
    const fields = event.currentTarget.elements;
    try {
      if (sharing) {
        const status = await api('resource-center/status');
        if (!status.loggedIn) throw Error('请先在设备开发中心右上角登录资源中心');
        const prepared = await api('resource-center/prepare', {type:kind, sourceId:texture.id, name:name.trim(),
          license:fields.license.value.trim(), description:fields.description.value.trim(),
          version:fields.version.value.trim(), previewDataUrl:await thumbnail(texture.imageUrl)});
        await api('resource-center/publish', {preparedId:prepared.preparedId, reviewed:true});
      } else {
        const file = fields.image.files[0];
        if (!file || file.size > 4 * 1024 * 1024) throw Error('请选择不超过 4 MiB 的纹理图片');
        await api('texture-library', {kind, name:name.trim(), material:fields.material.value, imageDataUrl:await imageData(file)});
        window.dispatchEvent(new Event(libraryChanged));
      }
      onDone(sharing ? '已提交到资源中心审核' : '已导入，本地风格选择器中可使用此纹理');
    } catch (e) { setError(e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="ddc-next-dialog-backdrop"><section className="ddc-next-dialog tx-dialog" role="dialog"
    aria-modal="true" aria-label={sharing ? '上传纹理' : '导入纹理'}><header><h2>{sharing ? '上传到资源中心' : '导入纹理'}</h2>
    <button type="button" aria-label="关闭" onClick={onClose} disabled={busy}>×</button></header>
    <form onSubmit={submit}><fieldset disabled={busy}>
      {!sharing && <label>纹理图片 <small>PNG、JPEG 或 WebP，最大 4 MiB，最长边 4096 像素</small>
        <input name="image" type="file" accept="image/png,image/jpeg,image/webp" required
          onChange={e=>{const f=e.target.files[0];if(f)setName(f.name.replace(/\.[^.]+$/, '').slice(0,80));}}/></label>}
      <label>纹理名称<input required maxLength="80" value={name} onChange={e=>setName(e.target.value)}/></label>
      {!sharing ? <label>质地<select name="material">{materialsFor(kind).map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label> : <>
        <label>版本<input name="version" required defaultValue="1.0.0" placeholder="1.0.0"/></label>
        <label>许可证<input name="license" maxLength="80" required placeholder="例如 CC0-1.0 或 CC-BY-4.0"/></label>
        <label>说明<textarea name="description" maxLength="2000" rows="2"/></label></>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" onClick={onClose}>取消</button><button type="submit" disabled={!name.trim()} className="primary">
        {busy ? '处理中…' : sharing ? '提交审核' : '导入本地库'}</button></footer>
    </fieldset></form></section></div>;
}

export default function TextureLibrary({kind, query, onAccount, notify}) {
  const [tab, setTab] = React.useState('local');
  const [textures, setTextures] = React.useState([]);
  const [material, setMaterial] = React.useState('');
  const [dialog, setDialog] = React.useState(null);
  const [error, setError] = React.useState('');
  const [revision, refresh] = React.useReducer(n=>n+1,0);
  const stock = React.useMemo(()=>stockTextures(kind),[kind]);
  React.useEffect(() => {
    window.addEventListener(libraryChanged, refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(libraryChanged, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  React.useEffect(() => {
    let active = true;
    api('texture-library').then(r=>{if(active){setTextures(r.textures);setError('');}})
      .catch(e=>{if(active)setError(e.message);});
    return () => {active=false;};
  }, [revision, tab]);
  const materials = materialsFor(kind);
  const label = id => materials.find(m=>m.id===id)?.label || id;
  const search = query.trim().toLowerCase();
  const rows = [...textures.filter(t=>t.kind===kind),...stock].filter(t=>
    (!material || t.material === material) && (t.name+' '+label(t.material)).toLowerCase().includes(search));
  async function remove(texture) {
    if (!window.confirm('从本地纹理库删除“'+texture.name+'”？')) return;
    try {
      await api('texture-library/' + encodeURIComponent(texture.id), undefined, 'DELETE');
      window.dispatchEvent(new Event(libraryChanged)); notify('纹理已删除');
    } catch (e) {notify(e.message,'error');}
  }
  return <section className="tx-library"><header className="ddc-next-heading"><h1>{TEXTURE_LIBRARIES[kind]}</h1>
    <button className="primary" onClick={()=>setDialog({})}>＋ 导入纹理</button></header>
    <div className="ddc-catalog-tabbar"><nav className="ddc-model-tabs" aria-label="纹理来源">
      <button className={tab==='local'?'active':''} onClick={()=>setTab('local')}>本地纹理</button>
      <button className={tab==='online'?'active':''} onClick={()=>setTab('online')}>在线纹理</button></nav></div>
    {tab==='online' ? <ResourceDiscovery resourceType={kind} searchQuery={query} onAccount={onAccount}
      onChanged={()=>window.dispatchEvent(new Event(libraryChanged))}/> : <>
      <div className="tx-filter"><label>质地 <select value={material} onChange={e=>setMaterial(e.target.value)}>
        <option value="">全部质地</option>{materials.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <span>{rows.length} 个纹理</span></div>
      {error && <p role="alert">{error} <button onClick={refresh}>重试</button></p>}
      <LocalCatalogPage key={JSON.stringify([kind,query,material])} resourceType={kind} items={rows}>{page=>
        page.length ? <div className="tx-grid">{page.map(t=><article key={t.id} className="tx-card">
          <div className="tx-swatch"><Swatch texture={t}/></div>
          <div className="tx-body"><h3>{t.name}</h3><small>{label(t.material)} · {t.builtin?'内置':'本地'}</small>
          {!t.builtin&&<footer><button onClick={()=>setDialog({texture:t})}>上传到资源中心</button>
            <button onClick={()=>remove(t)}>删除</button></footer>}</div></article>)}</div> :
          <p className="ddc-next-empty">没有匹配的纹理</p>}</LocalCatalogPage>
    </>}
    {dialog && <TextureForm kind={kind} texture={dialog.texture} onClose={()=>setDialog(null)}
      onDone={message=>{setDialog(null);notify(message);}}/>}
  </section>;
}
