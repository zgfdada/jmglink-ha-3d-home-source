import { a as React } from "../vendor/react.js";
import { resolveCurtainMotion } from "../../../../packages/schema/src/curtain-track.js";
import "../styles/curtain-track.css";

export default function CurtainMotionSettings({ device, onChange }) {
  const settings = resolveCurtainMotion(device);
  const estimated = settings.feedbackMode === "estimated";
  const [invalidTime, setInvalidTime] = React.useState(false);

  function saveTime(event) {
    const input = event.currentTarget;
    const seconds = input.valueAsNumber;
    if (!Number.isFinite(seconds) || seconds <= 0) {
      input.value = String(settings.travelSeconds);
      setInvalidTime(true);
      return;
    }
    setInvalidTime(false);
    if (seconds !== settings.travelSeconds) onChange({ ...settings, travelSeconds: seconds });
  }

  return (
    <section className="property-section curtain-track-property">
      <h3>窗帘运动</h3>
      <label className="curtain-select">
        <span>过程位置反馈</span>
        <select value={settings.feedbackMode} onChange={event => {
          setInvalidTime(false);
          onChange({ ...settings, feedbackMode: event.target.value });
        }}>
          <option value="reported">有，跟随设备开度</option>
          <option value="estimated">无，按行程估算</option>
        </select>
      </label>
      {estimated && <>
        <label className="curtain-number">
          <span>全程运动时长</span>
          <span>
            <input key={device.id + "-" + settings.travelSeconds} type="number" min="0" step="any"
              defaultValue={settings.travelSeconds} onBlur={saveTime}
              onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
            <i>秒</i>
          </span>
        </label>
        {invalidTime && <p role="alert" className="curtain-error">请输入大于 0 的秒数，已保留原时长。</p>}
        <p className="field-hint">填入从全关到全开的实测秒数。部分行程按起点和目标开度的差值换算。</p>
      </>}
    </section>
  );
}
