import {a as React} from "../vendor/react.js";
import {
  FLOOR_MATERIALS, FLOOR_PATTERNS, MIN_FLOOR_TILE_CM, MAX_FLOOR_TILE_CM,
  normalizeFloorFinish, switchFloorMaterial, updateFloorFinish,
} from "../../../../packages/schema/src/room-flooring.js";
import {floorPatternTile} from "../domain/room-flooring-texture.js";
import {textureImageUrl, useLocalTextureImage} from "../domain/editor-textures.js";
import {builtinTextureKey, floorTexturePreference} from "../../../../packages/schema/src/texture-preferences.js";
import "../styles/room-flooring.css";

const patternSketch = {
  straight: "M0 8h48M0 16h48M8 0v24M24 0v24M40 0v24",
  staggered: "M0 8h48M0 16h48M8 0v8m16-8v8m16-8v8M0 8v8m16-8v8m16-8v8m16-8v8M8 16v8m16-8v8m16-8v8",
  chevron: "M0 0v24M16 0v24M32 0v24M48 0v24M-16 0 0 12 16 0 32 12 48 0m-64 8L0 20 16 8l16 12L48 8m-64 8L0 28l16-12 16 12 16-12M0 4 16-8 32 4 48-8",
};

// A diagonal band of horizontal boards interlocks with the next band of vertical boards.
function herringboneSketch() {
  const boards = [];
  for (let row = -4; row < 9; row++) {
    for (let col = -3; col < 12; col++) {
      const band = ((row + col) % 4 + 4) % 4;
      if (band === 0) boards.push(`M${col * 6} ${row * 6}h12v6h-12z`);
      if (band === 2) boards.push(`M${col * 6} ${row * 6}h6v12h-6z`);
    }
  }
  return boards.join("");
}
patternSketch.herringbone = herringboneSketch();

export function RoomFlooringIcon({size = 20}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="1.5" />
    <path d="M3 12h18M10 4v8m5 0v8" />
  </svg>;
}

export function RoomFloorPattern({id, tile}) {
  if (!tile) return null;
  return <pattern id={id} patternUnits="userSpaceOnUse" width={tile.widthM} height={tile.heightM}
    patternTransform={tile.rotationDeg ? `rotate(${tile.rotationDeg})` : undefined}>
    <image href={tile.url} width={tile.widthM} height={tile.heightM} preserveAspectRatio="none" />
  </pattern>;
}

export function LibraryRoomFloorPattern({id, finish, tint}) {
  const image = useLocalTextureImage(finish.textureId);
  return <RoomFloorPattern id={id} tile={floorPatternTile(finish, image, tint)} />;
}

function Swatch({finish, color, tint}) {
  const tile = floorPatternTile(finish, undefined, tint);
  return <span aria-hidden="true" className="room-flooring-swatch"
    style={{backgroundColor: color, backgroundImage: tile?.url ? `url("${tile.url}")` : undefined}} />;
}

function ImageSwatch({url, tint}) {
  return <span aria-hidden="true" className="room-flooring-swatch" style={{backgroundImage: `url(${JSON.stringify(url)})`,
    backgroundColor: tint ?? "#ffffff", backgroundBlendMode: "multiply", backgroundSize: "cover"}} />;
}

function visibleMaterialFinish(finish, material, library) {
  const next = switchFloorMaterial(finish, material.id);
  if (!floorTexturePreference(next, library?.preferences)?.hidden) return next;
  const first = material.styles.find(style => !library.preferences[builtinTextureKey("floor_texture", material.id, style.id)]?.hidden);
  if (first) return updateFloorFinish(next, {style: first.id, textureId: undefined});
  const local = library.textures.find(item => ["floor_texture", "surface_texture"].includes(item.kind) && item.material === material.id);
  if (local) return updateFloorFinish(next, {textureId: local.id});
}

function StyleOptions({styles, finish, selected, onSelect, preferences}) {
  return <div className="room-flooring-styles">{styles.map(style => {
    const preference = preferences?.[builtinTextureKey("floor_texture", finish.material, style.id)];
    return <button key={style.id} type="button" aria-pressed={selected === style.id}
      onClick={() => { if (selected !== style.id) onSelect({style: style.id}); }}>
      <Swatch finish={{...finish, style: style.id, textureId: undefined}} color={style.color} tint={preference?.tint} />
      <span>{preference?.name ?? style.label}</span>
    </button>;
  })}</div>;
}

