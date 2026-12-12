import { create as createBindings } from "./panel-bindings.js";
import { render as renderSidebar } from "./scope-sidebar.js";
const kinds = {
  light: "灯光",
  climate: "空调",
  cover: "窗帘",
  switch: "开关",
  input_boolean: "开关",
  sensor: "传感器",
  binary_sensor: "二值传感器",
  camera: "摄像头",
  fan: "风扇",
  media_player: "播放器",
  lock: "门锁",
  vacuum: "扫地机",
  button: "按钮",
  other: "其他设备",
  appliance: "家电",
  washing_machine: "洗衣机",
  washer: "洗衣机",
  dishwasher: "洗碗机",
  speaker: "音箱",
  water_dispenser: "管线机",
  projector: "投影仪",
  projector_screen: "投影幕布",
};
const artwork = {
  floor: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  home: '<path d="m3 11 9-8 9 8M6 10v10h12V10m-7 10v-6h3v6"/>',
  room: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v7h9M3 14h6v7"/>',
  light: '<path d="M9 17c0-3-3-4-3-7a6 6 0 1 1 12 0c0 3-3 4-3 7zM10 20h4"/>',
  climate: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 5l3 2 3-2m-6 14 3-2 3 2"/>',
  cover: '<path d="M3 4h18M4 6v14h5l-2-8c3-1 4-4 4-6M20 6v14h-5l2-8c-3-1-4-4-4-6"/>',
  camera: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 10 5-3v10l-5-3"/>',
  sensor:
    '<circle cx="12" cy="12" r="2"/><path d="M8 7a6.5 6.5 0 0 0 0 10m8-10a6.5 6.5 0 0 1 0 10M5 4a11 11 0 0 0 0 16m14-16a11 11 0 0 1 0 16"/>',
  switch: '<rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="9" cy="12" r="2"/>',
  other:
    '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
};
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );
const icon = (key) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  (artwork[key] || artwork.other) +
  "</svg>";
const type = (item) =>
  item.fixture ? "light" : String(item.kind || item.entityId?.split(".")[0] || "other");
const displayType = (item) => item.displayKind || type(item);
const kindName = (kind) => (Object.hasOwn(kinds, kind) ? kinds[kind] : kind);
const title = (item, ctx) =>
  ctx?.fixtureTitles?.[item.floorIndex]?.get(item.id) ||
  item.name ||
  item.entityId ||
  kindName(type(item));
const isToggle = (kind) =>
  ["light", "climate", "cover", "switch", "input_boolean", "fan"].includes(kind);
