// The 2D view and MCP must offer the same presets for the same available targets.
export const panelOperationLabels = {
  on: "开启",
  off: "关闭",
  toggle: "切换开关",
  dim: "亮度 20%",
  bright: "亮度 100%",
  half: "开度 50%",
  open: "全部打开",
  close: "全部合上",
  cool: "开启并设为 24°C",
};
export function panelCommands(item) {
  if (item.controlType === "cover") return ["open", "half", "close"];
  const ids = ["on", "off", "toggle"];
  if (item.controlType === "climate") ids.push("cool");
  if (item.controlType === "light" && item.dimmable !== false) ids.push("dim", "bright");
  return ids;
}

export const panelMetricLabels = {
  lit: "已亮灯光",
  active: "已开启设备",
  air: "运行中空调",
  open: "已打开窗帘",
  lights: "灯光总数",
  total: "设备总数",
  offline: "状态不可用",
};

export function panelDefaultInfo() {
  return ["lit", "active", "air"].map((source) => ({ source, label: panelMetricLabels[source] }));
}

// Presets are available for explicit selection, never installed as shortcuts automatically.
export function panelPresets(scope, _roomName, targets) {
  const groups = new Map(targets.filter((t) => t.items.length).map((t) => [t.id, t]));
  const all = [];
  const step = (kind, op) => ({ target: "group:" + kind, op });
  const lightOn = step("light", "on"),
    lightOff = step("light", "off");
  const open = step("cover", "open"),
    close = step("cover", "close"),
    airOff = step("climate", "off");
  const named = (name, op) => {
    const target = targets.find((t) => t.id.startsWith("device:") && t.displayKind === name);
    return target ? { target: target.id, op } : null;
  };
  function preset(label, icon, steps) {
    const available = steps.filter((s) => s && groups.get(s.target)?.ops.some((o) => o.id === s.op));
    if (available.length) all.push({ label, icon, steps: available });
  }
  preset("回家模式", "home", [lightOn, open]);
  preset("离家模式", "away", [lightOff, close, airOff]);
  preset("睡眠模式", "moon", [lightOff, close]);
  preset("起床模式", "sun", [open, lightOn]);
  preset("观影模式", "film", [
    lightOff,
    close,
    named("projector_screen", "on"),
    named("projector", "on"),
  ]);
  preset("日常模式", "home", [
    lightOn,
    open,
    named("projector", "off"),
    named("projector_screen", "off"),
  ]);
  preset("阅读模式", "reading", [step("light", "bright"), step("cover", "half")]);
  preset("休息模式", "moon", [step("light", "dim"), close]);
  preset("全部开灯", "light", [lightOn]);
  preset("全部关灯", "power", [lightOff]);
  preset("打开窗帘", "sun", [open]);
  preset("合上窗帘", "curtain", [close]);
  preset("开启空调", "climate", [step("climate", "on")]);
  preset("关闭空调", "power", [airOff]);
  if (scope === "floor") {
    preset("晨间模式", "sun", [open, step("light", "bright")]);
    preset("夜间模式", "moon", [close, step("light", "dim")]);
  }
  return { all, initial: [] };
}

export function byControl(entries, tools) {
  const items = new Map();
  for (const row of entries) {
    const key = tools.keyOf(row);
    if (!tools.known(items.get(key)?.displayKind)) items.set(key, row);
  }
  return items;
}
export function buildTargets(ctx, entries, tools) {
  const targets = [];
  const choices = new Map();
  const outside = new Set();
  if (ctx.scope !== "home") {
    const included = new Set(entries);
    for (const row of ctx.inventory) if (!included.has(row)) outside.add(tools.keyOf(row));
  }
  const appliances = new Set(
    [...ctx.inventory, ...ctx.homeInventory].filter((it) => tools.known(it.displayKind)).map(tools.keyOf),
  );
  for (const [key, row] of byControl(entries, tools)) {
    if (row.controlType === "light" && appliances.has(key)) continue;
    if (outside.has(key) || row.controlType === "readonly" || tools.unavailable(row)) continue;
    if (!["light", "climate", "cover", "toggle"].includes(row.controlType)) continue;
    choices.set(key, row);
  }
  function register(id, label, group, items, ops) {
    targets.push({
      id,
      label,
      group,
      items,
      displayKind: items[0]?.displayKind,
      ops: ops.map((op) => ({ id: op, label: panelOperationLabels[op] })),
    });
  }
  const writable = [...choices.values()];
  for (const [kind, label] of [
    ["light", "全部灯光"],
    ["cover", "全部窗帘"],
    ["climate", "全部空调"],
  ]) {
    const members = writable.filter((row) => row.controlType === kind && tools.displayType(row) === kind);
    const ids = panelCommands({ controlType: kind }).filter((id) => id !== "toggle");
    const available = ids.filter(
      (id) => !members.length || members.every((row) => panelCommands(row).includes(id)),
    );
    register(
      "group:" + kind,
      label + (members.length ? "" : "（暂无可控设备）"),
      "当前区域",
      members,
      available,
    );
  }
  for (const [key, row] of choices) {
    const place = ctx.project.floors[row.floorIndex];
    const group = [place?.name, tools.roomName(row)].filter(Boolean).join(" / ") || "未放置";
    register("device:" + key, tools.title(row), group, [row], panelCommands(row));
  }
  return targets;
}