function SizeField({label, value, onCommit}) {
  return <label className="room-flooring-dimension">
    <span>{label}</span>
    <span className="room-flooring-number">
      <input key={value} aria-label={`单块${label}（厘米）`} type="number" inputMode="decimal"
        min={MIN_FLOOR_TILE_CM} max={MAX_FLOOR_TILE_CM} step="any" defaultValue={value ?? ""}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
        onBlur={event => {
          const input = event.currentTarget;
          const next = input.valueAsNumber;
          if (!Number.isFinite(next)) { input.value = value ?? ""; return; }
          const bounded = Math.max(MIN_FLOOR_TILE_CM, Math.min(MAX_FLOOR_TILE_CM, next));
          input.value = bounded;
          if (bounded !== value) onCommit(bounded);
        }} />
      <span>cm</span>
    </span>
  </label>;
}

function DirectionArrow({angle}) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
    <path d="M2 8h11m-5-5 5 5-5 5" transform={`rotate(${angle} 8 8)`}
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function DirectionField({finish, readOnly, onChange}) {
  const value = finish?.rotationDeg;
  function commit(angle) {
    if (!finish || readOnly || !Number.isFinite(angle)) return value ?? "";
    const next = updateFloorFinish(finish, {rotationDeg: angle});
    if (next.rotationDeg !== value) onChange(next);
    return next.rotationDeg;
  }
  return <fieldset disabled={readOnly || !finish}>
    <legend>铺装方向</legend>
    <div className="room-flooring-directions">
      {[0, 90, 180, 270].map(angle => <button key={angle} type="button"
        aria-pressed={value === angle} onClick={() => commit(angle)}>
        <DirectionArrow angle={angle} />{angle}°
      </button>)}
    </div>
    <div className="room-flooring-angle-row">
      <label className="room-flooring-angle">
        <span>自定义角度</span>
        <span className="room-flooring-number">
          {value != null && <DirectionArrow angle={value} />}
          <input key={value} type="number" inputMode="decimal" step="1" defaultValue={value ?? ""}
            aria-label="自定义铺装角度"
            onKeyDown={event => {
              if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
            }}
            onBlur={event => {
              const input = event.currentTarget;
              input.value = commit(input.valueAsNumber);
            }} />
          <span>°</span>
        </span>
      </label>
      <small>户型图向右为 0°，顺时针旋转</small>
    </div>
  </fieldset>;
}

function WholeHouseAction({finish, onApply, disabled}) {
  if (disabled || !onApply) return <button type="button" disabled>全屋通铺</button>;
  function close(event) {
    event.currentTarget.closest("details").open = false;
  }
  return <details className="room-flooring-whole-house">
    <summary>全屋通铺</summary>
    <div className="room-flooring-confirm">
      <p>将当前铺装应用到所有楼层的每个房间，覆盖已有铺装。</p>
      <button type="button" onClick={close}>取消</button>
      <button type="button" className="room-flooring-apply" onClick={event => {
        close(event);
        onApply(finish);
      }}>确认通铺</button>
    </div>
  </details>;
}