let projectKey, renderedScope;
const lists = new Map();
function settings(key) {
  if (!lists.has(key)) lists.set(key, { query: "", kind: "", page: 0 });
  return lists.get(key);
}
function itemValue(item, state) {
  const raw = state?.value;
  return raw !== null && raw !== undefined && raw !== "" && Number.isFinite(+raw) ? +raw : null;
}
function readonlyValue(item) {
  if (item.displayStateText != null) return String(item.displayStateText);
  if (item.stateText !== undefined && item.stateText !== null) return String(item.stateText);
  const raw = item.state ?? item.rawState;
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") return "只读";
  const labels = { unknown: "未知", unavailable: "不可用", on: "开启", off: "关闭" };
  const value = Object.hasOwn(labels, raw) ? labels[raw] : raw;
  return String(value) + (item.unit || item.attributes?.unit_of_measurement || "");
}
function controlRow(item, i, ctx, location) {
  const kind = type(item),
    control = item.controlType || (isToggle(kind) ? kind : "readonly");
  const controllable = control !== "readonly",
    state = controllable ? ctx.getState(item) || {} : {};
  const on = !!state.on,
    value = itemValue(item, state);
  const current = controllable
    ? kind === "cover"
      ? value === null
        ? on
          ? "已打开"
          : "已关闭"
        : value + "%"
      : on
        ? "已开启"
        : "已关闭"
    : readonlyValue(item);
  const name = title(item, ctx);
  const category = displayType(item);
  const caption = [
    location,
    kindName(category),
    item.positioned === false && item.floorIndex !== -1 ? "未定位" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const glyph = ["binary_sensor", "input_boolean"].includes(category)
    ? category === "binary_sensor"
      ? "sensor"
      : "switch"
    : category;
  const light = category === "light";
  const toggle = light && control === "light"
    ? '<span aria-hidden="true" class="sp-toggle" data-on="' + on + '"><i></i></span>'
    : '<span aria-hidden="true" class="sp-open-device">' + icon("arrow") + '</span>';
  const reading = on && value !== null && kind === "climate" ? value + " °C"
    : on && light && value !== null && item.dimmable !== false && item.fixture?.dimmable !== false
      ? value + "%" : current;
  const controls = light
    ? 'aria-controls="plan-light-dock"' + (controllable ? ' aria-pressed="' + on + '"' : "")
    : 'aria-controls="plan-device-popup" aria-haspopup="dialog"';
  const inspectLabel = (light && controllable ? "切换并调节 " : "查看设备 ") + name;
  return (
    '<div class="sp-device sp-inspect" data-i="' + i + '">' +
    '<button type="button" class="sp-inspect-hit" data-act="inspect" data-i="' + i +
    '" aria-label="' + esc(inspectLabel) + '" ' + controls + '></button>' +
    '<div class="sp-row"><span class="sp-kind ' +
    (kind === "light" && on ? "is-lit" : "") +
    '">' +
    icon(Object.hasOwn(artwork, glyph) ? glyph : "other") +
    '</span><div class="sp-devname"><strong title="' +
    esc(item.name) +
    '">' +
    esc(name) +
    "</strong><small>" +
    esc(caption) +
    '</small></div><span class="sp-state">' +
    esc(reading) +
    "</span>" +
    toggle +
    "</div>" +
    "</div>"
  );
}
function browser(host, key, indexes, ctx, pageSize) {
  const cfg = settings(key),
    entries = ctx.inventory;
  const locations = (i) => {
    const item = entries[i],
      f = ctx.project.floors[item.floorIndex];
    return item.floorIndex === -1
      ? "未放置"
      : [f?.name, f?.rooms?.find((r) => r.id === item.roomId)?.name].filter(Boolean).join(" / ");
  };
  const categories = [...new Set(indexes.map((i) => displayType(entries[i])))];
  if (!categories.includes(cfg.kind)) cfg.kind = "";
  host.innerHTML =
    '<div class="sp-tools"><label class="sp-find">' +
    icon("search") +
    '<input type="search" placeholder="搜索设备" aria-label="搜索设备"></label><select aria-label="筛选设备类别"><option value="">全部类别</option>' +
    categories
      .map((k, i) => '<option value="' + i + '">' + esc(kindName(k)) + "</option>")
      .join("") +
    "</select></div>" +
    (ctx.scope === "home"
      ? '<label class="sp-unplaced"><input type="checkbox">仅看未放置</label>'
      : "") +
    '<div class="sp-results"></div>';
  const input = host.querySelector("input"),
    select = host.querySelector("select"),
    result = host.querySelector(".sp-results");
  const unplaced = host.querySelector(".sp-unplaced input");
  if (unplaced) {
    unplaced.checked = !!cfg.unplaced;
    unplaced.onchange = () => {
      cfg.unplaced = unplaced.checked;
      cfg.page = 0;
      populate();
    };
  }
  if (input) input.value = cfg.query;
  if (select) select.value = cfg.kind ? String(categories.indexOf(cfg.kind)) : "";
  function populate() {
    const q = cfg.query.toLowerCase().trim();
    const filtered = indexes.filter((i) => {
      const it = entries[i],
        k = displayType(it);
      return (
        (!cfg.unplaced || !it.positioned) &&
        (!cfg.kind || cfg.kind === k) &&
        (!q ||
          [title(it, ctx), it.name, it.entityId, locations(i), kindName(k)].some((v) =>
            String(v || "")
              .toLowerCase()
              .includes(q),
          ))
      );
    });
    const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
    cfg.page = Math.max(0, Math.min(cfg.page, pages - 1));
    const slice = filtered.slice(cfg.page * pageSize, (cfg.page + 1) * pageSize);
    result.innerHTML =
      (slice.length
        ? slice
            .map((i) => controlRow(entries[i], i, ctx, ctx.scope === "room" ? "" : locations(i)))
            .join("")
        : '<p class="sp-empty">' + (indexes.length ? "没有匹配的设备" : "暂无设备") + "</p>") +
      (pages > 1
        ? '<div class="sp-pages"><span>共 ' +
          filtered.length +
          ' 项</span><button type="button" data-page="-1" aria-label="上一页" ' +
          (cfg.page === 0 ? "disabled" : "") +
          ">上一页</button><span>" +
          (cfg.page + 1) +
          " / " +
          pages +
          '</span><button type="button" data-page="1" aria-label="下一页" ' +
          (cfg.page === pages - 1 ? "disabled" : "") +
          ">下一页</button></div>"
        : "");
  }
  if (input)
    input.oninput = () => {
      cfg.query = input.value;
      cfg.page = 0;
      populate();
    };
  if (select)
    select.onchange = () => {
      cfg.kind = select.value === "" ? "" : categories[Number(select.value)];
      cfg.page = 0;
      populate();
    };
  result.onkeydown = (e) => {
    if (e.repeat && (e.key === "Enter" || e.key === " ") && e.target.closest("button[data-act]"))
      e.preventDefault();
  };
  result.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button || button.disabled) return;
    if (button.hasAttribute("data-page")) {
      cfg.page += Number(button.dataset.page);
      populate();
      return;
    }
    const item = entries[Number(button.dataset.i)];
    if (!item) return;
    if (button.dataset.act === "inspect") ctx.inspectDevices([item],button);
  };
  populate();
}
const heading = (name, detail = "") =>
  '<div class="sp-heading"><h3>' + esc(name) + "</h3><span>" + esc(detail) + "</span></div>";
