import { pointInPolygon } from "../../../../packages/schema/src/topology.js";
import { moveDevice } from "./device-arrangement.js";
import { translateFurnitureFromPointer } from "./furniture-pointer.js";

export function moveEditorPlacement(floor, type, id, delta, gridSize = 0) {
  if (type !== "furniture" && type !== "device") return floor;
  if (!Array.isArray(delta) || delta.length !== 2 || !delta.every(Number.isFinite)) return floor;
  const key = type === "device" ? "devices" : "furniture";
  const item = floor[key].find(placement => placement.id === id);
  if (!item) return floor;
  const origin = [item.position[0], type === "device" ? item.position[2] : item.position[1]];
  const target = translateFurnitureFromPointer(origin, [0, 0], delta, gridSize);
  if (target[0] === origin[0] && target[1] === origin[1]) return floor;
  const point = target.map(coordinate => Number(coordinate.toFixed(4)));
  if (point[0] === origin[0] && point[1] === origin[1]) return floor;
  const room = floor.rooms.find(candidate => pointInPolygon(point, candidate.polygon));
  const moved = type === "device" ? moveDevice(item, point) : { ...item, position: point };
  return {
    ...floor,
    [key]: floor[key].map(placement => placement.id === id ? { ...moved, roomId: room?.id } : placement),
  };
}
