import { pointInPolygon } from "../../../../packages/schema/src/topology.js";
import { moveDevice } from "./device-arrangement.js";
import { translateFurnitureFromPointer } from "./furniture-pointer.js";
import { resolveCurtainTrack } from "../../../../packages/schema/src/curtain-track.js";
import { applyCurtainTrackToFloor } from "./curtain-placement.js";
import { resolveLiveDeviceModel } from "./device-platform-presentation.js";
import {
  getObjectVerticalElevation, normalizeVerticalReference, objectVerticalHeight, rebaseVerticalReference,
} from "./vertical-reference.js";

function moveVertically(floor, type, item, step, entities, modelId) {
  const entity = type === "device" ? entities[item.entityId] : undefined;
  const floorHeight = floor.height ?? 2.8;
  if (type === "device" && ["cover.curtain", "cover.sheer"].includes(modelId) &&
      !resolveLiveDeviceModel(entity, item)) {
    const track = resolveCurtainTrack({ ...item, modelId }, floorHeight);
    // The handle moves the entire curtain. Keep the fabric length even at the floor.
    const drop = Math.max(0, Math.min(8, floorHeight - track.height, track.drop - step));
    return Math.abs(drop - track.drop) < 1e-8 ? floor :
      applyCurtainTrackToFloor(floor, item.id, { ...track, drop });
  }

  const current = getObjectVerticalElevation(floor, type, item.id, entities);
  const reference = normalizeVerticalReference(item.verticalReference, current);
  const camera = type === "device" && (item.kind === "camera" || entity?.domain === "camera");
  // Rebase from the visible height, including a legacy camera already clamped at the ceiling.
  const offset = camera && item.verticalReference
    ? rebaseVerticalReference(floor, type, item.id, reference.targetType,
        reference.targetId, reference.surface, entities).offset
    : reference.offset;
  const base = current - offset;
  const top = camera ? Math.max(0, floorHeight - objectVerticalHeight(item, entity)) : floorHeight;
  const minimum = Math.max(0, base - 20);
  const maximum = Math.min(top, base + (reference.targetType === "ceiling" ? 0 : 20));
  const height = Math.max(minimum, Math.min(maximum, current + step));
  if (Math.abs(height - current) < 1e-8) return floor;

  const verticalReference = { ...reference, offset: Number((height - base).toFixed(8)) };
  const moved = type === "device"
    ? { ...item, position: [item.position[0], height, item.position[2]], verticalReference }
    : { ...item, elevation: height, verticalReference };
  const key = type === "device" ? "devices" : "furniture";
  return { ...floor, [key]: floor[key].map(placement => placement.id === item.id ? moved : placement) };
}

export function moveEditorPlacement(floor, type, id, delta, gridSize = 0, dy = 0, entities = {}, deviceModelId) {
  if (type !== "furniture" && type !== "device") return floor;
  if (!Array.isArray(delta) || delta.length !== 2 || !delta.every(Number.isFinite) || !Number.isFinite(dy)) return floor;
  const key = type === "device" ? "devices" : "furniture";
  const item = floor[key].find(placement => placement.id === id);
  if (!item) return floor;
  if (dy !== 0) {
    if (delta[0] || delta[1]) return floor;
    const step = gridSize ? Math.round(dy / gridSize) * gridSize : dy;
    return step ? moveVertically(floor, type, item, step, entities, deviceModelId ?? item.modelId) : floor;
  }
  const origin = [item.position[0], type === "device" ? item.position[2] : item.position[1]];
  const target = translateFurnitureFromPointer(origin, [0, 0], delta, gridSize);
  if (target[0] === origin[0] && target[1] === origin[1]) return floor;
  const point = target.map((coordinate, axis) =>
    coordinate === origin[axis] ? origin[axis] : Number(coordinate.toFixed(4)));
  if (point[0] === origin[0] && point[1] === origin[1]) return floor;
  const room = floor.rooms.find(candidate => pointInPolygon(point, candidate.polygon));
  const moved = type === "device" ? moveDevice(item, point) : { ...item, position: point };
  return {
    ...floor,
    [key]: floor[key].map(placement => placement.id === id ? { ...moved, roomId: room?.id } : placement),
  };
}
