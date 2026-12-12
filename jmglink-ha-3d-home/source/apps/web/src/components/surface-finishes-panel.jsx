import {surfaceBuiltinTextureKey, normalizeSurfaceMaterial} from "../../../../packages/schema/src/surface-materials.js";
import {a as React} from "../vendor/react.js";
import {SURFACE_MATERIALS, surfacePatternTile} from "../domain/surface-patterns.js";
import {textureImageUrl} from "../domain/editor-textures.js";
import {matchModelTexture} from "../domain/model-surface-textures.js";
import {multiplyTextureColor, surfaceTexturePreference} from "../../../../packages/schema/src/texture-preferences.js";
import "../styles/surface-finishes.css";

const localColors = new Map();
const partKey = face => JSON.stringify([face.floorId, face.kind, face.objectId, face.partId]);
function faceColor(face, values) {
  const finish = values?.[face.key];
  if (finish?.color) return finish.color;
  const texture = finish?.texture;
  if (texture?.includes("/")) return surfacePatternTile(...texture.split("/"))?.base ?? face.color;
  return localColors.get(texture) ?? face.color ?? "#ffffff";
}

function useModelTexture(map, textures) {
  const [result,setResult] = React.useState(null);
  React.useEffect(() => {
    if (!map) return;
    const controller = new AbortController();
    const finish = item => {
      if (!controller.signal.aborted) setResult({map,textures,item});
    };
    matchModelTexture(map,textures,controller.signal).then(finish,()=>finish(null));
    return () => controller.abort();
  }, [map,textures]);
  if (!map) return null;
  return result?.map === map && result.textures === textures ? result.item : undefined;
}

// An explicit "none" is a saved solid finish. Keep the underlying fabric discoverable.
function describeFinish(face, saved, original, library) {
  const texture = saved.texture ?? original?.id;
  const item = library.textures.find(item => item.id === texture);
  const [familyId,styleId] = texture?.includes("/") ? texture.split("/") : [];
  const material = normalizeSurfaceMaterial(item?.material ?? familyId ?? saved.material ?? original?.material ?? face.material);
  const family = SURFACE_MATERIALS.find(f => f.id === material) ?? SURFACE_MATERIALS[0];
  const style = family.styles.find(style => style.id === styleId);
  const preference = surfaceTexturePreference({texture},library.preferences);
  const unknown = !texture && face.hasTexture;
  const name = unknown ? (original === undefined ? "正在识别原始纹理…" : "原始纹理未匹配到饰面库")
    : texture && texture !== "none" ? preference?.name ?? item?.name ?? style?.label ?? "纹理不可用" : "纯色";
  const finish = {material:family.id, texture:texture ?? "none"};
  if (saved.color) finish.color = saved.color;
  else if (!unknown && finish.texture === "none") finish.color = face.color ?? "#ffffff";
  const available = !unknown && (finish.texture === "none" || !!item || !!style);
  return {finish, family, name, available};
}

function sameFinish(a, b) {
  return a?.material === b?.material && a?.texture === b?.texture && a?.color === b?.color;
}

function changedProject(project, keys, transform) {
  const original = project.surfaceFinishes ?? {};
  let next = original;
  for (const key of keys) {
    const previous = original[key];
    const value = transform(previous ?? {}, key);
    if (sameFinish(previous, value)) continue;
    if (next === original) next = {...original};
    if (value) next[key] = value;
    else delete next[key];
  }
  return next === original ? project : {...project, surfaceFinishes: next};
}

