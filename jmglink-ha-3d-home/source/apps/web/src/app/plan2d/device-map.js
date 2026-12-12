const types = {
  light: ["灯光", '<path d="M9 17c0-2.7-3-3.7-3-7a6 6 0 1 1 12 0c0 3.3-3 4.3-3 7zM10 20h4"/>'],
  cover: [
    "窗帘",
    '<path d="M2.5 4.5h19M4 6v14h5l-2-8c3-1 4-4 4-6m9 0v14h-5l2-8c-3-1-4-4-4-6M5 13h3m8 0h3"/>',
  ],
  climate: [
    "空调",
    '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9.6 4.5 12 7l2.4-2.5m-4.8 15 2.4-2.6 2.4 2.6M4 10.1l3.2-.8-.8-3.2m11.2 11.8-.8-3.2 3.2-.8m-16 0 3.2.8-.8 3.2M17.6 6.1l-.8 3.2 3.2.8"/>',
  ],
  washer: [
    "洗衣机",
    '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M4 7h16M7 4.5h2"/><circle cx="12" cy="14" r="4.3"/><path d="M8 14q2-2 4 0t4 0"/>',
  ],
  dishwasher: [
    "洗碗机",
    '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M4 7h16M7 4.5h2m-2 8 3 6m2-6 3 6m2-6 1 3"/>',
  ],
  water_dispenser: [
    "饮水设备",
    '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 7h8m-4 0v3m-4 3h7l-1 5H9z"/>',
  ],
  speaker: [
    "音箱",
    '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="7" r="1.5"/><circle cx="12" cy="15" r="4"/>',
  ],
  projector: [
    "投影仪",
    '<rect x="2" y="7" width="20" height="11" rx="3"/><circle cx="16" cy="12.5" r="3"/><path d="M5 11h3m-3 3h3m-2 4v2m11-2v2"/>',
  ],
  projector_screen: ["投影幕布", '<path d="M2 4h20M4 5v12h16V5M12 17v4m-4 0 4-2 4 2"/>'],
  switch: [
    "开关",
    '<rect x="3" y="6.8" width="18" height="10.4" rx="5.2"/><circle cx="8.6" cy="12" r="1.7"/>',
  ],
  camera: ["摄像头", '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 5-3v10l-5-3z"/>'],
  fan: [
    "风扇",
    '<circle cx="12" cy="12" r="2"/><path d="M11 10C5 6 11 1 14 4c2 2-1 4-1 6m1 3c6-3 9 2 6 5-3 2-5-1-7-4m-2 0c0 6-7 7-8 3-1-3 4-4 6-5"/>',
  ],
  media_player: [
    "播放器",
    '<rect x="2" y="4" width="20" height="15" rx="2"/><path d="m10 8 5 3.5-5 3.5zM8 22h8"/>',
  ],
  lock: [
    "门锁",
    '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  ],
  vacuum: [
    "扫地机",
    '<circle cx="12" cy="12" r="9"/><path d="M4 16h16"/><circle cx="12" cy="9" r="2"/>',
  ],
  alarm_control_panel: ["安防主机", '<path d="M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5zM9 12l2 2 4-5"/>'],
  device_tracker: [
    "定位设备",
    '<path d="M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 0 1 14 0z"/><circle cx="12" cy="9" r="2.5"/>',
  ],
  other: [
    "其他设备",
    '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  ],
};
function typeFor(item) {
  if (item.fixture) return "light";
  if (Object.hasOwn(types, item.displayKind)) return item.displayKind;
  if (item.kind === "input_boolean") return "switch";
  return Object.hasOwn(types, item.kind) ? item.kind : "other";
}
function glyph(type, attrs = "") {
  return `<svg ${attrs} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${types[type][1]}</svg>`;
}
function category(type, title, count, extra = "") {
  return `<span class="key-kind dm-${type}${extra}"><b class="key-chip">${glyph(type)}</b>${title}<small>${count}</small></span>`;
}
const previousLegend = new WeakMap();
function legend(node, items, scopeName, wholeHome, entities) {
  const counts = new Map();
  let on = 0, off = 0, unplaced = 0;
  for (const item of items) {
    if (!item.positioned) unplaced++;
    const type = typeFor(item);
    counts.set(type, (counts.get(type) || 0) + 1);
    // Keep the existing inventory unit (registry device or placement). Missing reports are not off.
    if (type !== "light") continue;
    const entity = entities?.get(item.entityId);
    if (!entity || entity.available === false) continue;
    if (entity.state === "on") on++;
    else if (entity.state === "off") off++;
  }
  const name = scopeName + "设备";
  const summary = !items.length
    ? "暂无设备"
    : wholeHome
      ? items.length + " 台登记设备"
      : unplaced
        ? items.length + " 项 · " + unplaced + " 项未定位"
        : items.length + " 个点位";
  const key = JSON.stringify([name, summary, on, off, ...counts]);
  if (previousLegend.get(node) === key) return;
  node.setAttribute("aria-label", name + "分类");
  node.querySelector(".key-scope strong").textContent = name;
  node.querySelector(".key-scope small").textContent = summary;
  node.querySelector(".key-types").innerHTML = Object.entries(types)
    .filter(([type]) => counts.has(type))
    .map(([type, [title]]) => {
      if (type !== "light") return category(type, title, counts.get(type));
      const unknown = counts.get(type) - on - off;
      return category(type, "已开灯光", on, " marker-on") + category(type, "未开灯光", off) +
        (unknown ? `<span class="key-kind key-unknown">灯光状态未知<small>${unknown}</small></span>` : "");
    })
    .join("");
  previousLegend.set(node, key);
}
function guideLines(group, px, angle) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  const endX = group.x + (group.dx * c + group.dy * s) / px,
    endY = group.y + (-group.dx * s + group.dy * c) / px;
  const anchors = new Set();
  let lines = "";
  for (const item of group.items) {
    if (item.kind === "climate") continue;
    const key = item.x + "|" + item.y;
    if (anchors.has(key) || Math.hypot(endX - item.x, endY - item.y) * px < 2) continue;
    anchors.add(key);
    lines += `<line x1="${item.x}" y1="${item.y}" x2="${endX}" y2="${endY}" vector-effect="non-scaling-stroke"/><circle cx="${item.x}" cy="${item.y}" r="${1.4 / px}"/>`;
  }
  return lines;
}
function draw(node, groups, px, angle) {
  const guides = groups.map((g) => guideLines(g, px, angle)).join("");
  const pins = groups
    .map((g, index) => {
      const list = g.items,
        count = list.length;
      const type = g.hasClimate ? "climate" : typeFor(list[0]);
      const marker =
        type === "light"
          ? '<circle class="marker-face" r="1"/>'
          : '<rect class="marker-face" x="-.96" y="-.96" width="1.92" height="1.92" rx=".45"/>';
      const countBadge =
        count > 1
          ? `<g class="marker-count" transform="translate(.78 -.75)"><circle r=".6"/><text y=".02">${count}</text></g>`
          : "";
      const controls = count === 1 && type === "light"
        ? 'aria-controls="plan-light-dock"'
        : 'aria-controls="plan-device-popup" aria-haspopup="dialog"';
      return `<g class="map-device dm-${type}" data-group="${index}" data-count="${count}" tabindex="0" role="button" ${controls} transform="translate(${g.x} ${g.y})"><title></title><g transform="rotate(${-angle}) scale(${1 / px}) translate(${g.dx} ${g.dy}) scale(${g.radius})">${marker}${glyph(type, 'class="marker-symbol" x="-.76" y="-.76" width="1.52" height="1.52"')}${countBadge}</g></g>`;
    })
    .join("");
  node.innerHTML = `<g class="device-guides" pointer-events="none" aria-hidden="true">${guides}</g>${pins}`;
}
function status(item, getState) {
  if (item.controlType === "readonly") return item.displayStateText || item.stateText || "暂无状态";
  const value = getState(item);
  if (item.controlType === "cover")
    return (
      (value.motion === "opening" ? "正在打开，" : value.motion === "closing" ? "正在关闭，" : "") +
      "开度 " +
      (value.value ?? 0) +
      "%"
    );
  if (item.controlType === "climate" && value.on) return "已开启，" + value.value + " °C";
  return value.on ? "已开启" : "已关闭";
}
function sync(node, groups, getState, labelFor) {
  for (const button of node.querySelectorAll("[data-group]")) {
    const g = groups[Number(button.dataset.group)],
      lead = g.items.find((x) => x.kind === "climate") || g.items[0];
    const active = g.items.filter((x) => x.controlType !== "readonly" && getState(x).on).length;
    button.classList.toggle(
      "marker-on",
      g.items.length === 1 ? !!active : lead.controlType !== "readonly" && getState(lead).on,
    );
    const names = g.items.map((item) => labelFor(item));
    const first = names[g.items.indexOf(lead)];
    const label =
      g.items.length === 1
        ? `${first.roomName} · ${first.name}，${status(lead, getState)}`
        : `${first.roomName} · ${g.items.length} 个设备：${names.map((n) => n.name).join("、")}`;
    button.setAttribute("aria-label", label);
    if (g.items.length === 1 && typeFor(lead) === "light" && lead.controlType === "light")
      button.setAttribute("aria-pressed", String(!!active));
    else button.removeAttribute("aria-pressed");
    button.querySelector("title").textContent = label;
  }
}
export { legend, draw, sync };
