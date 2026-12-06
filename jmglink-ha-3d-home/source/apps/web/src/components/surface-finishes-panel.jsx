import {surfaceBuiltinTextureKey, normalizeSurfaceMaterial} from "../../../../packages/schema/src/surface-materials.js";
import {a as React} from "../vendor/react.js";
import {SURFACE_MATERIALS, surfacePatternTile} from "../domain/surface-patterns.js";
import {textureImageUrl} from "../domain/editor-textures.js";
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

function withColor(finish, color) {
  const texture = finish.texture;
  const base = texture?.includes("/") ? surfacePatternTile(...texture.split("/"))?.base : localColors.get(texture);
  if (base !== color) return {...finish, color};
  const {color: previousColor, ...originalPalette} = finish;
  return originalPalette;
}

function changedProject(project, keys, transform) {
  const original = project.surfaceFinishes ?? {};
  let next = original;
  for (const key of keys) {
    const previous = original[key];
    const value = transform(previous ?? {}, key);
    if (["material","texture","color"].every(prop => previous?.[prop] === value?.[prop])) continue;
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

  function paint(targets, color) {
    if (blocked || !color) return;
    const keys = targets.filter(face => faceColor(face, project.surfaceFinishes) !== color).map(face => face.key);
    if (!keys.length) return;
    commit(current => {
      const next = changedProject(current, keys, old => withColor(old, color));
      if (next !== current) paintSteps.current.add(next);
      return next;
    });
  }
  function pick(face) {
    if (!face || face.floorId !== floorId) return;
    setTarget(face.key);
    if (brush) {
      const targets = brush.mode === "part" ? parts.get(partKey(face)) : [face];
      if (targets) paint(targets, brush.color);
    }
  }
  function edit(transform) {
    if (!selected || blocked) return;
    setBrush(null);
    commit(current => changedProject(current, [selected.key], transform));
  }
  const bridge = active ? {onFaces: setInventory, onPick: pick} : undefined;
  return {bridge, selected, parts, pick, edit, brush, setBrush, selectPart: face => setTarget(face.key),
    canUndoPaint: paintSteps.current.has(project), fill() {
      if (selected) paint(parts.get(partKey(selected)), brush?.color ?? faceColor(selected,project.surfaceFinishes));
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

export default function SurfaceFinishesPanel({editor, values, library, blocked, onUndo}) {
  const {selected, parts, brush} = editor;
  const [,refreshColors] = React.useReducer(count => count + 1, 0);
  if (!selected) return <p className="surface-empty" role="status">当前楼层暂无可编辑的表面。</p>;
  const finish = values?.[selected.key] ?? {};
  const family = SURFACE_MATERIALS.find(family => family.id === normalizeSurfaceMaterial(finish.material ?? selected.material)) ?? SURFACE_MATERIALS[0];
  const local = library.textures.filter(item => normalizeSurfaceMaterial(item.material) === family.id && !library.preferences?.[item.id]?.hidden);
  const color = faceColor(selected, values);
  const currentPart = partKey(selected);
  const partFaces = parts.get(currentPart);
  const title = face => [face.objectLabel, face.partLabel].filter((v,i,all) => v && all.indexOf(v) === i).join(" · ");
  function toggleBrush(mode) {
    editor.setBrush(brush?.mode === mode ? null : {mode, color:brush?.color ?? color});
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
      <div className="surface-patterns">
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
        <small>{family.styles.find(style => family.id+"/"+style.id === finish.texture)?.label ??
          local.find(item => item.id === finish.texture)?.name ?? (finish.texture === "none" ? "无纹理" : finish.texture ? "已选纹理" : selected.hasTexture ? "原始纹理" : "无纹理")}</small>
        <button type="button" onClick={() => editor.edit(old => ({...old,texture:"none",color}))}>清除纹理</button>
      </div>
      <label className="surface-row">{brush ? "画笔颜色" : "饰面颜色"}<input type="color" value={brush?.color ?? color}
        onChange={event => {
          const next = event.target.value;
          if (brush) editor.setBrush({...brush, color:next});
          else editor.edit(old => withColor(old,next));
        }}/></label>
      <div className="surface-actions">
        <button type="button" aria-pressed={brush?.mode === "face"} onClick={() => toggleBrush("face")}>
          {brush?.mode === "face" ? "完成逐面连涂" : "取色并连涂"}</button>
        <button type="button" aria-pressed={brush?.mode === "part"} onClick={() => toggleBrush("part")}>
          {brush?.mode === "part" ? "结束连续涂满" : "连续涂满部件"}</button>
        <button type="button" onClick={editor.fill}>涂满所选部件</button>
        {editor.canUndoPaint && <button type="button" onClick={onUndo}>撤销上次填色</button>}
        <button type="button" disabled={!values?.[selected.key]} onClick={() => editor.edit(() => null)}>恢复此面</button>
      </div>
      {brush && <p role="status">画笔 {brush.color.toUpperCase()} · {brush.mode === "part" ? "点任一面即可涂满该部件，再点下一件继续。" : "点击场景表面或下方的面名填色。"}Esc 退出。</p>}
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
