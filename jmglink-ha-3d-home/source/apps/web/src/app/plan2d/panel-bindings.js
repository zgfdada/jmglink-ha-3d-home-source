import {
  panelOperationLabels as operations,
  byControl,
  buildTargets,
  panelPresets,
  panelDefaultInfo,
} from "../../../../../packages/schema/src/plan-panel-choices.js";
import { known } from "../../../../../packages/schema/src/plan-device-identity.js";
import { panelSkillScope } from "./panel-skill.js";
function changeFor(op, current) {
  if (op === "open" || op === "half" || op === "close") {
    const value = op === "open" ? 100 : op === "half" ? 50 : 0;
    return { on: value > 0, value };
  }
  if (op === "dim" || op === "bright") return { on: true, value: op === "dim" ? 20 : 100 };
  if (op === "cool") return { on: true, value: 24 };
  return { on: op === "toggle" ? !current.on : op === "on" };
}

// 只展示设备上报的开度。控制面板的开关兜底值不能当成实际位置。
export function curtainReading(entity, connected) {
  if (!connected) return { position: null, status: "连接中断" };
  if (!entity || entity.available === false || entity.state === "unavailable")
    return { position: null, status: "离线" };
  if (entity.state === "unknown") return { position: null, status: "状态未知" };
  const raw = entity.attributes?.current_position;
  const n = typeof raw === "string" && /^\d{1,3}(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : raw;
  const position = Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  const motion = entity.state === "opening" ? "正在打开" : entity.state === "closing" ? "正在合上" : "";
  const status = motion || (position === null ? "开度未知" : position === 0 ? "全关" : position === 100 ? "全开" : "开度");
  return { position, status };
}

function buildMetrics(ctx, entries, summary, tools) {
  const metrics = summary.map((it) => ({ ...it, group: "区域统计" }));
  const unique = byControl(entries, tools);
  const devices = [...unique.values()];
  function count(id, label, icon, value, unit) {
    metrics.push({ id, label, icon, value, unit, group: "区域统计" });
  }
  const running = (kind) =>
    devices.filter((row) => row.kind === kind && !tools.unavailable(row) && ctx.getState(row).on)
      .length;
  count("air", "运行中空调", "climate", running("climate"), "台");
  count("open", "已打开窗帘", "curtain", running("cover"), "幅");
  count("lights", "灯光总数", "light", entries.filter((row) => row.kind === "light").length, "盏");
  count(
    "total",
    "设备总数",
    "devices",
    ctx.scope === "home" ? ctx.homeInventory.length : entries.length,
    "项",
  );
  count("offline", "状态不可用", "offline", devices.filter(tools.unavailable).length, "项");
  for (const [key, row] of unique) {
    const state = ctx.getState(row);
    let value = state.on ? "已开启" : "已关闭";
    const curtain = row.kind === "cover" ? curtainReading(ctx.getEntity(row), ctx.connected) : null;
    if (curtain) value = curtain.position === null ? curtain.status : curtain.position + "%";
    else if (row.controlType === "readonly") value = tools.readonlyValue(row);
    else if (row.controlType === "climate" && state.on) value = state.value + "°C";
    else if (row.controlType === "light" && state.on && row.dimmable !== false)
      value = state.value + "%";
    const location = [ctx.project.floors[row.floorIndex]?.name, tools.roomName(row)]
      .filter(Boolean)
      .join(" / ");
    const icon =
      { cover: "curtain", light: "light", climate: "climate", camera: "camera" }[row.kind] ||
      "power";
    metrics.push({
      id: "device:" + key,
      label: tools.title(row),
      group: location || "未放置",
      icon,
      value,
      curtain,
    });
  }
  return metrics;
}

function create(ctx, entries, summary, tools) {
  tools.known = known;
  const targets = buildTargets(ctx, entries, tools);
  const metrics = buildMetrics(ctx, entries, summary, tools);
  const info = panelDefaultInfo(ctx.scope, new Set(entries.map((row) => row.kind)));
  const defaults = { info, actions: panelPresets(ctx.scope, ctx.room?.name, targets).initial };
  const sections = {};
  const area = panelSkillScope(ctx);
  const remote = ctx.project.planPanels?.find(
    (it) => it.scope === area.scope && it.floorId === area.floorId && it.roomId === area.roomId,
  );
  for (const key of ["info", "actions"]) {
    sections[key] = remote?.[key] ?? defaults[key];
  }
  const lookup = new Map(targets.map((target) => [target.id, target]));
  function resolve(action) {
    const updates = new Map(),
      descriptions = [];
    for (const step of action.steps) {
      const target = lookup.get(step.target);
      if (!target?.items.length || !target.ops.some((o) => o.id === step.op)) return null;
      descriptions.push(target.label + " · " + operations[step.op]);
      for (const item of target.items) {
        const key = tools.keyOf(item);
        const previous = updates.get(key)?.change || {};
        const next = changeFor(step.op, { ...ctx.getState(item), ...previous });
        const change =
          next.on === false && next.value === undefined ? next : { ...previous, ...next };
        updates.set(key, { item, change });
      }
    }
    return { updates: [...updates.values()], description: descriptions.join("，") };
  }
  return { sections, metrics, resolve };
}
export { create };
