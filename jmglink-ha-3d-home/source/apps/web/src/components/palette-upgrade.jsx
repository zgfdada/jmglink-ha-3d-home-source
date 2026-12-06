import {a as React} from "../vendor/react.js";
import {readHomePreference, writeHomePreference} from "../domain/home-preferences.js";

export function readUpgradePalette() {
  const saved = readHomePreference("sceneStyleOverrides", {}) ?? {};
  let base;
  try { base = localStorage.getItem("ha3d.home.sceneVisualStyle"); } catch {}
  const styles = ["glass", "cartoon", "cream", "original"];
  const colors = Object.fromEntries(["wall","floor","background","furniture"].filter(key => /^#[0-9a-f]{6}$/i.test(saved[key])).map(key => [key,saved[key]]));
  const previous = styles.includes(base) || styles.includes(saved.base) || Object.keys(colors).length > 0;
  const choice = readHomePreference("surfacePaletteUpgradeV1", null);
  const keep = previous && choice !== "original";
  const localUpgradeTest = window.location.port === "8101";
  // Keep the user's explicit colors, never the old material/lighting preset.
  // Leave stored preferences intact so this read cannot destroy prior choices.
  return {previous, pending:(previous || localUpgradeTest) && !["keep","original"].includes(choice), visualStyle:"original", colors:keep ? colors : {}};
}

export function PaletteUpgrade({onChoice, previous}) {
  const ref = React.useRef(null);
  const [error,setError] = React.useState("");
  React.useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function choose(value) {
    if (writeHomePreference("surfacePaletteUpgradeV1", value)) onChoice(readUpgradePalette());
    else setError("浏览器未能保存选择，请检查存储权限后重试。");
  }
  return <dialog ref={ref} aria-labelledby="upgrade-palette-title" onCancel={event=>event.preventDefault()} style={{border:"none",borderRadius:16,padding:"20px 24px",maxWidth:"min(380px,85vw)"}}>
    <h3 id="upgrade-palette-title">保留以前的主页配色？</h3>
    <p>{previous ? "保留已保存的配色，或使用模型原色。两种选择均采用原色材质与照明，不再附加旧风格效果。" : "当前浏览器没有保存旧配色，两种选择都会显示模型原色。"}</p>
    <div style={{display:"flex",gap:10}}><button autoFocus onClick={()=>choose("keep")}>保留原来的颜色</button><button onClick={()=>choose("original")}>使用原色</button></div>
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
