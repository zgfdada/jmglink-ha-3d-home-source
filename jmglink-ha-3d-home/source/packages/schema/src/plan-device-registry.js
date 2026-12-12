import * as identity from "./plan-device-identity.js";

const array = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === "string" ? v.trim() : "");
const entityKey = (v) => (typeof v === "string" ? v : text(v?.entityId ?? v?.entity_id));
const supported = {
  light: "light",
  climate: "climate",
  cover: "cover",
  switch: "toggle",
  input_boolean: "toggle",
  fan: "toggle",
};
const states = {
  on: "已开启",
  off: "已关闭",
  playing: "播放中",
  paused: "已暂停",
  idle: "待机",
  standby: "待机",
  recording: "录像中",
  streaming: "监看中",
  cleaning: "清扫中",
  returning: "回充中",
  docked: "已回充",
  active: "工作中",
  running: "运行中",
  washing: "洗涤中",
  drying: "烘干中",
  opening: "正在打开",
  closing: "正在关闭",
  open: "已打开",
  closed: "已关闭",
  unavailable: "不可用",
  unknown: "未知",
};
const names = {
  light: "照明设备",
  climate: "温控设备",
  cover: "窗帘设备",
  switch: "开关设备",
  input_boolean: "虚拟开关",
  fan: "风扇",
  camera: "摄像头",
  sensor: "传感器",
  binary_sensor: "状态传感器",
  media_player: "媒体设备",
  alarm_control_panel: "安防主机",
  device_tracker: "定位设备",
  lock: "门锁",
  vacuum: "扫地机",
  other: "设备",
};
const order = [
  "climate",
  "cover",
  "light",
  "fan",
  "media_player",
  "camera",
  "vacuum",
  "lock",
  "alarm_control_panel",
  "device_tracker",
  "switch",
  "input_boolean",
  "sensor",
  "binary_sensor",
];

