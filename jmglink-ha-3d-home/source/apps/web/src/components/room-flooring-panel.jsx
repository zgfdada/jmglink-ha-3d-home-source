import {a as React} from "../vendor/react.js";
import {FLOOR_MATERIALS, FLOOR_STYLES, MIN_FLOOR_TILE_CM, MAX_FLOOR_TILE_CM} from "../../../../packages/schema/src/room-flooring.js";
import {floorPatternTile} from "../domain/room-flooring-texture.js";
import "../styles/room-flooring.css";

const sizes = {
  wood: [[90, 15], [120, 20], [150, 22]],
  ceramic: [[30, 30], [60, 60], [80, 80]],
  stone: [[60, 60], [90, 60], [120, 60]],
  terrazzo: [[30, 30], [60, 60], [90, 90]],
};

export function RoomFlooringIcon({size = 20}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="1.5" />
    <path d="M3 12h18M10 4v8m5 0v8" />
  </svg>;
}

function Swatch({finish}) {
  const tile = floorPatternTile(finish);
  return <span aria-hidden="true" className="room-flooring-swatch"
    style={tile?.url ? {backgroundImage: `url("${tile.url}")`} : undefined} />;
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

export default function RoomFlooringPanel({rooms, room, onRoom, onChange, readOnly}) {
  if (!room) return <p className="resource-panel-content room-flooring-empty">画出闭合的墙体后，即可为房间铺设地砖。</p>;
  const finish = room.floorFinish;
  const material = FLOOR_MATERIALS.find(item => item.id === finish?.material);
  const styleId = finish?.style ?? "natural";
  const sampleMaterial = material ?? FLOOR_MATERIALS[0];
  function chooseMaterial(next) {
    if (next.id === material?.id) return;
    const useDefaultSize = !material ||
      (finish.lengthCm === material.lengthCm && finish.widthCm === material.widthCm);
    onChange({material: next.id, style: styleId,
      lengthCm: useDefaultSize ? next.lengthCm : finish.lengthCm,
      widthCm: useDefaultSize ? next.widthCm : finish.widthCm});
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
        {FLOOR_MATERIALS.map(item => <button key={item.id} type="button" aria-pressed={item.id === material?.id}
          onClick={() => chooseMaterial(item)}>
          <Swatch finish={{material: item.id, style: styleId, lengthCm: item.lengthCm, widthCm: item.widthCm}} />
          <strong>{item.label}</strong>
        </button>)}
      </div>
    </fieldset>
    {!material && <p className="room-flooring-original">当前使用原地面。选择质地开始铺装。</p>}
    <fieldset disabled={readOnly || !material}>
      <legend>风格</legend>
      <div className="room-flooring-styles">
        {FLOOR_STYLES.map(style => <button key={style.id} type="button" aria-pressed={!!material && style.id === styleId}
          onClick={() => { if (style.id !== styleId) onChange({...finish, style: style.id}); }}>
          <Swatch finish={{...sampleMaterial, material: sampleMaterial.id, style: style.id}} />{style.label}
        </button>)}
      </div>
    </fieldset>
    <fieldset disabled={readOnly || !material}>
      <legend>单块尺寸</legend>
      {material && <div className="room-flooring-sizes">
        {sizes[material.id].map(([lengthCm,widthCm]) => {
          const active = finish.lengthCm === lengthCm && finish.widthCm === widthCm;
          return <button key={lengthCm} type="button" aria-pressed={active}
            onClick={() => { if (!active) onChange({...finish,lengthCm,widthCm}); }}>{lengthCm} × {widthCm}</button>;
        })}
      </div>}
      <div className="room-flooring-dimensions" key={room.id}>
        <SizeField label="长度" value={finish?.lengthCm} onCommit={lengthCm => onChange({...finish,lengthCm})} />
        <SizeField label="宽度" value={finish?.widthCm} onCommit={widthCm => onChange({...finish,widthCm})} />
      </div>
    </fieldset>
    {material && <button type="button" disabled={readOnly} className="room-flooring-reset" onClick={() => onChange(undefined)}>恢复原地面</button>}
  </div>;
}
