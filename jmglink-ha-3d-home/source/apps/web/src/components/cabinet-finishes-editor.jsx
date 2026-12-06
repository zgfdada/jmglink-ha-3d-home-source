import {a as React} from "../vendor/react.js";
import {
  CABINET_FINISH_MATERIALS, CABINET_FINISH_STYLES, getCabinetFinishStyle, normalizeCabinetFinishes,
} from "../../../../packages/schema/src/cabinet-finishes.js";
import "../styles/cabinet-finishes.css";
import {textureImageUrl} from "../domain/editor-textures.js";
import {builtinTextureKey, cabinetTexturePreference, multiplyTextureColor, tintedCabinetPart} from "../../../../packages/schema/src/texture-preferences.js";

const parts = [{id: "body", label: "柜体"}, {id: "doors", label: "柜门"}];
const legacyMotifs = {matte: "slab", wood: "oak", lacquer: "satin", metal: "brushed-metal"};

export function CabinetPlanTexture({id, finish}) {
  const href = textureImageUrl(finish?.textureId);
  if (!href) return null;
  return <pattern id={id} patternUnits="userSpaceOnUse" width="0.6" height="0.6" style={{isolation: "isolate"}}>
    <rect width="0.6" height="0.6" fill={finish.color ?? "#ffffff"} />
    <image href={href} width="0.6" height="0.6" preserveAspectRatio="xMidYMid slice"
      style={{mixBlendMode: "multiply"}} />
  </pattern>;
}

function FinishSample({motif, color, imageUrl}) {
  if (imageUrl) return <span aria-hidden="true" className="cabinet-finish-sample cabinet-image-sample"
    style={{backgroundImage: `url(${JSON.stringify(imageUrl)})`, backgroundColor: color ?? "#ffffff"}} />;
  return <span aria-hidden="true" className="cabinet-finish-sample" data-motif={motif ?? (color ? "slab" : "inherited")}
    style={color ? {"--cabinet-sample-color": color} : undefined} />;
}

function StylePicker({part, current, style, onSelect, onTexture, library}) {
  const local = library?.textures.filter(item => ["cabinet_texture", "surface_texture"].includes(item.kind)) ?? [];
  const selected = local.find(item => item.id === current?.textureId);
  const preferences = library?.preferences ?? {};
  const currentPref = cabinetTexturePreference(current, preferences);
  const legacy = !style && !current?.textureId && CABINET_FINISH_MATERIALS.find(item => item.id === current?.material);
  const label = currentPref?.name ?? selected?.name ?? (current?.textureId ? "本地纹理" : style?.label ?? (legacy ? `原有${legacy.label}` : "跟随场景"));
  return <details className="cabinet-style-picker">
    <summary aria-label={`${part}饰面风格：${label}`}>
      <FinishSample imageUrl={selected?.imageUrl ?? textureImageUrl(current?.textureId)} motif={style?.motif ?? legacyMotifs[legacy?.id]}
        color={tintedCabinetPart(current, preferences)?.color ?? style?.color} />
      <span className="cabinet-style-current"><small>饰面风格</small><strong>{label}</strong></span>
      <span className="cabinet-style-chevron" aria-hidden="true">⌄</span>
    </summary>
    <div className="cabinet-style-options" role="group" aria-label={`${part}风格选项`}>
      <button type="button" aria-label={`${part}风格：跟随场景`} aria-pressed={!style && !legacy && !current?.textureId}
        onClick={() => { if (style || legacy || current?.textureId) onSelect(undefined); }}>
        <FinishSample /><span>跟随场景</span>
      </button>
      {CABINET_FINISH_STYLES.map(option => {
        const pref = preferences[builtinTextureKey("cabinet_texture", option.material, option.id)];
        if (pref?.hidden) return null;
        const name = pref?.name ?? option.label;
        return <button key={option.id} type="button"
          aria-label={`${part}风格：${name}`} aria-pressed={current?.style === option.id}
          onClick={() => { if (current?.style !== option.id) onSelect(option.id); }}>
          <FinishSample motif={option.motif} color={multiplyTextureColor(option.color, pref?.tint)} /><span>{name}</span>
        </button>;
      })}
    </div>
    {library && <>
      <p className="cabinet-style-reference">本地纹理</p>
      <div className="cabinet-style-options" role="group" aria-label={`${part}本地纹理`}>
        {local.map(item => <button type="button" key={item.id} aria-label={`${part}纹理：${preferences[item.id]?.name ?? item.name}`}
          aria-pressed={current?.textureId === item.id} onClick={() => { if (current?.textureId !== item.id) onTexture(item); }}>
          <FinishSample imageUrl={item.imageUrl ?? textureImageUrl(item.id)} color={preferences[item.id]?.tint} /><span>{preferences[item.id]?.name ?? item.name}</span>
        </button>)}
      </div>
      {library.status === "error" ? <p className="cabinet-style-reference" role="status">本地纹理库加载失败</p>
        : library.status === "ready" && current?.textureId && !selected
          ? <p className="cabinet-style-reference" role="status">当前纹理未安装，可在柜体与柜门纹理库重新导入。</p>
          : library.status === "ready" && !local.length && <p className="cabinet-style-reference">导入柜面纹理后，即可在这里选用。</p>}
    </>}
    {style?.ref && style.url && <p className="cabinet-style-reference">
      参考款式 <a href={style.url} target="_blank" rel="noopener noreferrer">{style.ref} ↗</a>
    </p>}
  </details>;
}

export default function CabinetFinishesEditor({value, onChange, readOnly, library}) {
  function setPart(id, patch) {
    if (readOnly) return;
    onChange(normalizeCabinetFinishes({...value, [id]: {...value?.[id], ...patch}}));
  }
  return <section className="property-section cabinet-finishes-editor" aria-label="柜体与柜门饰面">
    <h3>柜体与柜门饰面</h3>
    {parts.map(({id, label}) => {
      const current = value?.[id];
      const style = getCabinetFinishStyle(current);
      const shownColor = current?.color ?? style?.color;
      return <fieldset key={id} disabled={readOnly || library?.status === "loading"}>
        <legend>{label}</legend>
        <StylePicker part={label} current={current} style={style} library={library}
          onTexture={texture => setPart(id, {textureId: texture.id, material: texture.material, style: undefined})}
          onSelect={next => setPart(id, {style: next, material: undefined, textureId: undefined})} />
        <div className="cabinet-finish-color-row">
          <label>
            <span>颜色</span>
            <span className="cabinet-finish-picker">
              <span className="cabinet-finish-chip" data-inherited={!shownColor} style={{backgroundColor: shownColor}}>
                <input aria-label={`${label}颜色`} type="color" key={shownColor ?? "default"}
                  defaultValue={shownColor ?? "#c8b49b"}
                  ref={input => {
                    // Commit the native picker selection once, when its colour is accepted.
                    if (input) input.onchange = event => setPart(id, {color: event.target.value});
                  }} />
              </span>
              <span>{current?.color?.toUpperCase() ?? (current?.textureId ? "纹理原色" : style ? "款式原色" : "默认色")}</span>
            </span>
          </label>
          {current?.color && <button type="button" aria-label={`恢复${label}默认色`}
            onClick={() => setPart(id, {color: undefined})}>恢复默认色</button>}
        </div>
      </fieldset>;
    })}
  </section>;
}
