import {a as React} from '../../vendor/react.js';
import {SURFACE_MATERIALS, normalizeSurfaceMaterial, surfaceBuiltinTextureKey} from '../../../../../packages/schema/src/surface-materials.js';
import {CABINET_FINISH_STYLES} from '../../../../../packages/schema/src/cabinet-finishes.js';
import {builtinTextureKey} from '../../../../../packages/schema/src/texture-preferences.js';
import {surfacePatternTile} from '../../domain/surface-patterns.js';
import {floorPatternTile} from '../../domain/room-flooring-texture.js';
import {LocalCatalogPage} from '../resource-center/catalog-pager.jsx';
import ResourceDiscovery from '../resource-center/discovery.jsx';
import '../../styles/cabinet-finishes.css';
import '../../styles/texture-library.css';

export const TEXTURE_LIBRARIES = {surface_texture:'饰面纹理库'};
const libraryChanged = 'ha3d-texture-library-changed';
const materialOrder = ['wood','ceramic','stone','terrazzo','selfLeveling','paint','lacquer','cloth','metal','glass'];
const materialsFor = () => materialOrder.map(id => SURFACE_MATERIALS.find(m=>m.id===id)).filter(Boolean);

export function stockTextures() {
  const surfaces = SURFACE_MATERIALS.flatMap(m => m.styles.map(style => ({
    id:surfaceBuiltinTextureKey(m.id, style.id), name:style.label,
    kind:m.simple ? 'surface_texture' : 'floor_texture', material:m.id, builtin:true, style,
  })));
  const cabinets = CABINET_FINISH_STYLES.map(style => ({
    id:builtinTextureKey('cabinet_texture', style.material, style.id), name:style.label,
    kind:'cabinet_texture', material:style.material, builtin:true, style,
  }));
  return [...surfaces,...cabinets];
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

function Swatch({texture, tint = texture.tint}) {
  const {kind, imageUrl, material, style} = texture;
  const src = React.useMemo(() => imageUrl || (kind === 'floor_texture' && style &&
    floorPatternTile({material, style:style.id})?.url) ||
    (kind === 'surface_texture' && style && surfacePatternTile(material, style.id)?.canvas.toDataURL()), [kind, imageUrl, material, style]);
  return <div className="tx-swatch tx-local-swatch" style={{'--tx-tint':tint || '#ffffff'}} aria-hidden="true">
    {src ? <img src={src} alt="" loading="lazy"/> :
      <span className="cabinet-finish-sample" data-motif={style?.motif}
        style={{'--cabinet-sample-color':style?.color}}/>}
  </div>;
}

export function TextureCard({texture, materialLabel, onAction}) {
  return <article className="tx-card">
    <Swatch texture={texture}/>
    <div className="tx-body">
      <h3>{texture.name}</h3><small>{materialLabel} · {texture.builtin?'内置':'本地'}</small>
      <footer>
        <button onClick={()=>onAction({action:'edit',texture})}>编辑</button>
        <button className="tx-remove" onClick={()=>onAction({action:'remove',texture})}>删除</button>
        {!texture.builtin && <button onClick={()=>onAction({action:'share',texture})}>上传到资源中心</button>}
      </footer>
    </div>
  </article>;
}

const dialogTitles = {edit:'编辑纹理', remove:'删除纹理', share:'上传到资源中心', import:'导入纹理'};
const submitLabels = {edit:'保存修改', remove:'确认删除', share:'提交审核', import:'导入本地库'};

function TextureForm({kind, action, texture, material, onClose, onDone}) {
  const [name, setName] = React.useState(texture?.name || '');
  const [tint, setTint] = React.useState(texture?.tint || '#ffffff');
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
      if (action === 'remove' || action === 'edit') {
        const path = 'texture-library/' + encodeURIComponent(texture.id);
        if (action === 'remove') await api(path, undefined, 'DELETE');
        else await api(path, {
          name:name.trim() === texture.originalName ? null : name.trim(),
          tint:tint === '#ffffff' ? null : tint,
        }, 'PATCH');
        window.dispatchEvent(new Event(libraryChanged));
        onDone(action === 'remove' ? '已从本地纹理库删除' : '纹理修改已保存');
      } else if (action === 'share') {
        const status = await api('resource-center/status');
        if (!status.loggedIn) throw Error('请先在设备开发中心右上角登录资源中心');
        const prepared = await api('resource-center/prepare', {type:texture.kind, sourceId:texture.id, name:name.trim(),
          license:fields.license.value.trim(), description:fields.description.value.trim(),
          version:fields.version.value.trim(), previewDataUrl:await thumbnail(texture.imageUrl)});
        await api('resource-center/publish', {preparedId:prepared.preparedId, reviewed:true});
        onDone('已提交到资源中心审核');
      } else {
        const file = fields.image.files[0];
        if (!file || file.size > 4 * 1024 * 1024) throw Error('请选择不超过 4 MiB 的纹理图片');
        await api('texture-library', {kind, name:name.trim(), material:fields.material.value, imageDataUrl:await imageData(file)});
        window.dispatchEvent(new Event(libraryChanged));
        onDone('已导入，本地风格选择器中可使用此纹理', fields.material.value);
      }
    } catch (e) { setError(e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="ddc-next-dialog-backdrop"><section className="ddc-next-dialog tx-dialog" role="dialog"
    aria-modal="true" aria-label={dialogTitles[action]} onKeyDown={e=>{if(e.key==='Escape'&&!busy){e.stopPropagation();onClose();}}}>
    <header><h2>{dialogTitles[action]}</h2>
    <button type="button" aria-label="关闭" onClick={onClose} disabled={busy}>×</button></header>
    <form onSubmit={submit}><fieldset disabled={busy}>
      {action === 'import' && <label>纹理图片 <small>PNG、JPEG 或 WebP，最大 4 MiB，最长边 4096 像素</small>
        <input name="image" type="file" accept="image/png,image/jpeg,image/webp" required
          onChange={e=>{const f=e.target.files[0];if(f)setName(f.name.replace(/\.[^.]+$/, '').slice(0,80));}}/></label>}
      {action === 'edit' && <Swatch texture={texture} tint={tint}/>}
      {action === 'remove' ? <p>从本地纹理库删除「{texture.name}」？</p> :
        <label>纹理名称<input autoFocus required maxLength="80" value={name} onChange={e=>setName(e.target.value)}/></label>}
      {action === 'edit' && <div className="tx-tone">
        <label>叠加色调<input type="color" aria-label="叠加色调" value={tint} onChange={e=>setTint(e.target.value)}/></label>
        <span>{tint.toUpperCase()}</span><button type="button" disabled={tint==='#ffffff'} onClick={()=>setTint('#ffffff')}>恢复原色</button>
      </div>}
      {action === 'import' && <label>质地<select name="material" defaultValue={material || 'wood'}>{materialsFor(kind).map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>}
      {action === 'share' && <>
        {texture.tint && <p>将上传原始图片。本地叠加色调仅用于当前纹理库。</p>}
        <label>版本<input name="version" required defaultValue="1.0.0" placeholder="1.0.0"/></label>
        <label>许可证<input name="license" maxLength="80" required placeholder="例如 CC0-1.0 或 CC-BY-4.0"/></label>
        <label>说明<textarea name="description" maxLength="2000" rows="2"/></label></>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" autoFocus={action==='remove'} onClick={onClose}>取消</button>
        <button type="submit" disabled={!name.trim()} className={action==='remove'?'tx-danger':'primary'}>
          {busy ? '处理中…' : submitLabels[action]}</button></footer>
    </fieldset></form></section></div>;
}

// Keep stored ids, kinds and material values intact; only classify the visible rows.
export function filterTextureRows(library, stock, material = '', query = '') {
  const search = query.trim().toLowerCase();
  const label = id => materialsFor().find(m=>m.id===normalizeSurfaceMaterial(id))?.label || id;
  return [...library.textures.filter(t=>['surface_texture','floor_texture','cabinet_texture'].includes(t.kind)),...stock].flatMap(t=>{
    const pref = library.preferences?.[t.id];
    if (pref?.hidden || (material && normalizeSurfaceMaterial(t.material) !== material)) return [];
    const name = pref?.name || t.name;
    if (!(name+' '+label(t.material)).toLowerCase().includes(search)) return [];
    return [{...t, name, originalName:t.name, tint:pref?.tint}];
  });
}

export default function TextureLibrary({kind, query, onAccount, notify}) {
  const [density, setDensity] = React.useState('standard');
  const [tab, setTab] = React.useState('local');
  const [library, setLibrary] = React.useState(null);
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
    api('texture-library').then(r=>{if(active){setLibrary(r);setError('');}})
      .catch(e=>{if(active)setError(e.message);});
    return () => {active=false;};
  }, [revision, tab]);
  const materials = materialsFor(kind);
  const label = id => materials.find(m=>m.id===id)?.label || id;
  const rows = library ? filterTextureRows(library, stock, material, query) : [];
  return <section className="tx-library"><header className="ddc-next-heading"><div><h1>{TEXTURE_LIBRARIES[kind]}</h1><p className="tx-description">地面、墙面、柜体与家具的纹理，集中管理</p></div>
    <button className="primary" onClick={()=>setDialog({action:'import'})}>＋ 导入纹理</button></header>
    <nav className="tx-materials" aria-label="材质分类">
      {[{id:'',label:'全部材质'},...materials].map(m=><button key={m.id} type="button"
        aria-pressed={material===m.id} onClick={()=>setMaterial(m.id)}>{m.label}</button>)}
    </nav>
    <div className="ddc-catalog-tabbar"><nav className="ddc-model-tabs" aria-label="纹理来源">
      <button className={tab==='local'?'active':''} onClick={()=>setTab('local')}>本地纹理</button>
      <button className={tab==='online'?'active':''} onClick={()=>setTab('online')}>在线纹理</button></nav></div>
      <div className="tx-filter"><span>{tab==='online' ? '在线纹理' : library ? rows.length+' 个纹理' : '本地纹理'}</span>
        <label>显示 <select value={density} onChange={e=>setDensity(e.target.value)}>
          <option value="standard">标准卡片</option><option value="compact">紧凑卡片</option><option value="large">大图预览</option>
        </select></label></div>
    {tab==='online' ? <ResourceDiscovery resourceType={kind} material={material} textureDensity={density} searchQuery={query} onAccount={onAccount}
      onChanged={()=>window.dispatchEvent(new Event(libraryChanged))}/> : <>
      {error && <p role="alert">{error} <button onClick={refresh}>重试</button></p>}
      {!library && !error && <p role="status">正在读取本地纹理…</p>}
      {library && <LocalCatalogPage key={JSON.stringify([kind,query,material])} resourceType={kind} items={rows}>{page=>
        page.length ? <div className="tx-grid" data-density={density}>{page.map(t=><TextureCard key={t.id} texture={t}
          materialLabel={label(normalizeSurfaceMaterial(t.material))} onAction={setDialog}/>)}</div> :
          <p className="ddc-next-empty">没有匹配的纹理</p>}</LocalCatalogPage>}
    </>}
    {dialog && <TextureForm kind={kind} material={material} {...dialog} onClose={()=>setDialog(null)}
      onDone={(message,importedMaterial)=>{setDialog(null);if(importedMaterial){setTab('local');setMaterial(importedMaterial);}notify(message);}}/>}
  </section>;
}
