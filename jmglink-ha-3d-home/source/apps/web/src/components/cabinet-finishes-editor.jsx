import {a as React} from "../vendor/react.js";
import {
  CABINET_FINISH_MATERIALS, normalizeCabinetFinishes,
} from "../../../../packages/schema/src/cabinet-finishes.js";
import "../styles/cabinet-finishes.css";

const parts = [{id: "body", label: "柜体"}, {id: "doors", label: "柜门"}];

export default function CabinetFinishesEditor({value, onChange, readOnly}) {
  function setPart(id, patch) {
    if (readOnly) return;
    onChange(normalizeCabinetFinishes({...value, [id]: {...value?.[id], ...patch}}));
  }
  return <section className="property-section cabinet-finishes-editor" aria-label="柜体与柜门饰面">
    <h3>柜体与柜门饰面</h3>
    {parts.map(({id, label}) => {
      const current = value?.[id];
      return <fieldset key={id} disabled={readOnly}>
        <legend>{label}</legend>
        <label>
          <span>材质</span>
          <select aria-label={`${label}材质`} value={current?.material ?? ""}
            onChange={event => setPart(id, {material: event.target.value})}>
            <option value="">默认材质</option>
            {CABINET_FINISH_MATERIALS.map(option =>
              <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <div className="cabinet-finish-color-row">
          <label>
            <span>颜色</span>
            <span className="cabinet-finish-picker">
              <span className="cabinet-finish-chip" data-inherited={!current?.color} style={{backgroundColor: current?.color}}>
                <input aria-label={`${label}颜色`} type="color" key={current?.color ?? "default"}
                  defaultValue={current?.color ?? "#c8b49b"}
                  ref={input => {
                    // Commit the native picker selection once, when its colour is accepted.
                    if (input) input.onchange = event => setPart(id, {color: event.target.value});
                  }} />
              </span>
              <span>{current?.color?.toUpperCase() ?? "默认色"}</span>
            </span>
          </label>
          {current?.color && <button type="button" aria-label={`恢复${label}默认色`}
            onClick={() => setPart(id, {color: undefined})}>恢复默认色</button>}
        </div>
      </fieldset>;
    })}
  </section>;
}
