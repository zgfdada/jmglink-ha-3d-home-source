import {
  projectPoint,
  contains,
  curtainRoom,
} from "../../../../../packages/schema/src/plan-room-assignment.js";
import { placementIdentity } from "../../../../../packages/schema/src/plan-device-identity.js";
/* A placement is a visible object. Its entity is the shared control identity. */
const list = (value) => (Array.isArray(value) ? value : []);
const words = (value, fallback = "") =>
  typeof value === "string" && value.trim()
    ? value.trim().replace(/\s+/g, " ").slice(0, 120)
    : fallback;
const identifier = (value, fallback) =>
  typeof value === "string" && value.trim() ? value.trim() : fallback;
const finite = Number.isFinite;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const observedState = (entity) =>
  entity?.available === false ? "unavailable" : words(entity?.state, "unavailable");
const kindNames = {
  light: "灯具",
  switch: "开关",
  input_boolean: "开关",
  cover: "窗帘",
  climate: "温控设备",
  sensor: "传感器",
  binary_sensor: "状态传感器",
  camera: "摄像头",
  lock: "门锁",
  fan: "风扇",
  media_player: "媒体设备",
  alarm_control_panel: "安防主机",
  vacuum: "扫地机",
  custom: "自定义设备",
};
const safeUnits = new Set([
  "°C",
  "℃",
  "°F",
  "%",
  "W",
  "kW",
  "kWh",
  "Wh",
  "V",
  "A",
  "mA",
  "Hz",
  "lx",
  "lm",
  "hPa",
  "Pa",
  "ppm",
  "dB",
  "mm",
  "cm",
  "m",
  "L",
  "m³",
  "kPa",
  "µg/m³",
  "mg/m³",
  "kB/s",
  "MB/s",
  "kbit/s",
  "Mbit/s",
  "s",
  "min",
  "h",
]);
const statusNames = {
  on: "已开启",
  off: "已关闭",
  unknown: "未知",
  unavailable: "不可用",
  open: "已打开",
  closed: "已关闭",
  idle: "待机",
  recording: "录像中",
  streaming: "监看中",
  playing: "播放中",
  paused: "已暂停",
  locked: "已上锁",
  unlocked: "已解锁",
  standby: "待机",
  home: "在家",
  not_home: "离家",
  active: "工作中",
  inactive: "空闲",
  detected: "已检测",
  clear: "正常",
  cleaning: "清扫中",
  docked: "已回充",
  armed_home: "在家布防",
  armed_away: "离家布防",
  disarmed: "已撤防",
};
function entitySummary(entity, kind) {
  const raw = entity?.state;
  const state = typeof raw === "number" && finite(raw) ? String(raw) : words(raw);
  if (Object.hasOwn(statusNames, state)) return statusNames[state];
  if (/^[+-]?\d+(?:\.\d+)?$/.test(state)) {
    const unit = entity?.attributes?.unit_of_measurement;
    return state + (safeUnits.has(unit) ? " " + unit : "");
  }
  return state || (kind === "camera" ? "暂无状态" : "暂无读数");
}
function planInventory(floor, derived, entityArray, registry) {
  const entities = new Map(list(entityArray).map((e) => [e?.entityId, e]));
  const roomIds = new Set(derived.rooms.map((r) => r.id));
  const polygons = new Map(
    list(floor.rooms)
      .filter(
        (r) =>
          r &&
          roomIds.has(r.id) &&
          Array.isArray(r.polygon) &&
          r.polygon.every((p) => Array.isArray(p) && finite(p[0]) && finite(p[1])),
      )
      .map((r) => [r.id, r.polygon]),
  );

  function roomAt(rid, point, cover) {
    if (roomIds.has(rid)) return rid;
    if (!point) return null;

    const containing = derived.rooms.filter(
      (r) => polygons.has(r.id) && contains(point, polygons.get(r.id)),
    );
    if (containing.length === 1) return containing[0].id;
    if (!cover) return null;
    const candidate = curtainRoom(cover, point, polygons);
    return candidate && (!containing.length || containing.some((r) => r.id === candidate))
      ? candidate
      : null;
  }
  const lamps = derived.lamps;
  const lampById = new Map(lamps.map((l) => [l.id, l]));
  const unclaimed = new Set(lamps);
  const ids = new Set(lamps.map((l) => l.id));
  const rows = [];
  function nextId(raw) {
    let id = raw,
      seq = 2;
    while (ids.has(id)) id = raw + "~" + seq++;
    ids.add(id);
    return id;
  }
  function appendLamp(lamp, name) {
    const positioned = unclaimed.delete(lamp);
    const entity = entities.get(lamp.entityId);
    const modes = list(entity?.attributes?.supported_color_modes);
    const dimmable =
      lamp.dimmable &&
      lamp.entityId.startsWith("light.") &&
      !(modes.length && modes.every((mode) => mode === "onoff"));
    const observed = observedState(entity);
    const writable = /^(light|switch)\./.test(lamp.entityId) && ["on", "off"].includes(observed);
    const brightness = entity?.attributes?.brightness;
    rows.push({
      ...lamp,
      on: observed === "on",
      value: finite(brightness) ? Math.round((clamp(brightness, 0, 255) * 100) / 255) : 100,
      controlType: writable ? "light" : "readonly",
      ...(!writable && { stateText: statusNames[observed] || "不可用" }),
      name: name || lamp.name,
      kind: "light",
      fixture: true,
      dimmable,
      positioned,
    });
  }
  for (const [index, d] of list(floor.devices).entries()) {
    if (!d) continue;
    const base = identifier(d.id, "device-" + (index + 1));
    const key = identifier(
      d.entityId,
      identifier(d.primaryEntityId, "fixture:" + derived.id + ":" + base),
    );
    const entity = entities.get(key),
      domain = key.split(".")[0];
    const direct =
      d.kind === "light" || domain === "light" || /^(switch\.)?light\./.test(d.modelId || "");
    function addLamp(item, childIndex) {
      const child = childIndex !== undefined;
      const rawId = child ? base + "/" + identifier(item.id, "fixture-" + (childIndex + 1)) : base;
      const name = child
        ? words(item.label, words(item.name))
        : words(entity?.name, words(item.name, words(item.label)));
      const pos = projectPoint(item);
      const shape = item.lightStrip;
      const pathOnly =
        !pos &&
        list(shape?.points).length >= (shape?.shape === "ring" ? 3 : 2) &&
        list(shape?.points).every((p) => Array.isArray(p) && finite(p[0]) && finite(p[1]));
      const exact = lampById.get(rawId);
      const lamp =
        (pos || pathOnly) &&
        (unclaimed.has(exact) && exact.entityId === key
          ? exact
          : lamps.find(
              (l) => unclaimed.has(l) && l.entityId === key && l.id.startsWith(rawId + "~"),
            ));
      if (lamp) {
        appendLamp(lamp, name);
        return;
      }
      if (pos || pathOnly) return;
      appendLamp({
        id: nextId(rawId),
        name: name || (child ? "灯具 " + (childIndex + 1) : "灯具"),
        entityId: key,
        roomId: roomAt(item.roomId, null),
        dimmable: !child && d.kind !== "switch",
      });
    }
    if (direct) addLamp(d);
    else if (!list(d.controlledLightFixtures).length) {
      const kind = words(d.kind, key.startsWith("fixture:") ? "custom" : domain);
      const point = projectPoint(d),
        roomId = roomAt(d.roomId, point, kind === "cover" ? d : null);
      const name = words(entity?.name, words(d.name, words(d.label, kindNames[kind] || "设备")));
      const observed = observedState(entity),
        offline = observed === "unavailable" || observed === "unknown";
      const switchDomains = ["switch", "input_boolean"];
      let type = "readonly";
      if (!offline) {
        if (domain === kind && (kind === "cover" || kind === "climate")) type = kind;
        if (domain === "fan" && kind === "fan") type = "toggle";
        if (switchDomains.includes(domain) && switchDomains.includes(kind)) type = "toggle";
      }
      const entry = {
        id: nextId(base),
        name,
        kind,
        entityId: key,
        roomId,
        controlType: type,
        positioned: !!point,
        ...point,
      };
      if (kind === "cover" && ["opening", "closing"].includes(observed)) entry.motion = observed;
      const appliance = placementIdentity(d, registry, entityArray);
      if (appliance) {
        entry.displayKind = appliance.displayKind;
        entry.name = appliance.deviceLabel;
        if (type === "readonly")
          entry.displayStateText = offline ? statusNames[observed] : appliance.displayStateText;
      }
      if (type === "readonly")
        entry.stateText = offline ? statusNames[observed] : entitySummary(entity, kind);
      else {
        entry.on =
          type === "cover"
            ? ["open", "opening", "closing"].includes(observed)
            : type === "climate"
              ? ["cool", "heat", "heat_cool", "dry", "fan_only", "auto"].includes(observed)
              : observed === "on";
        const fallback = type === "cover" ? (entry.on ? 100 : 0) : 24;
        const value =
          type === "cover" ? entity.attributes?.current_position : entity.attributes?.temperature;
        if (type !== "toggle")
          entry.value = clamp(
            finite(value) ? value : fallback,
            type === "cover" ? 0 : 16,
            type === "cover" ? 100 : 30,
          );
      }
      rows.push(entry);
    }
    list(d.controlledLightFixtures).forEach((item, i) => {
      if (item) addLamp(item, i);
    });
  }
  for (const l of unclaimed) appendLamp(l, l.name);
  return rows;
}
export { planInventory };
