import { panelDevicePattern } from "../../../../packages/schema/src/plan-panels.js";

// Match the capability checks in the 3D light and cover controls.
const brightnessModes = new Set(["brightness", "color_temp", "hs", "rgb", "rgbw", "rgbww", "xy", "white"]);
const domains = new Map([
  ["light", ["light", "switch"]],
  ["toggle", ["switch", "input_boolean", "fan"]],
  ["climate", ["climate"]],
  ["cover", ["cover"]],
]);

function canDim(attributes) {
  const modes = attributes.supported_color_modes;
  if (Array.isArray(modes) && modes.length) return modes.some((mode) => brightnessModes.has(mode));
  return Object.hasOwn(attributes, "brightness");
}

function commandsFor(row, entity, change) {
  const { entityId, controlType } = row;
  const domain = entityId.split(".")[0];
  if (
    !domains.get(controlType)?.includes(domain) ||
    entity?.entityId !== entityId ||
    entity.domain !== domain
  )
    throw new Error("当前设备不支持此操作");
  if (
    row.unavailable ||
    entity.available === false ||
    typeof entity.state !== "string" ||
    !entity.state.trim() ||
    ["unavailable", "unknown"].includes(entity.state)
  )
    throw new Error("设备已离线或状态未知");
  if (
    !change ||
    typeof change !== "object" ||
    Array.isArray(change) ||
    Object.keys(change).some((key) => key !== "on" && key !== "value")
  )
    throw new Error("设备操作参数无效");
  const power = Object.hasOwn(change, "on");
  const adjust = Object.hasOwn(change, "value");
  const { on, value } = change;
  if ((!power && !adjust) || (power && typeof on !== "boolean") || (adjust && !Number.isFinite(value)))
    throw new Error("请指定有效的开关状态或数值");

  const attributes = entity.attributes ?? {};
  const switching = (enabled) => ({ type: enabled ? "turn_on" : "turn_off", entityId });
  if (!adjust) return [switching(on)];
  if (controlType === "climate") {
    const min = attributes.min_temp ?? 16;
    const max = attributes.max_temp ?? 32;
    const step = attributes.target_temp_step ?? 0.5;
    const ticks = (value - min) / step;
    if (
      on === false ||
      ![min, max, step].every(Number.isFinite) ||
      step <= 0 ||
      value < Math.max(16, min) ||
      value > Math.min(30, max) ||
      Math.abs(ticks - Math.round(ticks)) > 1e-7
    )
      throw new Error("空调温度超出允许范围或不符合调节步长");
    const result = [];
    if (on === true && entity.state === "off") result.push(switching(true));
    result.push({ type: "set_temperature", entityId, temperature: value });
    return result;
  }

  if (!Number.isInteger(value) || value < 0 || value > 100 || (power && on !== value > 0))
    throw new Error("请核对设备开关和百分比");
  if (controlType === "cover") {
    if (value === 0 || value === 100) return [switching(value === 100)];
    if (
      !Object.hasOwn(attributes, "current_position") &&
      !(Number.isInteger(attributes.supported_features) && attributes.supported_features & 4)
    )
      throw new Error("该窗帘不支持设置开度");
    return [{ type: "set_cover_position", entityId, position: value }];
  }
  if (controlType === "light" && domain === "light" && row.dimmable !== false && canDim(attributes))
    return [{ type: "set_brightness", entityId, brightness: Math.round((value * 255) / 100) }];
  throw new Error("该设备仅支持开关");
}

/**
 * Validate the entire batch before the caller sends anything via the app's act().
 * Only the parent supplies the live entity map and inventory for this scope.
 */
export function planDeviceCommands(updates, entities, allowedItems) {
  if (
    !Array.isArray(updates) ||
    !updates.length ||
    !Array.isArray(allowedItems) ||
    !entities ||
    updates.length > allowedItems.length
  )
    throw new Error("当前区域没有可用的设备操作");
  const seen = new Set();
  const commands = [];
  for (const update of updates) {
    const { entityId, controlType, floorIndex } = update?.item ?? {};
    if (
      typeof entityId !== "string" ||
      !panelDevicePattern.test("device:" + entityId) ||
      !Number.isSafeInteger(floorIndex) ||
      floorIndex < -1 ||
      !Object.hasOwn(entities, entityId)
    )
      throw new Error("当前页面没有此设备");
    if (seen.has(entityId)) throw new Error("同一设备不能重复提交");
    seen.add(entityId);
    const row = allowedItems.find(
      (item) =>
        item.entityId === entityId && item.controlType === controlType && item.floorIndex === floorIndex,
    );
    if (!row) throw new Error("设备不在当前区域或无法控制");
    commands.push(...commandsFor(row, entities[entityId], update.change));
  }
  return commands;
}
