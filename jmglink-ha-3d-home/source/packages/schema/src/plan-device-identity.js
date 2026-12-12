const labels = {
  washer: "洗衣机",
  dishwasher: "洗碗机",
  water_dispenser: "管线机",
  speaker: "音箱",
  projector: "投影仪",
  projector_screen: "投影幕布",
};
const names = [
  ["dishwasher", /洗碗机|dishwasher/i],
  ["washer", /洗衣机|洗烘一体|washing[ _.\-]*machine|(?:^|[ ._\-])washer(?:$|[ ._\-])/i],
  ["water_dispenser", /管线机|饮水机|water[ ._\-]*dispenser/i],
  ["speaker", /音箱|音响|低音炮|天空声道|中置声道|扬声器|speaker|subwoofer|cinema[._-](?:center|ceiling)/i],
  ["projector_screen", /幕布|投影幕|projector[ ._\-]*screen|cinema[._-]screen/i],
  ["projector", /投影仪|投影机|projector/i],
];
const telemetry = /传感器|探头|检测器|sensor|meter|temperature[ _.\-]*probe/i;
const protectedKinds = new Set(["light", "cover", "climate", "camera"]);
const entityKey = (x) => (typeof x === "string" ? x : x?.entityId || x?.entity_id || "");
const array = (x) => (Array.isArray(x) ? x : []);
const domain = (x) => entityKey(x).split(".")[0];
const kindOf = (x) => x?.kind || domain(x);
const isSensor = (x) =>
  ["sensor", "binary_sensor"].includes(kindOf(x)) || ["sensor", "binary_sensor"].includes(domain(x));
const known = (k) => typeof k === "string" && Object.hasOwn(labels, k);
const physical = (text) =>
  typeof text === "string" && !telemetry.test(text)
    ? names.find(([, re]) => re.test(text))?.[0]
    : undefined;
function explicitKind(record, registry = false) {
  if (!record || protectedKinds.has(kindOf(record))) return;
  if (known(record.displayKind)) return record.displayKind;
  // Unconfirmed registry matches may carry a suggested template for a different appliance.
  const confirmed = !registry || record.configured !== false;
  const model = [
    record.customModel?.name,
    record.customModel?.id,
    record.modelId,
    record.model,
    ...(confirmed ? [record.deviceTemplateName, record.deviceTemplateId, record.modelTemplateId] : []),
  ];
  for (const field of model) {
    const found = physical(field);
    if (found) return found;
  }
  if (registry || !isSensor(record)) return physical(record.name_by_user || record.name);
}
function operationalText(record, entities) {
  const e = entities.get(record.operationalStateEntityId);
  if (!e) return "";
  const s = String(e.state || "").toLowerCase();
  if (e.attributes?.device_class === "connectivity")
    return s === "on" ? "已连接" : s === "off" ? "未连接" : "";
  const stable = {
    unavailable: "不可用",
    unknown: "未知",
    running: "运行中",
    work: "运行中",
    working: "运行中",
    idle: "待机",
    standby: "待机",
    paused: "已暂停",
    finished: "已完成",
  };
  if (Object.hasOwn(stable, s)) return stable[s];
  if (["switch", "input_boolean"].includes(domain(e)))
    return s === "off" ? "已关闭" : s === "on" ? "已开启" : "";
  return "";
}
function describe(record, entities) {
  const displayKind = explicitKind(record, true);
  if (!displayKind) return null;
  const refs = Object.entries(record.capabilityBindings || {})
    .filter(([cap]) => /(?:^|[_.])(?:power|on_off)$/.test(cap))
    .flatMap(([, items]) => array(items).map(entityKey));
  const targets = [...new Set(refs.filter((k) => ["switch", "input_boolean"].includes(domain(k))))];
  return {
    displayKind,
    deviceLabel: record.deviceLabel || record.name_by_user || record.name || labels[displayKind],
    displayStateText: record.displayStateText || operationalText(record, entities) || "暂无运行状态",
    operation: record.operationalStateEntityId || "",
    power: targets.length === 1 ? targets[0] : "",
  };
}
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
const byRegistry = new WeakMap();
function lookup(raw, registry, entities) {
  if (!registry?.length) return null;
  let cache = byRegistry.get(registry);
  if (!cache || cache.entities !== entities) {
    const byId = new Map(),
      byKey = new Map(),
      aliases = new Map();
    const entityMap = new Map(array(entities).map((e) => [entityKey(e), e]));
    function put(map, key, info) {
      if (key) map.set(key, map.has(key) && map.get(key) !== info ? null : info);
    }
    for (const r of registry) {
      const info = describe(r, entityMap);
      if (!info) continue;
      const own = r.id || r.deviceId || r.device_id;
      put(byId, own, info);
      put(byId, r.sourceKey, info);
      put(byKey, entityKey(r), info);
      for (const ref of [...array(r.entityIds ?? r.entity_ids), ...array(r.keys), ...array(r.entities)]) {
        const key = entityKey(ref),
          e = entityMap.get(key),
          owner = e?.deviceId ?? e?.device_id;
        if (!owner || owner === own) put(byKey, key, info);
      }
      for (const alias of array(r.aliasKeys)) put(aliases, alias, info);
    }
    for (const [key, e] of entityMap) {
      const info = byId.get(e.deviceId ?? e.device_id);
      if (info) put(byKey, key, info);
    }
    cache = { entities, byId, byKey, aliases };
    byRegistry.set(registry, cache);
  }
  const key = entityKey(raw),
    id = raw.deviceId || raw.device_id;
  return (
    cache.byKey.get(key) ||
    cache.aliases.get(fingerprint(key)) ||
    cache.byId.get(id) ||
    (id && cache.byId.get(fingerprint(id))) ||
    null
  );
}
function placementIdentity(raw, registry, entities) {
  if (!raw || protectedKinds.has(kindOf(raw))) return null;
  const explicit = explicitKind(raw),
    owner = lookup(raw, registry, entities);
  if (!explicit && (!owner || (isSensor(raw) && entityKey(raw) !== owner.operation))) return null;
  const displayKind = explicit || owner.displayKind;
  const ownName = raw.name || raw.label;
  return {
    displayKind,
    deviceLabel: raw.deviceLabel || (explicit && ownName) || owner?.deviceLabel || labels[displayKind],
    displayStateText: raw.displayStateText || owner?.displayStateText || "暂无运行状态",
  };
}
function isPlanDevice(row, registry, entities) {
  if (!row) return false;
  if (protectedKinds.has(kindOf(row))) return true;
  if (known(row.displayKind) || !isSensor(row)) return true;
  return !!placementIdentity(row, registry, entities);
}

export { labels, known, describe, placementIdentity, isPlanDevice };
