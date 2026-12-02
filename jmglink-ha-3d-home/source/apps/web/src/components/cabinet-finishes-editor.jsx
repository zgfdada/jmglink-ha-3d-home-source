import {a as React} from "../vendor/react.js";
import {
  CABINET_FINISH_MATERIALS, CABINET_FINISH_STYLES, getCabinetFinishStyle, normalizeCabinetFinishes,
} from "../../../../packages/schema/src/cabinet-finishes.js";
import "../styles/cabinet-finishes.css";

const parts = [{id: "body", label: "柜体"}, {id: "doors", label: "柜门"}];
const legacyMotifs = {matte: "slab", wood: "oak", lacquer: "satin", metal: "brushed-metal"};

function FinishSample({motif, color}) {
  return <span aria-hidden="true" className="cabinet-finish-sample" data-motif={motif ?? (color ? "slab" : "inherited")}
    style={color ? {"--cabinet-sample-color": color} : undefined} />;
}

function StylePicker({part, current, style, onSelect}) {
  const legacy = !style && CABINET_FINISH_MATERIALS.find(item => item.id === current?.material);
  const label = style?.label ?? (legacy ? `原有${legacy.label}` : "跟随场景");
  return <details className="cabinet-style-picker">
    <summary aria-label={`${part}饰面风格：${label}`}>
      <FinishSample motif={style?.motif ?? legacyMotifs[legacy?.id]}
        color={current?.color ?? style?.color} />
      <span className="cabinet-style-current"><small>饰面风格</small><strong>{label}</strong></span>
      <span className="cabinet-style-chevron" aria-hidden="true">⌄</span>
    </summary>
    <div className="cabinet-style-options" role="group" aria-label={`${part}风格选项`}>
      <button type="button" aria-label={`${part}风格：跟随场景`} aria-pressed={!style && !legacy}
        onClick={() => { if (style || legacy) onSelect(undefined); }}>
        <FinishSample /><span>跟随场景</span>
      </button>
      {CABINET_FINISH_STYLES.map(option => <button key={option.id} type="button"
        aria-label={`${part}风格：${option.label}`} aria-pressed={current?.style === option.id}
        onClick={() => { if (current?.style !== option.id) onSelect(option.id); }}>
        <FinishSample motif={option.motif} color={option.color} /><span>{option.label}</span>
      </button>)}
    </div>
    {style?.ref && style.url && <p className="cabinet-style-reference">
      参考款式 <a href={style.url} target="_blank" rel="noopener noreferrer">{style.ref} ↗</a>
    </p>}
  </details>;
}

export default function CabinetFinishesEditor({value, onChange, readOnly}) {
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
      return <fieldset key={id} disabled={readOnly}>
        <legend>{label}</legend>
        <StylePicker part={label} current={current} style={style}
          onSelect={next => setPart(id, {style: next, material: undefined})} />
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
              <span>{current?.color?.toUpperCase() ?? (style ? "款式原色" : "默认色")}</span>
            </span>
          </label>
          {current?.color && <button type="button" aria-label={`恢复${label}默认色`}
            onClick={() => setPart(id, {color: undefined})}>恢复默认色</button>}
        </div>
      </fieldset>;
    })}
  </section>;
}
