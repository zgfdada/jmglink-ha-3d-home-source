import { applyRoomFloorFinish } from "../../../../packages/schema/src/room-flooring.js";

export function applyWholeHouseFlooring(project, finish) {
  const floors = project.floors.map(floor => {
    const rooms = floor.rooms.map(room => {
      const floorFinish = applyRoomFloorFinish(room.floorFinish, finish);
      return floorFinish === room.floorFinish ? room : { ...room, floorFinish };
    });
    return rooms.some((room, index) => room !== floor.rooms[index]) ? { ...floor, rooms } : floor;
  });
  return floors.some((floor, index) => floor !== project.floors[index]) ? { ...project, floors } : project;
}