export default function RoomFlooringPanel({rooms, room, onRoom, onChange, onApplyWholeHouse, readOnly, library}) {
  if (!room) return <p className="resource-panel-content room-flooring-empty">画出闭合的墙体后，即可为房间铺设地砖。</p>;
  const finish = normalizeFloorFinish(room.floorFinish);
  const material = FLOOR_MATERIALS.find(item => item.id === finish?.material);
  const sampleMaterial = material ?? FLOOR_MATERIALS[0];
  const sample = finish ?? switchFloorMaterial(undefined, sampleMaterial.id);
  const preferences = library?.preferences;
  const visibleStyles = sampleMaterial.styles.filter(style => !preferences?.[builtinTextureKey("floor_texture", sampleMaterial.id, style.id)]?.hidden);
  const baseStyles = visibleStyles.filter(style => !style.ref);
  const seriesStyles = material ? visibleStyles.filter(style => style.ref) : [];
  const selectedStyle = !finish?.textureId && material?.styles.find(style => style.id === finish.style);
  const local = library?.textures.filter(item => ["floor_texture", "surface_texture"].includes(item.kind) && item.material === material?.id) ?? [];
  const collection = material?.collection;
  function update(patch) {
    onChange(updateFloorFinish(finish, patch));
  }
  return <div className="resource-panel-content room-flooring-panel">
    <label className="room-flooring-room">
      <span>当前房间</span>
      <select aria-label="铺装房间" value={room.id} onChange={event => onRoom(event.target.value)}>
        {rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <fieldset disabled={readOnly}>
      <legend>质地</legend>
      <div className="room-flooring-materials">
        {FLOOR_MATERIALS.map(item => {
          const materialSample = visibleMaterialFinish(finish, item, library);
          const tint = floorTexturePreference(materialSample, preferences)?.tint;
          const color = item.styles.find(style => style.id === materialSample?.style)?.color;
          return <button key={item.id} type="button" aria-pressed={item.id === material?.id}
            disabled={!materialSample || library?.status === "loading"} title={materialSample ? undefined : "此质地暂无可用风格，请先导入纹理"}
            onClick={() => { if (item.id !== material?.id) onChange(materialSample); }}>
            {materialSample?.textureId
              ? <ImageSwatch url={textureImageUrl(materialSample.textureId)} tint={tint} />
              : <Swatch finish={materialSample} color={color} tint={tint} />}
            <strong>{item.label}</strong>
          </button>;
        })}
      </div>
    </fieldset>
    {!material && <p className="room-flooring-original">当前使用原地面。选择质地开始铺装。</p>}
    <fieldset disabled={readOnly || !material || library?.status === "loading"}>
      <legend>风格</legend>
      {baseStyles.length > 0 && <StyleOptions styles={baseStyles} finish={sample} selected={selectedStyle?.id} preferences={preferences}
        onSelect={patch => update({...patch, textureId: undefined})} />}
      {seriesStyles.length > 0 && <>
        {collection && <div className="room-flooring-collection">
          <span>系列参考</span>
          <a href={collection.url} target="_blank" rel="noopener noreferrer">{collection.brand} · {collection.collection} ↗</a>
        </div>}
        <StyleOptions styles={seriesStyles} finish={sample} selected={selectedStyle?.id} preferences={preferences}
          onSelect={patch => update({...patch, textureId: undefined})} />
        {selectedStyle?.ref && <p className="room-flooring-reference">参考款式{' '}
          {selectedStyle.url
            ? <a href={selectedStyle.url} target="_blank" rel="noopener noreferrer">{selectedStyle.ref} ↗</a>
            : selectedStyle.ref}
        </p>}
      </>}
      {material && library && <div className="room-flooring-local">
        <p>本地纹理</p>
        <div className="room-flooring-styles">{local.map(item =>
          <button type="button" key={item.id} aria-pressed={finish.textureId === item.id}
            onClick={() => { if (finish.textureId !== item.id) update({textureId: item.id}); }}>
            <ImageSwatch url={item.imageUrl ?? textureImageUrl(item.id)} tint={preferences?.[item.id]?.tint} />
            <span>{preferences?.[item.id]?.name ?? item.name}</span>
          </button>)}</div>
        {library.status === "error" ? <small role="status">本地纹理库加载失败</small>
          : library.status === "ready" && finish.textureId && !local.some(item => item.id === finish.textureId)
            ? <small role="status">当前纹理未安装，可在地砖纹理库重新导入。</small>
            : library.status === "ready" && !local.length && <small>在地砖纹理库导入此质地的图片后，即可在这里选用。</small>}
      </div>}
    </fieldset>
    {!material?.continuous && <>
      <fieldset disabled={readOnly || !material}>
        <legend>铺法</legend>
        <div className="room-flooring-patterns">
          {FLOOR_PATTERNS.map(pattern => <button key={pattern.id} type="button" aria-pressed={pattern.id === finish?.pattern}
            onClick={() => { if (pattern.id !== finish?.pattern) update({pattern: pattern.id}); }}>
            <svg aria-hidden="true" viewBox="0 0 48 24" width="48" height="24">
              <path d={patternSketch[pattern.id]} transform={pattern.id === "herringbone" ? "rotate(45 24 12)" : undefined}
                fill="none" stroke="currentColor" strokeWidth="1.25" />
            </svg>{pattern.label}
          </button>)}
        </div>
      </fieldset>
      <DirectionField key={`${room.id}:${material?.id ?? ""}`} finish={finish} readOnly={readOnly} onChange={onChange} />
      <fieldset disabled={readOnly || !material}>
        <legend>单块尺寸</legend>
        {material && <div className="room-flooring-sizes">
          {material.sizes.map(([lengthCm,widthCm]) => {
            const active = finish.lengthCm === lengthCm && finish.widthCm === widthCm;
            return <button key={`${lengthCm}x${widthCm}`} type="button" aria-pressed={active}
              onClick={() => { if (!active) update({lengthCm,widthCm}); }}>{lengthCm} × {widthCm}</button>;
          })}
        </div>}
        <div className="room-flooring-dimensions" key={room.id}>
          <SizeField label="长度" value={finish?.lengthCm} onCommit={lengthCm => update({lengthCm})} />
          <SizeField label="宽度" value={finish?.widthCm} onCommit={widthCm => update({widthCm})} />
        </div>
      </fieldset>
    </>}
    {material && <div className="room-flooring-actions">
      <WholeHouseAction key={[room.id, finish.material, finish.style, finish.textureId, finish.pattern, finish.rotationDeg, finish.lengthCm, finish.widthCm].join(":")}
        finish={finish} onApply={onApplyWholeHouse}
        disabled={readOnly || library?.status === "loading" || floorTexturePreference(finish, preferences)?.hidden} />
      <button type="button" disabled={readOnly} className="room-flooring-reset" onClick={() => onChange(undefined)}>恢复原地面</button>
    </div>}
  </div>;
}