export function useSurfaceEditor({active, floorId, project, commit, blocked}) {
  const [inventory, setInventory] = React.useState([]);
  const [target, setTarget] = React.useState(null);
  const [brush, setBrush] = React.useState(null);
  const paintSteps = React.useRef(new WeakSet());
  const faces = React.useMemo(() => inventory.filter(face => face.floorId === floorId), [inventory, floorId]);
  const selected = faces.find(face => face.key === target) ?? faces[0];
  const parts = React.useMemo(() => {
    const result = new Map();
    for (const face of faces) {
      const key = partKey(face);
      if (!result.has(key)) result.set(key, []);
      result.get(key).push(face);
    }
    return result;
  }, [faces]);

  React.useEffect(() => {
    setTarget(null);
    setBrush(null);
    if (!active) setInventory([]);
  }, [active, floorId]);

  React.useEffect(() => {
    if (!active || !brush) return;
    function stop(event) {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      event.preventDefault();
      setBrush(null);
    }
    window.addEventListener("keydown", stop, true);
    return () => window.removeEventListener("keydown", stop, true);
  }, [active, brush]);

  function paint(targets, finish) {
    if (blocked || !finish) return;
    const keys = targets.filter(face => !sameFinish(project.surfaceFinishes?.[face.key], finish)).map(face => face.key);
    if (!keys.length) return;
    commit(current => {
      const next = changedProject(current, keys, () => ({...finish}));
      if (next !== current) paintSteps.current.add(next);
      return next;
    });
  }
  function pick(face) {
    if (!face || face.floorId !== floorId) return;
    setTarget(face.key);
    if (brush) {
      const targets = brush.mode === "part" ? parts.get(partKey(face)) : [face];
      if (targets) paint(targets, brush.finish);
    }
  }
  function edit(transform) {
    if (!selected || blocked) return;
    setBrush(null);
    commit(current => changedProject(current, [selected.key], transform));
  }
  const bridge = active ? {onFaces: setInventory, onPick: pick} : undefined;
  return {bridge, selected, parts, pick, edit, brush, setBrush, selectPart: face => setTarget(face.key),
    canUndoPaint: paintSteps.current.has(project), fill(finish) {
      if (selected) paint(parts.get(partKey(selected)), brush?.finish ?? finish);
    }};
}

function PatternPreview({material, styleId, tint}) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    const sample = surfacePatternTile(material, styleId);
    if (sample) {
      const ctx = ref.current.getContext("2d");
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(sample.canvas, 0, 0, 120, 48);
      if (tint) {ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = tint; ctx.fillRect(0,0,120,48);}
    }
  }, [material,styleId,tint]);
  return <canvas ref={ref} aria-hidden="true" width={120} height={48}/>;
}

export function SurfaceTexturePreview({item, preference, onLoad}) {
  return <span className="surface-texture-preview" style={{"--surface-texture-tint":preference?.tint ?? "#ffffff"}}>
    <img alt="" src={item.imageUrl ?? textureImageUrl(item.id)} onLoad={onLoad}/>
  </span>;
}

export function SurfaceIcon({size=18}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m3 7 9-5 9 5-9 5-9-5Zm0 0v10l9 5 9-5V7M12 12v10"/></svg>;
}

