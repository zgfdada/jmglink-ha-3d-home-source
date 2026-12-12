import { placementIdentity } from "../../../../packages/schema/src/plan-device-identity.js";

// A click on a child light and a click on its wall switch share the same HA entity.
// Match the actual object picked in the 3D scene before permitting a direct toggle.
export function isSceneLight(project, selection, entities, devices) {
  const { floorId, entityId, id, fixtureOf } = selection ?? {};
  const entity = entities?.[entityId];
  if (!id || !entity || entity.entityId !== entityId || entity.available === false ||
      !["on", "off"].includes(entity.state) || !["light", "switch"].includes(entity.domain) ||
      !entityId.startsWith(entity.domain + ".") || entity.disabledBy ||
      ["config", "diagnostic"].includes(entity.entityCategory ?? entity.attributes?.entity_category)) return false;
  const floor = project.floors.find((floor) => floor.id === floorId);
  const owner = floor?.devices.find((d) => d.entityId === entityId && d.id === (fixtureOf ?? id));
  if (!owner) return false;
  if (entity.domain === "light") return !fixtureOf;
  if (fixtureOf) {
    if (!owner.controlledLightFixtures?.some((fixture) => fixture.id === id)) return false;
  } else if (owner.kind !== "light" && !/^(switch\.)?light\./.test(owner.modelId)) return false;
  return !placementIdentity({
    ...owner, kind: "switch", name: owner.name || entity.name,
    deviceId: entity.deviceId ?? owner.deviceId,
  }, devices, Object.values(entities));
}

// 判断主指针要看按下时的事件。浏览器生成的 click 可能把 isPrimary 重置为 false。
// 让模型选取和切灯共用同一次手势的结果，独立预览没有手势监听时沿用原判断。
const sceneTaps = new WeakMap();

export function isSceneClick(event) {
  const validTap = sceneTaps.get(event.nativeEvent) ?? (event.isPrimary !== false);
  return validTap && event.delta <= 4 && (event.button ?? 0) === 0;
}

// The canvas reports only the distance between the start and end. Remember
// drags that return to the start, and pinch gestures, through the ensuing click.
export function watchSceneTap(host, allowed) {
  let start;
  const down = event => {
    allowed.current = event.isPrimary !== false && event.button === 0;
    start = allowed.current ? event : undefined;
  };
  const move = event => {
    if (!start || start.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 4)
      allowed.current = false;
    if (event.type === "pointerup") start = undefined;
  };
  const cancel = () => { allowed.current = false; start = undefined; };
  const click = event => sceneTaps.set(event, allowed.current);
  const listeners = { pointerdown: down, pointermove: move, pointerup: move, pointercancel: cancel, click };
  for (const [type, handler] of Object.entries(listeners)) host.addEventListener(type, handler, { capture: true });
  return () => {
    for (const [type, handler] of Object.entries(listeners)) host.removeEventListener(type, handler, { capture: true });
  };
}

// Only serialize clicks on the same entity. Recheck all bindings before each send.
export function createSceneLightClicks(getState, report) {
  let pending = new Map();
  function reset() {
    pending = new Map();
  }
  function click(project, selection) {
    const start = getState();
    if (start.project !== project || !isSceneLight(project, selection, start.entities, start.devices)) return;
    if (!start.connection?.connected || !start.gatewayConnected) return report("连接已断开，无法切换灯光");
    const queue = pending, { entityId } = selection;
    const task = (queue.get(entityId) ?? Promise.resolve()).then(() => {
      const current = getState();
      if (pending !== queue || current.project !== project) return;
      if (!current.connection?.connected || !current.gatewayConnected ||
          !isSceneLight(project, selection, current.entities, current.devices)) {
        return report("设备或连接已变化，请重新选择灯具");
      }
      return current.act({ type: "toggle", entityId });
    }).catch((error) => {
      if (pending === queue) report(error?.message || "灯光切换失败");
    }).finally(() => {
      if (queue.get(entityId) === task) queue.delete(entityId);
    });
    queue.set(entityId, task);
  }
  return { click, reset };
}