const domainOf = (key) => key?.split(".")[0] || "other";
function records(raw, entities) {
  const index = new Map(),
    owned = new Map();
  for (const entity of array(entities)) {
    const key = entityKey(entity);
    if (!key) continue;
    index.set(key, entity);
    const owner = text(entity.deviceId ?? entity.device_id);
    if (owner) {
      if (!owned.has(owner)) owned.set(owner, []);
      owned.get(owner).push(key);
    }
  }
  const grouped = new Map();
  for (const record of array(raw)) {
    if (!record) continue;
    const id = text(record.id ?? record.deviceId ?? record.device_id);
    if (!id) continue;
    if (!grouped.has(id))
      grouped.set(id, {
        id,
        name: text(record.name_by_user ?? record.name),
        keys: new Set(),
        hints: new Set(),
      });
    const entry = grouped.get(id);
    entry.identity ||= identity.describe(record, index);
    // Only ownership relations count. Extra entities can belong to a different device.
    for (const value of [
      ...array(record.entityIds ?? record.entity_ids),
      ...array(record.entities),
      ...(owned.get(id) || []),
    ]) {
      const key = entityKey(value);
      if (!key) continue;
      if (typeof value === "object" && !index.has(key)) index.set(key, value);
      const owner = index.get(key)?.deviceId ?? index.get(key)?.device_id;
      if (!owner || owner === id || !owned.has(owner)) entry.keys.add(key);
    }
    for (const [cap, refs] of Object.entries(record.capabilityBindings || {})) {
      if (!/(^|[_.])(power|on_off)$/.test(cap)) continue;
      for (const ref of array(refs)) {
        const key = entityKey(ref);
        if (key) entry.hints.add(key);
      }
    }
  }
  // Some generated project devices have entity ownership separate from the HA registry.
  // Prefer a registered owner; an entity's unregistered device ID is not a registry record.
  for (const record of array(raw)) {
    const entry = grouped.get(text(record?.id ?? record?.deviceId ?? record?.device_id));
    if (!entry) continue;
    for (const value of [...array(record.entityIds ?? record.entity_ids), ...array(record.entities)]) {
      const key = entityKey(value),
        e = index.get(key),
        owner = text(e?.deviceId ?? e?.device_id);
      if (key && owner && !grouped.has(owner)) entry.keys.add(key);
    }
  }
  return [...grouped.values()].map((entry) => {
    const keys = [...entry.keys];
    const active = keys.filter((key) => {
      const e = index.get(key),
        category = e?.entity_category ?? e?.entityCategory ?? e?.attributes?.entity_category;
      return !["config", "diagnostic"].includes(category) && !e?.disabled_by && !e?.disabledBy;
    });
    function select(keysToUse) {
      for (const kind of order) {
        const candidates = keysToUse.filter((key) => domainOf(key) === kind);
        if (!candidates.length) continue;
        const hint = candidates.filter((key) => entry.hints.has(key));
        const target = hint.length === 1 ? hint[0] : candidates.length === 1 ? candidates[0] : null;
        return { kind, key: target || candidates[0], verified: !!target };
      }
      return { kind: "other", key: keysToUse[0] || "", verified: false };
    }
    const appliance = entry.identity;
    const direct =
      appliance?.power && active.includes(appliance.power)
        ? { kind: domainOf(appliance.power), key: appliance.power, verified: true }
        : select(active.length ? active : keys);
    const e = index.get(direct.key),
      state = text(e?.state);
    const controllable =
      direct.verified &&
      !!state && e?.available !== false &&
      active.includes(direct.key) &&
      Object.hasOwn(supported, direct.kind) &&
      state !== "unavailable" &&
      state !== "unknown";
    const controlType = controllable ? supported[direct.kind] : "readonly";
    const extra = {};
    if (direct.kind === "cover" && ["opening", "closing"].includes(state)) extra.motion = state;
    if (controllable) {
      extra.on =
        state === "on" ||
        state === "open" ||
        ["heat", "cool", "auto", "dry", "heat_cool", "fan_only"].includes(state);
      if (controlType === "light") {
        const modes = array(e?.attributes?.supported_color_modes);
        extra.dimmable = modes.length > 0 && modes.some((m) => m !== "onoff");
        const br = e?.attributes?.brightness;
        extra.value = Number.isFinite(br) ? Math.round((Math.max(0, Math.min(255, br)) * 100) / 255) : 65;
      } else if (controlType === "climate")
        extra.value = Number.isFinite(e?.attributes?.temperature) ? e.attributes.temperature : 24;
      else if (controlType === "cover")
        extra.value = Number.isFinite(e?.attributes?.current_position)
          ? e.attributes.current_position
          : extra.on
            ? 100
            : 0;
    } else extra.stateText = Object.hasOwn(states, state) ? states[state] : "只读";
    const label = appliance
      ? {
          displayKind: appliance.displayKind,
          deviceLabel: appliance.deviceLabel,
          displayStateText: appliance.displayStateText,
        }
      : {};
    return {
      id: entry.id,
      name: entry.name,
      kind: direct.kind,
      entityId: direct.key,
      controlType,
      ...extra,
      ...label,
      keys,
    };
  });
}
// Fingerprints allow a compact export without listing entity identifiers that
// are not used in the map. A third argument limits these to actual placements.
function fingerprint(value) {
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = (Math.imul(b, 33) ^ c) >>> 0;
  }
  return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36);
}
function compactHomeRegistry(raw, entities, placed) {
  const used = Array.isArray(placed) ? new Set(placed.map(entityKey).filter(Boolean)) : null;
  return records(raw, entities).map(({ id, name, keys, deviceLabel, ...row }, i) => {
    const alias = (used ? keys.filter((k) => used.has(k)) : keys).filter((k) => k !== row.entityId);
    const number = String(i + 1).padStart(3, "0");
    const safeLabel = identity.labels[row.displayKind];
    return {
      compact: true,
      id: "reg-" + number,
      sourceKey: fingerprint(id),
      name: safeLabel || (names[row.kind] || names.other) + " " + number,
      ...row,
      ...(safeLabel ? { deviceLabel: safeLabel } : {}),
      ...(alias.length ? { aliasKeys: alias.map(fingerprint) } : {}),
    };
  });
}
function registryLocations(registry, floors) {
  if (!Array.isArray(floors) || !floors.length) return () => null;
  const rooms = floors.flatMap((f, floorIndex) =>
    array(f?.rooms)
      .filter((r) => text(r?.id))
      .map((r) => ({
        floorIndex,
        roomId: text(r.id),
        areaId: text(r.haAreaId ?? r.ha_area_id),
      })),
  );
  const hints = new Map();
  // Merge repeated registry records without silently choosing one conflicting assignment.
  for (const device of registry) {
    const id = text(device?.id ?? device?.deviceId ?? device?.device_id);
    if (!id) continue;
    if (!hints.has(id)) hints.set(id, { floors: new Set(), rooms: new Set(), areas: new Set() });
    const hint = hints.get(id);
    for (const field of ["projectFloorId", "floorId", "floor_id"])
      if (text(device[field])) hint.floors.add(text(device[field]));
    for (const field of ["projectRoomId", "roomId", "room_id"])
      if (text(device[field])) hint.rooms.add(text(device[field]));
    for (const field of ["areaId", "area_id"]) if (text(device[field])) hint.areas.add(text(device[field]));
  }
  return function resolve(id, placedFloor = -1) {
    const hint = hints.get(id);
    if (!hint || hint.floors.size > 1 || hint.rooms.size > 1 || hint.areas.size > 1) return null;
    const [floorId] = hint.floors,
      [roomId] = hint.rooms,
      [areaId] = hint.areas;
    let floorIndex = placedFloor;
    if (floorId) {
      const matching = floors.flatMap((f, i) => (text(f?.id) === floorId ? [i] : []));
      if (matching.length !== 1 || (placedFloor >= 0 && matching[0] !== placedFloor)) return null;
      [floorIndex] = matching;
    }
    const mappedArea = areaId && rooms.some((r) => r.areaId === areaId);
    if (roomId || mappedArea) {
      const candidates = rooms.filter(
        (r) =>
          (floorIndex < 0 || r.floorIndex === floorIndex) &&
          (!roomId || r.roomId === roomId) &&
          (!mappedArea || r.areaId === areaId) &&
          (!areaId || !r.areaId || r.areaId === areaId),
      );
      if (candidates.length === 1) {
        const room = candidates[0];
        return { floorIndex: room.floorIndex, roomId: room.roomId };
      }
    } else if (floorIndex >= 0) {
      return { floorIndex, roomId: null };
    }
    return null;
  };
}
function wholeHomeInventory(placed, raw, entities, floors, onResolvedPlacement) {
  const input = array(placed).filter(Boolean),
    registry = array(raw);
  const recs = registry.every((r) => r?.compact === true) ? registry : records(registry, entities);
  const resolveLocation = registryLocations(registry, floors);
  const native = new Map(),
    bySource = new Map(),
    byEntity = new Map(),
    byAlias = new Map(),
    matches = new Map(),
    unmatched = new Map();
  function index(map, key, device) {
    if (!key) return;
    if (map.has(key) && map.get(key) !== device) map.set(key, null);
    else if (!map.has(key)) map.set(key, device);
  }
  for (const r of recs) {
    index(native, r.id, r);
    index(bySource, r.sourceKey, r);
    index(byEntity, r.entityId, r);
    for (const key of array(r.keys)) index(byEntity, key, r);
    for (const hash of array(r.aliasKeys)) index(byAlias, hash, r);
    matches.set(r, []);
  }
  for (const [i, p] of input.entries()) {
    const claimed = text(p.deviceId ?? p.device_id),
      key = entityKey(p);
    const exact = byEntity.get(key) || byAlias.get(fingerprint(key));
    const reg = exact || native.get(claimed) || (claimed && bySource.get(fingerprint(claimed)));
    if (reg) {
      matches.get(reg).push(p);
      continue;
    }
    const group = key ? "entity:" + key : "item:" + text(p.id || String(i));
    if (!unmatched.has(group)) unmatched.set(group, []);
    unmatched.get(group).push(p);
  }
  function rowFor(r, positions) {
    const resolvedRooms = new Map();
    for (const row of positions) {
      if (!r || row.roomId != null || !Number.isInteger(row.floorIndex) || row.floorIndex < 0) continue;
      const found = resolveLocation(r.id, row.floorIndex);
      if (found?.roomId) {
        resolvedRooms.set(row, found.roomId);
        if (typeof onResolvedPlacement === "function") onResolvedPlacement(row, found.roomId);
      }
    }
    const actionable = (p) => p.controlType && p.controlType !== "readonly" && entityKey(p);
    const positioned = positions.filter((p) => p.positioned);
    const candidates = positioned.length ? positioned : positions;
    const chooseControl = (items) =>
      items.find((p) => p.entityId === r?.entityId && actionable(p)) || items.find(actionable);
    const positionControl = chooseControl(candidates);
    const anchor = positionControl || candidates.find((p) => p.entityId === r?.entityId) || candidates[0];
    const registryControl = r && r.controlType !== "readonly" && r.entityId;
    const representative = positionControl || (!registryControl && (chooseControl(positions) || anchor));
    const item = representative || r || anchor;
    const { compact, sourceKey, aliasKeys, keys, ...entry } = item;
    const location = anchor || resolveLocation(r?.id);
    const displayKind = anchor?.displayKind || r?.displayKind;
    const display = displayKind
      ? {
          displayKind,
          ...(entry.controlType === "readonly"
            ? { displayStateText: r?.displayStateText || anchor?.displayStateText || "暂无运行状态" }
            : {}),
        }
      : {};
    const name =
      (r && !r.compact && r.name) ||
      (anchor?.displayKind && anchor.name) ||
      r?.deviceLabel ||
      anchor?.name ||
      r?.name ||
      "设备";
    return {
      ...entry,
      ...display,
      ...(anchor?.positioned
        ? { id: anchor.id, x: anchor.x, y: anchor.y }
        : { id: representative?.id ?? (r ? "registered:" + r.id : anchor.id) }),
      deviceId: r?.id ?? null,
      entityId: entityKey(item),
      name,
      floorIndex: location?.floorIndex ?? -1,
      roomId: location?.roomId ?? resolvedRooms.get(anchor) ?? null,
      placedCount: positions.length,
      positioned: !!anchor?.positioned,
    };
  }
  return [
    ...recs.map((r) => rowFor(r, matches.get(r))),
    ...Array.from(unmatched.values(), (list) => rowFor(null, list)),
  ];
}

export { compactHomeRegistry, wholeHomeInventory };
