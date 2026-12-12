import { isPlanTheme } from "../../../../packages/schema/src/plan-theme.js";

const endpoint = "./api/home/display-mode";
const valid = pref => Number.isSafeInteger(pref?.version) && pref.version >= 0 &&
  ["2d", "3d"].includes(pref.defaultDisplayMode) &&
  (pref.planTheme === undefined || isPlanTheme(pref.planTheme));

export function newerDisplayMode(previous, next) {
  return valid(next) && (!previous || next.version >= previous.version) ? next : previous;
}

export async function fetchDisplayMode() {
  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    return response.ok ? newerDisplayMode(null, await response.json()) : null;
  } catch {
    // 即使偏好暂时不可用也能进入主页。未知版本不能直接覆盖服务端。
    return null;
  }
}

export async function saveDisplayMode(mode, current, update) {
  if (!valid(current)) current = await fetchDisplayMode();
  if (!current) throw Error("无法读取默认设置，请稍后重试");
  return savePreference("defaultDisplayMode", mode, current.version, update);
}

export async function savePlanTheme(theme, version, update) {
  if (!isPlanTheme(theme) || !Number.isSafeInteger(version) || version < 0)
    throw Error("主题色或设置版本无效");
  return savePreference("planTheme", theme.toLowerCase(), version, update);
}

async function savePreference(field, value, version, update) {
  const response = await fetch(endpoint, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": '"' + version + '"' },
    body: JSON.stringify({ [field]: value }),
    signal: AbortSignal.timeout(7000),
  });
  if (response.status === 409) {
    const conflict = await response.json();
    if (valid(conflict.current)) update(conflict.current);
    throw Error(field === "planTheme" ? "其他页面已更新设置，请确认后再保存。" : "默认设置已变更，请再次双击");
  }
  if (!response.ok) throw Error("未能保存默认设置，请重试");
  const saved = await response.json();
  if (!valid(saved) || saved.version < version || saved[field] !== value) throw Error("未能确认保存结果");
  update(saved);
}

// 第一次点击后短暂保留菜单位置，避免切换视图时第二次点击落到其他控件上。
export function createModeGesture({ schedule = setTimeout, cancel = clearTimeout } = {}) {
  let pending;
  function reset() {
    if (pending) cancel(pending.timer);
    pending = undefined;
  }
  function click(mode, event, change) {
    const previous = pending;
    reset();
    if (event.detail === 0 && !event.pointerType) {
      change(mode, false);
      return;
    }
    const { clientX: x, clientY: y } = event;
    if (previous?.mode === mode && Math.hypot(previous.x - x, previous.y - y) < 22) {
      change(mode, true);
      return;
    }
    pending = { mode, x, y, timer: schedule(() => {
      pending = undefined;
      change(mode, false);
    }, 420) };
  }
  return { click, reset };
}
