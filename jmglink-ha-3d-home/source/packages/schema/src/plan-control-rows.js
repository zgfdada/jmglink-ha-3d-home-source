import { placementIdentity, isPlanDevice } from "./plan-device-identity.js";
import { wholeHomeInventory } from "./plan-device-registry.js";
import { projectPoint, contains, curtainRoom } from "./plan-room-assignment.js";
import { panelDevicePattern } from "./plan-panels.js";

// Use a placement's explicit room first. A point on a shared edge is never
// assigned to both rooms. Without an unambiguous owner it stays floor-only.
function inferRoom(item, polygons) {
  if (polygons.has(item.roomId)) return item.roomId;
  const point = projectPoint(item);
  if (!point) return;
  const matches = [...polygons].filter(([, polygon]) => contains(point, polygon));
  if (matches.length === 1) return matches[0][0];
  if (!item.curtainTrack) return;
  const room = curtainRoom(item, point, polygons);
  if (!matches.length || matches.some(([key]) => key === room)) return room;
}

export function planControlRows(project, states, registry, connected, authorized = null) {
  const entities = new Map(states.map((e) => [e.entityId, e]));
  const rows = [];
  project.floors.forEach((floor, floorIndex) => {
    const polygons = new Map(floor.rooms.map((r) => [r.id, r.polygon]));
    for (const device of floor.devices) {
      const { entityId } = device;
      if (!panelDevicePattern.test("device:" + entityId)) continue;
      const entity = entities.get(entityId);
      const domain = entityId.split(".")[0];
      const appliance = placementIdentity(device, registry, states);
      const unavailable =
        entity?.available === false ||
        ["unknown", "unavailable"].includes(entity?.state) ||
        (!entity && (!authorized || authorized.has(entityId)) && connected);
      const modes = entity?.attributes?.supported_color_modes;
      const direct =
        device.kind === "light" || domain === "light" || /^(switch\.)?light\./.test(device.modelId ?? "");
      const extras = device.controlledLightFixtures ?? [];
      function add(item, kind, child) {
        if (!appliance && ["binary_sensor", "sensor", "device_tracker"].includes(kind)) return;
        let controlType = "readonly";
        if (!unavailable) {
          if (kind === "light" && ["light", "switch"].includes(domain)) controlType = "light";
          else if (["cover", "climate"].includes(kind) && domain === kind) controlType = kind;
          else if (
            ["switch", "input_boolean"].includes(domain) &&
            ["switch", "input_boolean"].includes(kind)
          )
            controlType = "toggle";
          else if (kind === "fan" && domain === "fan") controlType = "toggle";
        }
        rows.push({
          floorIndex,
          roomId: inferRoom(item, polygons),
          entityId,
          positioned: !!projectPoint(item),
          name: appliance?.deviceLabel || item.name || item.label || entityId,
          kind,
          controlType,
          unavailable,
          displayKind: appliance?.displayKind,
          dimmable:
            !child &&
            domain === "light" &&
            !(Array.isArray(modes) && modes.length && modes.every((m) => m === "onoff")),
        });
      }
      if (direct || !extras.length) add(device, direct ? "light" : device.kind, false);
      for (const child of extras) add(child, "light", true);
    }
  });
  const registryRows = wholeHomeInventory(rows, registry, states, project.floors, (row, id) => {
    row.roomId = id;
  });
  for (const row of registryRows) {
    if (row.placedCount === 0 && panelDevicePattern.test("device:" + row.entityId) && isPlanDevice(row))
      rows.push(row);
  }
  return rows;
}
