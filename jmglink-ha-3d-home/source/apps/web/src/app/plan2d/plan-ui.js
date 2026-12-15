import { $, map, labels, narrow, paintIcons, bindMapNavigation } from "./page-common.js";
let raw,
  entityMap,
  visibleEntities,
  choices = [],
  connected = false,
  route = "";
function post(type, payload) {
  parent.postMessage(
    { channel: "home3d:plan", type, payload: { projectId: project.id, ...payload } },
    location.origin,
  );
}
const dom = {
  art: $("#art"),
  geometry: $("#geometry"),
  points: $("#points"),
  routes: $("#routes"),
  door: $("#entrance"),
  board: $("#board"),
  home: $("#homeDashboard"),
  project: $("#demoPick"),
  crumbs: $(".breadcrumb"),
  total: $("#roomTotal"),
  hint: $("#mapHint"),
  notice: $("#mapNotice"),
};
const safe = (value) =>
  String(value ?? "").replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c],
  );
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const numberId = (value, max) =>
  Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) < max ? Number(value) : 0;
let floorIndex = 0,
  project,
  floor,
  room = null,
  scope = "home",
  frame,
  groups = [],
  visibleLamps = [],
  visibleDevices = [],
  layoutKey = "";
let full = [0, 0, 10, 10],
  cx = 5,
  cy = 5,
  zoom = 1,
  suppressClick = false,
  scopeEntries = [];

bindMapNavigation({
  view,
  viewport: () => ({ cx, cy, zoom }),
  pan: (x, y) => {
    cx = x;
    cy = y;
  },
  suppress: (value) => {
    suppressClick = value;
    if (value) lastGround = null;
  },
});
function prepare(raw) {
  const inventory = [],
    placements = [];
  const registry = raw.registry || [],
    entities = raw.entities || [];
  const floors = raw.floors.map((source, index) => {
    const data = window.derivePlan(source, (item) => window.isPlanDevice(item, registry, entities));
    const rows = window
      .planInventory(source, data, entities, registry)
      .map((item) => ({ ...item, floorIndex: index }));
    placements.push(...rows);
    const entries = rows.filter((item) => window.isPlanDevice(item));
    const fixtures = new Map(entries.filter((item) => item.fixture).map((item) => [item.id, item]));
    data.lamps = data.lamps.filter((lamp) => fixtures.has(lamp.id)).map((lamp) => fixtures.get(lamp.id));
    inventory.push(...entries);
    const polygons = new Map(source.rooms?.map((r) => [r.id, r.polygon]) || []);
    const roomsById = new Map(data.rooms.map((r) => [r.id, r]));
    const namesByLamp = new Map(
      data.lamps.map((l, i) => [l.id, (l.baseName || l.name) + " · " + String(i + 1).padStart(2, "0")]),
    );
    return { ...data, source, index, entries, polygons, roomsById, namesByLamp };
  });
  const assignRoom = (item, roomId) => {
    item.roomId = roomId;
  };
  const homeInventory = window
    .wholeHomeInventory(placements, registry, entities, raw.floors, assignRoom)
    .filter((item) => window.isPlanDevice(item));
  for (const item of homeInventory) {
    if (item.placedCount !== 0 || !floors[item.floorIndex]) continue;
    floors[item.floorIndex].entries.push(item);
    inventory.push(item);
  }
  const planPanels = Array.isArray(raw.planPanels)
    ? window.panelSchema.normalizePlanPanels(raw.planPanels, floors)
    : undefined;
  return {
    id: raw.id,
    version: raw.version,
    planPanels,
    name: String(raw.name || "我的家"),
    floors,
    inventory,
    homeInventory,
  };
}
function anchor(text, route, current = false) {
  return current
    ? `<span aria-current="page">${safe(text)}</span>`
    : `<a href="#${route}">${safe(text)}</a>`;
}
function navigate(next) {
  lastGround = null;
  route = next;
  renderRoute();
}
dom.crumbs.addEventListener("click", (event) => {
  const link = event.target.closest('a[href^="#/"]');
  if (!link) return;
  event.preventDefault();
  navigate(link.getAttribute("href").slice(1));
});
function goFloor(index) {
  navigate(`/plan/floor/${index}`);
}
function goRoom(id, index = floorIndex) {
  const n = project.floors[index]?.rooms.findIndex((r) => r.id === id);
  if (n >= 0) navigate(`/plan/floor/${index}/room/${n}`);
}
const scopeBar = $(".scope-index"),
  scopeChoices = $("#scopeChoices");