function BrushPreview({finish, library}) {
  const {family,name} = describeFinish({},finish,null,library);
  const ref = React.useRef(null);
  const {texture,color} = finish;
  const preference = surfaceTexturePreference(finish,library.preferences);
  const tint = multiplyTextureColor(color ?? "#ffffff",preference?.tint);
  const [unavailable, setUnavailable] = React.useState(false);
  React.useEffect(() => {
    const canvas = ref.current, ctx = canvas.getContext("2d");
    const {width:w, height:h} = canvas;
    ctx.clearRect(0,0,w,h);
    setUnavailable(false);
    if (texture === "none") {
      ctx.fillStyle = tint;
      ctx.fillRect(0,0,w,h);
      return;
    }
    function draw(image, grayscale) {
      ctx.drawImage(image,0,0,w,h);
      if (!grayscale && tint === "#ffffff") return;
      const pixels = ctx.getImageData(0,0,w,h), data = pixels.data;
      const linear = v => v <= 10 ? v/3294.6 : ((v/255+.055)/1.055)**2.4;
      const srgb = v => 255*(v <= .0031308 ? 12.92*v : 1.055*v**(1/2.4)-.055);
      const rgb = [1,3,5].map(i=>linear(parseInt(tint.slice(i,i+2),16)));
      for (let i=0;i<data.length;i+=4) {
        const l = grayscale && (.2126*linear(data[i])+.7152*linear(data[i+1])+.0722*linear(data[i+2]));
        for(let c=0;c<3;c++) data[i+c]=srgb(rgb[c]*(grayscale ? l : linear(data[i+c])));
      }
      ctx.putImageData(pixels,0,0);
    }
    if (texture.includes("/")) {
      const tile = surfacePatternTile(...texture.split("/"));
      if (tile) draw(color && tile.tintCanvas || tile.canvas,!!color && !tile.tintCanvas);
      else setUnavailable(true);
      return;
    }
    const image = new Image();
    image.onload = () => draw(image,!!color);
    image.onerror = () => setUnavailable(true);
    image.src = textureImageUrl(texture);
    return () => {image.onload=image.onerror=null;};
  }, [texture,tint,color]);
  return <div className="surface-brush" role="status">
    <canvas ref={ref} width={152} height={104} aria-label={name+"预览"}/>
    <div><small>已取饰面 · {family.label}</small>
      <strong>{name}</strong>
      <small>{unavailable ? "预览加载失败" : color || preference?.tint ? tint.toUpperCase() : "纹理原色"}</small>
    </div>
  </div>;
}

