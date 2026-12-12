import { DEFAULT_PLAN_THEME, isPlanTheme } from "../../../../../packages/schema/src/plan-theme.js";

const samples = { green: "#256653", blue: "#276598", violet: "#7452a2", orange: "#c15731" };
const channel = "home3d:plan";
const defaultHint = "保存后，所有浏览器共用此主题色。";

// Retain the selected color in storage. Only adjust the UI shades for legibility.
export function accentPair(hex) {
  const rgb = hex.slice(1).match(/../g).map(v => parseInt(v, 16));
  function shade(target, suitable) {
    for (let step = 0; step <= 20; step++) {
      const mixed = rgb.map(v => Math.round(v + (target - v) * step / 20));
      const [r, g, b] = mixed.map(v => v / 255).map(v =>
        v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      if (suitable(0.2126 * r + 0.7152 * g + 0.0722 * b))
        return "#" + mixed.map(v => v.toString(16).padStart(2, "0")).join("");
    }
  }
  return { dark: shade(0, y => y <= 0.15), light: shade(255, y => y >= 0.44) };
}

export function bindPlanTheme(portrait) {
  const byId = id => document.getElementById(id);
  const mode = byId("theme"), settings = byId("settings");
  const options = document.querySelectorAll('input[name="palette"]');
  const custom = byId("customPalette"), pick = byId("palettePick"), hex = byId("paletteHex");
  const reset = byId("resetPalette"), save = byId("savePalette"), hint = byId("paletteHint");
  const body = document.body;
  let version = null, saved = DEFAULT_PLAN_THEME, preview = saved;
  let saving = false, invalid = false;
  const post = (type, payload) => parent.postMessage({ channel, type, payload }, location.origin);

  function paint() {
    const night = mode.value === "night" || (mode.value === "auto" && portrait.matches);
    body.classList.toggle("night", night);
    const tint = preview !== "green" && preview !== "orange";
    body.dataset.palette = tint ? "tint" : preview;
    if (tint) {
      const { dark, light } = accentPair(samples[preview] ?? preview);
      body.style.setProperty("--tint-dark", dark);
      body.style.setProperty("--tint-light", light);
    }
    // Only the active 2D toolbar consumes these prefixed properties.
    const host = window.frameElement?.closest(".home-workspace.plan-active");
    if (host) {
      const colors = getComputedStyle(body);
      for (const [tool, token] of [["bg", "card"], ["border", "rule"], ["ink", "accent"], ["fill", "panel"]])
        host.style.setProperty("--plan-tools-" + tool, colors.getPropertyValue("--" + token));
    }
  }

  function status(message = defaultHint) {
    for (const control of [...options, pick, hex, reset]) control.disabled = saving;
    save.disabled = saving || invalid || (version !== null && preview === saved);
    save.textContent = saving ? "正在保存…" : version === null ? "重新读取设置" : "保存为默认";
    hint.textContent = invalid ? "请输入六位颜色值，例如 #197B80。" :
      version === null ? "暂未读取到后台设置，可试色，保存前请重新读取。" : message;
  }

  function choose(value, message, typing = false) {
    preview = value;
    invalid = false;
    hex.removeAttribute("aria-invalid");
    const isCustom = value.startsWith("#");
    for (const input of options) input.checked = input.value === (isCustom ? "custom" : value);
    custom.hidden = !isCustom;
    if (isCustom) {
      pick.value = value;
      if (!typing) hex.value = value.toUpperCase();
    }
    paint();
    status(message);
  }

  for (const input of options) {
    if (input.value !== "custom") input.parentElement.style.setProperty("--sample", samples[input.value]);
    input.onchange = () => choose(input.value === "custom" ? pick.value : input.value);
  }
  pick.oninput = () => choose(pick.value);
  hex.oninput = () => {
    const value = "#" + hex.value.trim().replace(/^#/, "").toLowerCase();
    if (isPlanTheme(value)) choose(value, defaultHint, true);
    else {
      invalid = true;
      hex.setAttribute("aria-invalid", "true");
      status();
    }
  };
  reset.onclick = () => choose(DEFAULT_PLAN_THEME);
  settings.addEventListener("close", () => choose(saved));
  mode.onchange = paint;
  portrait.addEventListener("change", paint);

  save.onclick = () => {
    if (save.disabled) return;
    if (version === null) return post("read-display-preference");
    saving = true;
    status("正在保存到后台…");
    post("save-plan-theme", { planTheme: preview, version });
  };

  function receive(next, result) {
    const pending = preview !== saved || invalid;
    if (Number.isSafeInteger(next?.version) && next.version >= (version ?? 0) && isPlanTheme(next.planTheme)) {
      version = next.version;
      saved = next.planTheme.toLowerCase();
    }
    if (result) {
      saving = false;
      if (result.error) status(result.error);
      else choose(saved, "已保存，所有浏览器共用此主题色。");
    } else if (!pending) choose(saved);
    else if (!saving) status("后台设置已更新，请确认试色后再保存。");
  }
  window.addEventListener("message", event => {
    if (event.origin !== location.origin || event.source !== parent || event.data?.channel !== channel) return;
    const { type, payload } = event.data;
    if (type === "display-preference") receive(payload);
    if (type === "plan-theme-result" && saving) receive(payload.preference, payload);
  });
  choose(saved);
}