const lastFloor = new WeakMap(),
  lastRoom = new WeakMap();
let menuTrigger = null,
  menuAfterRoute = null;
function currentRoomIndex() {
  const index = floor?.rooms.findIndex((r) => r.id === lastRoom.get(floor));
  return index >= 0 ? index : 0;
}
function syncPickers() {
  updateChoices();
  for (const button of scopeBar.querySelectorAll("button")) {
    const level = button.dataset.level;
    button.setAttribute("aria-pressed", String(level === scope));
    if (level === "home") continue;
    const picked = level === "floor" ? floor : floor?.rooms[currentRoomIndex()];
    button.disabled = !picked;
    const value = picked?.name || (level === "room" ? "暂无房间" : "暂无楼层");
    button.querySelector("strong").textContent = value;
    button.title = value;
  }
}
function updateChoices() {
  if (!project) return;
  const list = choices.some((p) => p.id === project.id) ? choices : [project, ...choices];
  dom.project.replaceChildren(...list.map((p) => new Option(p.name, p.id)));
  dom.project.disabled = list.length <= 1;
  dom.project.value = project.id;
}
dom.project.onchange = () => {
  const id = dom.project.value;
  dom.project.value = project.id;
  post("project", { id });
};
function closeChoices(restoreFocus = false) {
  if (!menuTrigger) return;
  const trigger = menuTrigger;
  menuTrigger = null;
  scopeChoices.hidden = true;
  trigger.setAttribute("aria-expanded", "false");
  if (restoreFocus) trigger.focus({ preventScroll: true });
}
function positionChoices() {
  if (!menuTrigger) return;
  const bounds = menuTrigger.getBoundingClientRect();
  const gap = 6,
    padding = 8,
    above = bounds.top - gap - padding,
    below = innerHeight - bounds.bottom - gap - padding;
  const upward = below < 160 && above > below;
  scopeChoices.style.maxHeight = Math.min(300, Math.max(60, upward ? above : below)) + "px";
  scopeChoices.style.left =
    Math.max(
      padding,
      Math.min(bounds.left, document.documentElement.clientWidth - scopeChoices.offsetWidth - padding),
    ) + "px";
  scopeChoices.style.top =
    (upward ? Math.max(padding, bounds.top - gap - scopeChoices.offsetHeight) : bounds.bottom + gap) + "px";
}
function showChoices(button) {
  closeChoices();
  const level = button.dataset.level,
    rows = level === "floor" ? project.floors : floor.rooms;
  if (!rows.length) return;
  const selected = level === "floor" ? floorIndex : currentRoomIndex();
  scopeChoices.replaceChildren(
    ...rows.map((entry, i) => {
      const option = document.createElement("button");
      option.type = "button";
      option.tabIndex = -1;
      option.dataset.index = String(i);
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(i === selected));
      option.textContent = entry.name;
      return option;
    }),
  );
  menuTrigger = button;
  button.setAttribute("aria-expanded", "true");
  scopeChoices.setAttribute("aria-label", level === "floor" ? "选择楼层" : floor.name + "的房间");
  scopeChoices.hidden = false;
  positionChoices();
  const option = scopeChoices.children[selected];
  option.focus({ preventScroll: true });
  scopeChoices.scrollTop = Math.max(0, option.offsetTop - scopeChoices.clientHeight / 2);
}
function selectLevel(button) {
  if (!button || button.disabled) return;
  if (menuTrigger === button) {
    closeChoices(true);
    return;
  }
  closeChoices();
  const level = button.dataset.level;
  if (level === "home") {
    if (scope !== "home") navigate(`/plan/home/${floorIndex}`);
    return;
  }
  if (scope === level) {
    showChoices(button);
    return;
  }
  const path = `/plan/floor/${floorIndex}` + (level === "room" ? "/room/" + currentRoomIndex() : "");
  menuAfterRoute = { hash: "#" + path, button };
  navigate(path);
}
scopeBar.onclick = (event) => selectLevel(event.target.closest("button"));
scopeBar.onkeydown = (event) => {
  if (event.key === "ArrowDown" && event.target.matches("[aria-haspopup]")) {
    event.preventDefault();
    selectLevel(event.target);
  }
};
scopeChoices.onclick = (event) => {
  const option = event.target.closest('[role="option"]');
  if (!option || !menuTrigger) return;
  const level = menuTrigger.dataset.level,
    index = Number(option.dataset.index);
  closeChoices(true);
  if (level === "floor") goFloor(index);
  else goRoom(floor.rooms[index].id);
};
scopeChoices.onkeydown = (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeChoices(true);
    return;
  }
  if (event.key === "Tab") {
    closeChoices(true);
    return;
  }
  const options = Array.from(scopeChoices.children),
    i = options.indexOf(document.activeElement);
  const next = {
    ArrowDown: (i + 1) % options.length,
    ArrowUp: (i + options.length - 1) % options.length,
    Home: 0,
    End: options.length - 1,
  };
  if (Object.hasOwn(next, event.key)) {
    event.preventDefault();
    options[next[event.key]].focus();
  }
};
document.addEventListener("pointerdown", (e) => {
  if (menuTrigger && !scopeChoices.contains(e.target) && !menuTrigger.contains(e.target)) closeChoices();
});
// 旋转时 resize 可能先于媒体查询触发，等层级选择器移动到新位置后再对齐。
window.addEventListener("resize", () => {
  if (menuTrigger) requestAnimationFrame(positionChoices);
});
window.addEventListener(
  "scroll",
  (e) => {
    if (e.target !== scopeChoices) positionChoices();
  },
  true,
);
function renderRoute() {
  closeChoices();

  const bits = route.split("/");
  bits.shift();
  floorIndex = numberId(bits[2] ?? lastFloor.get(project) ?? 0, project.floors.length);
  floor = project.floors[floorIndex];
  room =
    bits[1] === "floor" && bits[3] === "room" && /^\d+$/.test(bits[4] || "")
      ? floor?.rooms[Number(bits[4])] || null
      : null;
  scope = bits[1] === "floor" && floor ? (room ? "room" : "floor") : "home";
  lastFloor.set(project, floorIndex);
  if (room) lastRoom.set(floor, room.id);
  frame = null;
  if (room) {
    floor.frames ??= window.deriveRoomFrames(floor.source);
    frame = floor.frames[room.id];
  }
  const building = scope === "home";
  document.body.dataset.scope = scope;
  $("h1").textContent = building ? "全屋设备" : room ? room.name + "平面图" : floor.name + "平面图";
  document.title = $("h1").textContent + " · 3DHome";
  const base = "/plan",
    crumb = [anchor("全屋设备", base + "/home/" + floorIndex, building)];
  if (!building) crumb.push(anchor(floor.name, base + "/floor/" + floorIndex, !room));
  if (room) crumb.push(anchor(room.name, "", true));
  dom.crumbs.innerHTML = '<span data-icon="home"></span>' + crumb.join('<span class="slash">/</span>');
  paintIcons(dom.crumbs);
  syncPickers();
  dom.home.hidden = !building;
  dom.board.hidden = building;
  $(".mapfoot").hidden = building;
  scopeEntries = building
    ? project.inventory
    : room
      ? floor.entries.filter((item) => item.roomId === room.id)
      : floor.entries;
  $(".overview small").textContent = building ? "项目视图" : room ? "房间视图" : "楼层视图";
  if (!building) {
    dom.geometry.innerHTML = frame?.svg ?? (floor.svg ??= window.planGeometry(floor.source));
    const a = frame?.angle || 0;
    dom.art.setAttribute("transform", a ? `rotate(${a} ${frame.cx} ${frame.cy})` : "");
    visibleLamps = room ? floor.lamps.filter((l) => l.roomId === room.id) : floor.lamps;
    full = frame?.bounds || floor.bounds;
    zoom = 1;
    cx = full[0] + full[2] / 2;
    cy = full[1] + full[3] / 2;
    visibleDevices = scopeEntries.filter(
      (item) => item.positioned && Number.isFinite(item.x) && Number.isFinite(item.y),
    );
    layoutKey = "";
    dom.routes.innerHTML = visibleLamps
      .map((l, i) =>
        l.path
          ? `<${l.path.shape === "ring" ? "polygon" : "polyline"} class="strip" data-path="${i}" role="button" tabindex="0" aria-controls="plan-light-dock" points="${l.path.points.map((p) => p.join(",")).join(" ")}"/>`
          : "",
      )
      .join("");
    labels.innerHTML = room
      ? ""
      : floor.rooms
          .map(
            (r, i) =>
              `<g class="map-label" data-ridx="${i}" role="button" tabindex="0" aria-label="进入${safe(r.name)}" transform="translate(${r.x} ${r.y})"><g class="caption"><rect rx="4"/><text>${safe(r.name)}</text></g></g>`,
          )
          .join("");

    const door = frame?.door;
    if (door) {
      const theta = (a * Math.PI) / 180,
        dx = door[0] - frame.cx,
        dy = door[1] - frame.cy;
      dom.door.innerHTML = `<g transform="translate(${frame.cx + dx * Math.cos(theta) - dy * Math.sin(theta)} ${frame.cy + dx * Math.sin(theta) + dy * Math.cos(theta)})"><g class="entry-tag"><path d="M0 0l-4 5h8z"/><rect x="-18" y="5" width="36" height="16" rx="4"/><text y="17">入口</text></g></g>`;
    } else dom.door.replaceChildren();
    dom.notice.textContent = !floor.hasGeometry
      ? "这层还没有户型或设备点位"
      : room && !door
        ? "未标注入口，沿用楼层朝向"
        : "";
    dom.notice.hidden = !dom.notice.textContent;
    dom.hint.textContent = room ? "点灯切换开关，点其他设备展开面板" : "点灯切换，点家电展开，双击地面进入房间";
    const unplaced = scopeEntries.length - visibleDevices.length;
    dom.total.textContent =
      (room ? "" : floor.rooms.length + " 个房间 · ") +
      visibleDevices.length +
      " 个设备点位" +
      (unplaced ? " · " + unplaced + " 个未定位" : "");
    view();
  }
  renderPanels();
  post("area", { scope, floorId: floor?.id, roomId: room?.id });
  const requestedMenu = menuAfterRoute;
  menuAfterRoute = null;
  if (requestedMenu?.hash === "#" + route) showChoices(requestedMenu.button);
}
function getState(item) {
  return {
    on: item.on === true,
    value: Number.isFinite(item.value) ? item.value : 0,
    motion: item.motion || "",
  };
}
function setState(item, change) {
  applyChanges([{ item, change }]);
}
function applyChanges(updates) {
  if (!connected) {
    window.notifyPlan("请先连接 Home Assistant");
    return;
  }
  post("control", {
    version: project.version,
    updates: updates.map(({ item: { entityId, controlType, floorIndex }, change }) => ({
      item: { entityId, controlType, floorIndex },
      change,
    })),
  });
}
function renderPanels() {
  const wholeHome = scope === "home";
  window.planDeviceMarkers.legend(
    $(".device-key"),
    wholeHome ? project.homeInventory : scopeEntries,
    wholeHome ? "全屋" : room?.name || floor.name,
    wholeHome,
    connected ? entityMap : null,
  );
  window.renderScopePanels({
    scope,
    project,
    floor,
    room,
    scopeEntries,
    inventory: project.inventory,
    homeInventory: project.homeInventory,
    getEntity: (row) => entityMap.get(row.entityId),
    connected,
    getState,
    setState,
    inspectDevices,
    applyChanges,
    goFloor,
  });
}
function deviceLabel(item) {
  const level = project.floors[item.floorIndex];
  const roomName = level?.roomsById.get(item.roomId)?.name || "未分房间";
  const fallback = item.kind === "climate" && item.name === "温控设备" ? "空调" : item.name;
  return {
    name: level?.namesByLamp.get(item.id) || fallback || "设备",
    roomName: level ? level.name + " / " + roomName : "未放置",
  };
}
function inspectDevices(items, trigger) {
  if (!items.length) return;
  const bounds = trigger?.getBoundingClientRect();
  post("inspect", {
    anchorY: bounds && window.scrollY + bounds.top + bounds.height / 2,
    version: project.version,
    items: items.map((item) => ({
      entityId: item.entityId,
      floorIndex: item.floorIndex,
      id: item.id,
      ...deviceLabel(item),
    })),
  });
}
function paintStates() {
  window.planDeviceMarkers.sync(dom.points, groups, getState, deviceLabel);
  for (const path of dom.routes.children) {
    const lamp = visibleLamps[Number(path.dataset.path)];
    const { name, roomName } = deviceLabel(lamp);
    const on = getState(lamp).on;
    path.classList.toggle("on", on);
    path.setAttribute("aria-label", roomName + " · " + name);
    if (lamp.controlType === "light") path.setAttribute("aria-pressed", String(on));
  }
}
function mapAction(target) {
  const button = target.closest("[data-group]"),
    label = target.closest("[data-ridx]"),
    route = target.closest("[data-path]");
  if (button || route) {
    // 同坐标的设备保持原顺序，父页核对当前区域后再决定显示选择器或面板。
    const members = button
      ? groups[Number(button.dataset.group)]?.items ?? []
      : [visibleLamps[Number(route.dataset.path)]].filter(Boolean);
    inspectDevices(members, button || route);
  } else if (label && scope === "floor") goRoom(floor.rooms[Number(label.dataset.ridx)].id);
}
// 触屏浏览器可能把 click 吸附到附近的按钮。用实际接触点查找 SVG 绘制的形状，
// 不靠按钮包围盒或最近的设备推断。手指按下、抬起必须在同一个设备上。
function mapPoint(point) {
  const node = document.elementFromPoint(point.clientX, point.clientY);
  return node && map.contains(node) ? node : null;
}
const mapControl = "[data-group],[data-path],[data-ridx]";
let contact = null;
let lastGround = null;
map.addEventListener("pointerdown", (e) => {
  contact = e.pointerType === "touch" || e.pointerType === "pen"
    ? { start: e.isPrimary ? mapPoint(e) : null, down: e } : null;
});
map.addEventListener("touchstart", (e) => {
  const down = e.touches.length === 1 ? e.touches[0] : null;
  if (!down) lastGround = null;
  contact = { start: down ? mapPoint(down) : null, down, touch: true };
}, { passive: true });
map.addEventListener("pointerup", (e) => {
  if (contact && !contact.touch) {
    contact.end = mapPoint(e);
    contact.up = e;
  }
});
map.addEventListener("touchend", (e) => {
  if (contact?.touch && e.changedTouches.length) {
    contact.up = e.changedTouches[0];
    contact.end = mapPoint(contact.up);
  }
}, { passive: true });
function cancelContact() {
  contact = { start: null };
  lastGround = null;
}
map.addEventListener("pointercancel", cancelContact);
map.addEventListener("touchcancel", cancelContact, { passive: true });
function clickHit(event) {
  const tap = contact;
  contact = null;
  const touchClick = event.pointerType === "touch" || event.sourceCapabilities?.firesTouchEvents;
  if (!tap) return { target: touchClick ? mapPoint(event) : event.target, groundPoint: touchClick ? event : null };
  if (event.detail === 0 && !event.pointerType && !event.sourceCapabilities?.firesTouchEvents)
    return { target: event.target };
  if (!tap.start || !tap.end || !map.contains(tap.start)) return {};
  const control = tap.start.closest(mapControl);
  if (control && control !== tap.end.closest(mapControl)) return {};
  // Some mobile browsers emit a plain MouseEvent after a real touch. Trust the
  // validated contact instead of requiring a pointerType on that click.
  const startRoom = tap.start.closest("[data-room]")?.dataset.room;
  const endRoom = tap.end.closest("[data-room]")?.dataset.room;
  const groundPoint = startRoom && startRoom === endRoom && !tap.end.closest(mapControl) &&
    Math.hypot(tap.up.clientX - tap.down.clientX, tap.up.clientY - tap.down.clientY) < 12
    ? tap.up : null;
  return { target: tap.start, groundPoint };
}
map.addEventListener("click", (e) => {
  const { target, groundPoint } = clickHit(e);
  if (suppressClick || !target) {
    suppressClick = false;
    lastGround = null;
    return;
  }
  if (target.closest(mapControl)) {
    lastGround = null;
    mapAction(target);
    return;
  }
  const surface = target.closest("[data-room]");
  if (surface && (scope === "floor" || scope === "room")) {
    post("dismiss-device", { version: project.version });
  }
  if (scope === "floor" && surface && groundPoint) {
    const { clientX: x, clientY: y } = groundPoint;
    const id = surface.dataset.room,
      now = performance.now();
    if (
      lastGround &&
      lastGround.id === id &&
      now - lastGround.time < 460 &&
      Math.hypot(x - lastGround.x, y - lastGround.y) < 22
    ) {
      lastGround = null;
      goRoom(id);
    } else lastGround = { id, time: now, x, y };
  } else lastGround = null;
});
map.addEventListener("dblclick", (e) => {
  const surface = e.target.closest("[data-room]");
  if (scope === "floor" && surface) {
    e.preventDefault();
    goRoom(surface.dataset.room);
  }
});
map.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (!e.repeat) mapAction(e.target);
  }
});
function view() {
  if (scope === "home") return;
  const w = full[2] / zoom,
    h = full[3] / zoom;
  cx = clamp(cx, full[0] + w / 2, full[0] + full[2] - w / 2);
  cy = clamp(cy, full[1] + h / 2, full[1] + full[3] - h / 2);
  map.setAttribute("viewBox", [cx - w / 2, cy - h / 2, w, h].join(" "));
  const px = Math.min(map.clientWidth / w, map.clientHeight / h);
  if (!(px > 0)) return;

  const maxLength = Math.min(120, map.clientWidth * 0.25) / px;
  const unit = Math.pow(10, Math.floor(Math.log10(maxLength)));
  const metric = unit * ([5, 2, 1].find((n) => n * unit <= maxLength) || 1);
  $("#scale-line").style.width = metric * px + "px";
  $(".scale").lastChild.textContent = " " + Number(metric.toPrecision(3)) + " m";
  dom.board.classList.toggle("zoomed", zoom > 1);
  $("#zplus").disabled = zoom >= 5;
  $("#zminus").disabled = zoom <= 1;
  $("#zreset").disabled = zoom === 1;
  const showNames = $("#showLabels").checked && !room;
  const key = [px, narrow.matches, showNames].join("/");
  if (layoutKey !== key) {
    layoutKey = key;
    const labelBoxes = showNames
      ? floor.rooms.map((r) => ({
          roomId: r.id,
          x: r.x,
          y: r.y,
          width: Math.min(130, r.name.length * (r.compact ? 10 : 12) + 8),
          height: 16,
        }))
      : [];
    groups = window.planMarkerLayout({
      items: visibleDevices,
      rooms: floor.rooms,
      polygons: floor.polygons,
      px,
      angle: frame?.angle || 0,
      roomId: room?.id,
      narrow: narrow.matches,
      labels: labelBoxes,
    });
    if (showNames)
      for (const node of labels.children) {
        const index = Number(node.dataset.ridx),
          r = floor.rooms[index],
          box = labelBoxes[index],
          offset = groups.labelOffsets[index];
        node.style.display = offset.hidden ? "none" : "";
        const caption = node.firstElementChild,
          rect = caption.firstElementChild,
          text = caption.lastElementChild;
        caption.setAttribute(
          "transform",
          "scale(" + 1 / px + ") translate(" + offset.dx + " " + offset.dy + ")",
        );
        rect.setAttribute("width", box.width);
        rect.setAttribute("x", -box.width / 2);
        rect.setAttribute("y", -8);
        rect.setAttribute("height", 16);
        text.style.fontSize = (r.compact ? 10 : 12) + "px";
        text.textContent = r.name.length > 9 ? r.name.slice(0, 8) + "…" : r.name;
      }
    window.planDeviceMarkers.draw(dom.points, groups, px, frame?.angle || 0);
    paintStates();
  }
  dom.door.querySelector(".entry-tag")?.setAttribute("transform", `scale(${1 / px})`);
}
$("#zplus").onclick = () => {
  zoom = Math.min(5, zoom * 1.5);
  view();
};
$("#zminus").onclick = () => {
  zoom = Math.max(1, zoom / 1.5);
  view();
};
$("#zreset").onclick = () => {
  zoom = 1;
  view();
};
map.addEventListener("dblclick", (e) => e.preventDefault());
new ResizeObserver(view).observe(map);

