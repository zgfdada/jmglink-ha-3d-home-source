// The HTTP response and WebSocket broadcast may deliver the same accepted
// operation in either order. Send it to the scene once, preserving HA readings.
const latest = new Map();
const listeners = new Set();

export function receiveCurtainCommand(command) {
  if (!command?.entityId || !Number.isSafeInteger(command.id)) return;
  if (command.id <= (latest.get(command.entityId)?.id ?? 0)) return;
  latest.set(command.entityId, { ...command, receivedAt: performance.now() });
  for (const notify of listeners) notify();
}

export function lastCurtainCommand(entityId) {
  return latest.get(entityId);
}

// After changing floors or reopening the scene, rebuild only an ongoing trip.
// A completed command must not conceal a subsequent, genuine HA position.
export function canResumeCurtainCommand(command, now, travelSeconds) {
  if (!command || command.target === "stop") return false;
  const position = command.before?.position;
  const from = (typeof position === "number" || (typeof position === "string" && position.trim())) &&
    Number.isFinite(Number(position)) ? Number(position) : null;
  const distance = from === null ? 100 : Math.min(100, Math.abs(command.target - from));
  return now - command.receivedAt < travelSeconds * 1000 * distance / 100;
}

export function subscribeCurtainCommands(notify) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export function clearCurtainCommands() {
  latest.clear();
  for (const notify of listeners) notify();
}