const floorThumbs = new WeakMap();
function floorThumbnail(floor) {
  const source = floor.source || floor;
  if (floorThumbs.has(source)) return floorThumbs.get(source);
  const valid = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const walls = (source.walls || []).filter(
    (w) =>
      w &&
      !w.virtual &&
      valid(w.start) &&
      valid(w.end) &&
      (w.start[0] !== w.end[0] || w.start[1] !== w.end[1]),
  );
  const polygons = (source.rooms || [])
    .map((r) => r?.polygon)
    .filter((p) => Array.isArray(p) && p.length >= 3 && p.every(valid));
  const pts = polygons.flat().concat(walls.flatMap((w) => [w.start, w.end]));
  let markup = '<span class="sp-thumb sp-thumb-empty">暂无户型</span>';
  if (pts.length) {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const [x, y] of pts) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const pad = Math.max(right - left, bottom - top, 0.2) * 0.07;
    const bounds = [left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad];
    const point = (p) => p[0] + "," + p[1];
    const areas = polygons
      .map((p) => '<polygon points="' + p.map(point).join(" ") + '"/>')
      .join("");
    const paths = walls.map((w) => "M" + point(w.start) + "L" + point(w.end)).join("");
    markup =
      '<span class="sp-thumb" aria-hidden="true"><svg viewBox="' +
      bounds.join(" ") +
      '" preserveAspectRatio="xMidYMid meet"><g class="sp-thumb-areas">' +
      areas +
      '</g><path class="sp-thumb-walls" d="' +
      paths +
      '"/></svg></span>';
  }
  floorThumbs.set(source, markup);
  return markup;
}
function navButton(i, floor, meta) {
  return (
    '<button type="button" class="sp-nav" data-dest="' +
    i +
    '">' +
    floorThumbnail(floor) +
    '<span class="sp-navname"><strong>' +
    esc(floor.name) +
    "</strong><small>" +
    esc(meta) +
    '</small></span><span class="sp-next">' +
    icon("arrow") +
    "</span></button>"
  );
}
function navigation(host, callback) {
  host.onclick = (e) => {
    const el = e.target.closest("button[data-dest]");
    if (el) callback(Number(el.dataset.dest));
  };
}
const operating = new Set([
  "on",
  "active",
  "running",
  "playing",
  "recording",
  "streaming",
  "cleaning",
  "returning",
  "heating",
  "cooling",
  "washing",
  "drying",
  "已开启",
  "开启",
  "运行中",
  "工作中",
  "播放中",
  "录像中",
  "监看中",
  "清扫中",
  "回充中",
  "制冷中",
  "制热中",
  "洗涤中",
  "烘干中",
]);
const unavailable = (it) =>
  [it.state, it.rawState, it.stateText, it.displayStateText].some((v) =>
    ["unavailable", "unknown", "不可用", "未知"].includes(
      String(v ?? "")
        .trim()
        .toLowerCase(),
    ),
  );