function loadSnapshot(payload) {
  const keepArea = project?.id === payload.project.id;
  const previous = keepArea ? { scope, floorId: floor?.id, roomId: room?.id } : payload.initialArea;
  raw = { ...payload.project, entities: payload.entities, registry: payload.registry };
  entityMap = new Map(raw.entities.map((e) => [e.entityId, e]));
  project = prepare(raw);
  visibleEntities = new Set([...project.inventory, ...project.homeInventory].map((row) => row.entityId));
  const index = Math.max(
    0,
    project.floors.findIndex((f) => f.id === previous?.floorId),
  );
  const child = project.floors[index]?.rooms.findIndex((r) => r.id === previous?.roomId);
  const detail = previous?.scope === "room" && child >= 0 ? "/room/" + child : "";
  navigate(previous?.scope === "home" ? "/plan/home/" + index : "/plan/floor/" + index + detail);
}

// Reuse the current floor geometry, zoom, focus and open inspector when HA reports state.
// A change of availability requires re-evaluating the allowed controls and bindings.
function refreshStates({ changed, removed }) {
  let rebuild = false;
  const updates = new Map();
  const offline = (e) => !e || e.available === false || ["unknown", "unavailable"].includes(e.state);
  for (const record of changed) {
    if (!visibleEntities.has(record.entityId)) continue;
    if (offline(entityMap.get(record.entityId)) !== offline(record)) rebuild = true;
    entityMap.set(record.entityId, record);
    updates.set(record.entityId, record);
  }
  for (const key of removed) {
    entityMap.delete(key);
    if (visibleEntities.has(key)) rebuild = true;
  }
  if (rebuild) {
    loadSnapshot({ project: raw, entities: [...entityMap.values()], registry: raw.registry });
    return;
  }
  if (!updates.size) return;
  let dirty = false;
  for (const row of [...project.inventory, ...project.homeInventory]) {
    const record = updates.get(row.entityId);
    if (!record) continue;
    dirty = true;
    const state = record.available === false ? "unavailable" : record.state;
    const attributes = record.attributes ?? {};
    const kind = row.controlType;
    if (kind === "readonly") {
      const label =
        {
          unknown: "未知",
          unavailable: "不可用",
          on: "已开启",
          off: "已关闭",
          idle: "待机",
          running: "运行中",
          washing: "洗涤中",
          paused: "已暂停",
          playing: "播放中",
        }[state] || String(state);
      row.stateText = label;
      if (row.displayStateText !== undefined) row.displayStateText = label;
    } else if (kind === "cover") {
      row.motion = ["opening", "closing"].includes(state) ? state : "";
      row.on = state === "open" || !!row.motion;
      row.value = Number.isFinite(attributes.current_position)
        ? attributes.current_position
        : row.on
          ? 100
          : 0;
    } else if (kind === "climate") {
      row.on = ["cool", "heat", "heat_cool", "dry", "fan_only", "auto"].includes(state);
      if (Number.isFinite(attributes.temperature)) row.value = attributes.temperature;
    } else {
      row.on = state === "on";
      if (kind === "light" && Number.isFinite(attributes.brightness))
        row.value = Math.round((attributes.brightness * 100) / 255);
    }
  }
  if (!dirty) return;
  if (scope !== "home") paintStates();
  renderPanels();
}
window.addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.source !== parent || event.data?.channel !== "home3d:plan")
    return;
  const { type, payload } = event.data;
  if (type === "project") loadSnapshot(payload);
  if (type === "choices") {
    choices = payload;
    updateChoices();
  }
  if (type === "states" && project) refreshStates(payload);
  if (type === "notice") window.notifyPlan(payload);
  if (type === "connection") {
    const wasConnected = connected;
    connected = Boolean(payload.online && payload.gateway);
    if (project && connected !== wasConnected) renderPanels();
    const label = $("#connectionStatus");
    label.textContent = connected ? "已连接" : payload.gateway ? "HA 未连接" : "连接中断";
    label.dataset.connected = String(connected);
  }
});