export default function SurfaceFinishesPanel({editor, values, library, blocked, onUndo}) {
  const {selected, parts, brush} = editor;
  const saved = values?.[selected?.key] ?? {};
  const map = (!saved.texture || saved.texture === "none") ? selected?.modelMap : null;
  const original = useModelTexture(map, library.textures);
  const grid = React.useRef(null);
  React.useEffect(() => {
    const node = grid.current?.querySelector('[aria-pressed="true"]');
    if (!node) return;
    const area = grid.current.getBoundingClientRect(), box = node.getBoundingClientRect();
    if (box.top < area.top) grid.current.scrollTop += box.top-area.top;
    else if (box.bottom > area.bottom) grid.current.scrollTop += box.bottom-area.bottom;
  }, [selected?.key, original, saved.texture, library.textures]);
  const [,refreshColors] = React.useReducer(count => count + 1, 0);
  if (!selected) return <p className="surface-empty" role="status">当前楼层暂无可编辑的表面。</p>;
  const {finish, family, name, available} = describeFinish(selected,saved,original,library);
  const local = library.textures.filter(item => normalizeSurfaceMaterial(item.material) === family.id && !library.preferences?.[item.id]?.hidden);
  const color = faceColor(selected, values);
  const currentPart = partKey(selected);
  const partFaces = parts.get(currentPart);
  const title = face => [face.objectLabel, face.partLabel].filter((v,i,all) => v && all.indexOf(v) === i).join(" · ");
  const canPaint = !!brush || available;
  function toggleBrush(mode) {
    if (canPaint) editor.setBrush(brush?.mode === mode ? null : {finish:brush?.finish ?? finish, mode});
  }
  function changeColor(next) {
    editor.edit(old => {
      const {color: previousColor, ...base} = old;
      if (next) return {...base,color:next};
      return Object.keys(base).length ? base : null;
    });
  }
  function chooseTexture(texture) {
    editor.edit(() => ({material:family.id, texture}));
  }
  function recordColor(item,img) {
    if (localColors.has(item.id)) return;
    const tiny = document.createElement("canvas");
    tiny.width = tiny.height = 1;
    const ctx = tiny.getContext("2d");
    ctx.drawImage(img,0,0,1,1);
    const [r,g,b] = ctx.getImageData(0,0,1,1).data;
    localColors.set(item.id, "#" + [r,g,b].map(v => v.toString(16).padStart(2,"0")).join(""));
    refreshColors();
  }
  return <div className="resource-panel-content surface-finishes">
    <strong className="surface-target">{title(selected)} · {selected.faceLabel}</strong>
    <fieldset disabled={blocked}>
      <label>表面材质<select value={family.id}
        onChange={event => {const material = event.target.value; editor.edit(() => ({material,texture:"none",color}));}}>
        {SURFACE_MATERIALS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <span>纹理样式</span>
      <div className="surface-patterns" ref={grid}>
        {family.styles.map(style => {
          const preference = library.preferences?.[surfaceBuiltinTextureKey(family.id, style.id)];
          if (preference?.hidden) return null;
          const key = family.id + "/" + style.id;
          return <button type="button" key={key} aria-pressed={finish.texture === key} onClick={() => chooseTexture(key)}>
            <PatternPreview material={family.id} styleId={style.id} tint={preference?.tint}/>{preference?.name ?? style.label}
          </button>;
        })}
        {local.map(item => <button type="button" key={item.id} aria-pressed={finish.texture === item.id} onClick={() => chooseTexture(item.id)}>
          <SurfaceTexturePreview item={item} preference={library.preferences?.[item.id]} onLoad={event => recordColor(item,event.currentTarget)}/>
          {library.preferences?.[item.id]?.name ?? item.name}
        </button>)}
      </div>
      <div className="surface-row">
        <small>{name}{original && saved.texture === "none" ? " · 原纹理为"+(library.preferences?.[original.id]?.name ?? original.name) : ""}</small>
        {original && saved.texture === "none"
          ? <button type="button" onClick={() => editor.edit(() => null)}>恢复原纹理</button>
          : <button type="button" disabled={saved.texture==="none"} onClick={() => editor.edit(old => ({...old,texture:"none",color}))}>清除纹理</button>}
      </div>
      {brush ? <BrushPreview finish={brush.finish} library={library}/> :
        <div className="surface-row">
          <label className="surface-row">饰面颜色<input type="color" value={color}
            onChange={event => changeColor(event.target.value)}/></label>
          {saved.color && saved.texture!=="none" && <button type="button" onClick={() => changeColor(null)}>恢复原色</button>}
        </div>}
      <div className="surface-actions">
        <button type="button" disabled={!canPaint} aria-pressed={brush?.mode === "face"} onClick={() => toggleBrush("face")}>
          {brush?.mode === "face" ? "完成逐面连涂" : "取饰面并连涂"}</button>
        <button type="button" disabled={!canPaint} aria-pressed={brush?.mode === "part"} onClick={() => toggleBrush("part")}>
          {brush?.mode === "part" ? "结束连续涂满" : "连续涂满部件"}</button>
        <button type="button" disabled={!canPaint} onClick={() => editor.fill(finish)}>涂满所选部件</button>
        {editor.canUndoPaint && <button type="button" onClick={onUndo}>撤销上次涂刷</button>}
        <button type="button" disabled={!values?.[selected.key]} onClick={() => editor.edit(() => null)}>恢复此面</button>
      </div>
      {brush && <small>{brush.mode === "part" ? "点任一面即可涂满该部件。" : "点击场景表面或下方的面名涂刷。"}按 Esc 退出。</small>}
      {!canPaint && original !== undefined && <small>请先从饰面库选择纹理，再取饰面。</small>}
    </fieldset>
    <details><summary>按部件选面</summary>
      <label>目标部件<select value={currentPart} onChange={event => {
        const next = parts.get(event.target.value);
        editor.selectPart(next.find(face => face.faceId === selected.faceId) ?? next[0]);
      }}>
        {Array.from(parts, ([key, faces]) => <option key={key} value={key}>{title(faces[0])}</option>)}
      </select></label>
      <div className="surface-sides" aria-label="部件表面">{partFaces.map(face =>
        <button type="button" key={face.key} aria-pressed={face.key === selected.key} onClick={() => editor.pick(face)}>
          <i style={{backgroundColor:faceColor(face,values)}}/>{face.faceLabel}</button>)}</div>
      <small>可选择背面、底面和被遮挡的表面。</small>
    </details>
  </div>;
}