function isOperating(item, ctx) {
  const category = displayType(item);
  if (unavailable(item) || ["sensor", "binary_sensor", "device_tracker"].includes(category))
    return false;
  const raw = String(item.displayStateText ?? item.stateText ?? item.state ?? item.rawState ?? "")
    .trim()
    .toLowerCase();
  // An open curtain is stationary until a motion state is reported.
  if (type(item) === "cover")
    return item.controlType === "readonly"
      ? ["opening", "closing", "正在打开", "正在关闭"].includes(raw)
      : !!ctx.getState(item)?.motion;
  if (item.controlType === "readonly") return operating.has(raw);
  return ctx.getState(item)?.on === true;
}
function sample(words) {
  return words.slice(0, 3).join("、") + (words.length > 3 ? " 等" : "");
}
function sidebar(aside, ctx, scoped, registry) {
  const { scope, project } = ctx;
  const home = scope === "home",
    roomView = scope === "room";
  const additional = home ? registry.filter((it) => it.floorIndex === -1) : [];
  const entries = [...scoped, ...additional];
  const keyOf = (it) => it.entityId || "item:" + it.floorIndex + ":" + it.id;
  const lights = entries.filter((it) => type(it) === "light");
  const lit = lights.filter(
    (it) =>
      !unavailable(it) &&
      (it.controlType === "readonly"
        ? operating.has(String(it.displayStateText ?? it.stateText ?? it.state).toLowerCase())
        : ctx.getState(it)?.on === true),
  );
  const roomName = (it) => project.floors[it.floorIndex]?.roomsById.get(it.roomId)?.name || "";
  let lightDetail;
  if (roomView) lightDetail = sample(lit.map((it) => title(it, ctx)));
  else {
    const byRoom = new Map();
    for (const it of lit) {
      const level = project.floors[it.floorIndex]?.name;
      const label =
        (home ? [level, roomName(it)].filter(Boolean).join(" / ") : roomName(it) || level) ||
        "未放置";
      byRoom.set(label, (byRoom.get(label) || 0) + 1);
    }
    lightDetail = sample(
      [...byRoom].sort((a, b) => b[1] - a[1]).map(([label, n]) => label + " " + n + " 盏"),
    );
  }
  const lightTargets = new Set(lights.map(keyOf)),
    ownerByEntity = new Map(
      registry.filter((it) => it.entityId && it.deviceId).map((it) => [it.entityId, it.deviceId]),
    );
  const active = new Map();
  for (const it of entries) {
    if (type(it) === "light" || lightTargets.has(keyOf(it)) || !isOperating(it, ctx)) continue;
    const owner = ownerByEntity.get(it.entityId) || it.deviceId || keyOf(it);
    if (!active.has(owner)) active.set(owner, it);
  }
  const activeNames = [...active.values()].map((it) => {
    const label = title(it, ctx),
      place = roomName(it);
    return !roomView && place && !label.includes(place) ? place + " · " + label : label;
  });
  const summary = [
    {
      id: "lit",
      label: "已亮灯光",
      icon: "light",
      value: lit.length,
      unit: "盏",
      detail: lightDetail,
    },
    {
      id: "active",
      label: "已开启设备",
      icon: "power",
      value: active.size,
      unit: "台",
      detail: sample(activeNames),
    },
  ];
  const bindings = createBindings(ctx, entries, summary, {
    keyOf,
    displayType,
    unavailable,
    readonlyValue,
    roomName,
    title: (it) => title(it, ctx),
  });
  renderSidebar(aside, ctx, bindings);
}
function render(ctx) {
  const { scope, project, inventory } = ctx;
  ctx = { ...ctx, fixtureTitles: project.floors.map((f) => f.namesByLamp) };
  const registry = ctx.homeInventory || inventory;
  const unplaced = registry.filter((it) => !it.positioned).length;
  const main = document.getElementById("homeDashboard"),
    aside = document.getElementById("inspector");
  if (!main || !aside) return;
  const projectId = JSON.stringify([
    project.id,
    project.name,
    project.floors.map((f) => [f.id, f.name]),
  ]);
  if (projectKey !== projectId) {
    projectKey = projectId;
    lists.clear();
  }
  main.hidden = scope !== "home";
  if (scope === "home") {
    main.innerHTML =
      '<div class="sp-homefloors">' +
      heading("楼层", project.floors.length + " 层") +
      '<div class="sp-floors"></div></div><div class="sp-homeall">' +
      heading("全屋设备", registry.length + " 台设备 · " + unplaced + " 台未放置") +
      '<div class="sp-all-list"></div></div>';
    const floorNav = main.querySelector(".sp-floors");
    floorNav.innerHTML =
      project.floors
        .map((fl, i) =>
          navButton(i, fl, (fl.rooms || []).length + " 个房间 · " + fl.entries.length + " 项设备"),
        )
        .join("") || '<p class="sp-empty">暂无楼层</p>';
    navigation(floorNav, (i) => ctx.goFloor(i));
    browser(
      main.querySelector(".sp-all-list"),
      "home",
      registry.map((_, i) => i),
      { ...ctx, inventory: registry },
      6,
    );
  } else main.replaceChildren();
  sidebar(aside, ctx, ctx.scopeEntries, registry);
}
export const renderScopePanels = (ctx) => {
  const previous = document.activeElement,
    main = document.getElementById("homeDashboard"),
    aside = document.getElementById("inspector");
  const key = JSON.stringify([
    ctx.project.id,
    ctx.project.name,
    ctx.scope,
    ctx.floor?.id,
    ctx.room?.id,
  ]);
  const sameScope = key === renderedScope;
  renderedScope = key;
  const host = main?.contains(previous) ? main : aside?.contains(previous) ? aside : null;
  // Keep keyboard position, panel scroll and search filters across a map-triggered state refresh.
  const page = document.scrollingElement;
  const rail = aside?.closest(".plan-device-rail");
  const scroll = [main, aside, rail, page].filter(Boolean).map((el) => [el, el.scrollTop]);
  let selector = "";
  if (sameScope && host && previous) {
    if (previous.dataset?.act && /^\d+$/.test(previous.dataset.i))
      selector = '[data-act="' + previous.dataset.act + '"][data-i="' + previous.dataset.i + '"]';
    else if (previous.matches("[data-skill]")) selector = "[data-skill]";
    else if (previous.matches("[data-quick]"))
      selector = '[data-quick="' + previous.dataset.quick + '"]';
    else if (previous.matches(".sp-tools input")) selector = ".sp-tools input";
    else if (previous.matches(".sp-tools select")) selector = ".sp-tools select";
    else if (previous.matches(".sp-unplaced input")) selector = ".sp-unplaced input";
  }
  const caret =
    selector === ".sp-tools input" ? [previous.selectionStart, previous.selectionEnd] : null;
  render(ctx);
  if (sameScope) {
    let next = selector ? host.querySelector(selector) : null;
    if (next && !next.disabled) {
      next.focus({ preventScroll: true });
      if (caret) next.setSelectionRange(...caret);
    }
    for (const [el, top] of scroll) if (el.scrollTop !== top) el.scrollTop = top;
  } else if (document.body.dataset.phone) {
    // 不把上个房间的快捷操作滚动位置带到下个房间。
    for (const el of [rail, main, page, document.querySelector(".key-types")])
      if (el) el.scrollTop = 0;
  }
};
