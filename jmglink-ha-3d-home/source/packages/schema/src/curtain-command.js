// Capture the sensor reading before a service call. The target is an intent,
// never an observed current_position. No physical service is issued here.
let lastId = 0;
export function createCurtainCommand(entity, service, data = {}) {
  if (entity?.domain !== "cover") return null;
  let target;
  switch (service) {
    case "turn_on": case "open_cover": target = 100; break;
    case "turn_off": case "close_cover": target = 0; break;
    case "stop_cover": target = "stop"; break;
    case "set_cover_position":
      if (!Number.isFinite(data.position) || data.position < 0 || data.position > 100) return null;
      target = data.position;
      break;
    case "toggle":
      // HA may choose the direction from its last operation or stop in motion.
      // Wait for the actual direction when the toggle result is ambiguous.
      if (entity.state === "closed") target = 100;
      else if (entity.state === "open" && entity.attributes?.current_position === 100) target = 0;
      else return null;
      break;
    default: return null;
  }
  lastId = Math.max(Date.now() * 1000, lastId + 1);
  return { id: lastId, entityId: entity.entityId, target, before: {
    state: entity.state, position: entity.attributes?.current_position, updatedAt: entity.lastUpdated,
  } };
}
