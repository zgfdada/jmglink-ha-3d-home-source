export const panelIcons = Object.freeze([
    "home", "away", "light", "moon", "sun", "curtain", "climate", "power", "film", "reading",
]);
export const panelMetrics = Object.freeze(["lit", "active", "air", "open", "lights", "total", "offline"]);
export const panelOps = Object.freeze(["on", "off", "toggle", "dim", "bright", "half", "open", "close", "cool"]);
export const panelGroupOps = Object.freeze({
    "group:light": Object.freeze(["on", "off", "dim", "bright"]),
    "group:cover": Object.freeze(["open", "half", "close"]),
    "group:climate": Object.freeze(["on", "off", "cool"]),
});
export const panelLabelPattern = /^[^<>\u0000-\u001f\u007f]{1,40}$/u;
export const panelDevicePattern = /^device:(?=.{3,255}$)[a-z0-9_]+\.[a-z0-9_]+$/;

const maxItems = 24;
const maxPanels = 512;

function normalizeLabel(value) {
    const text = typeof value === "string" ? value.trim() : "";
    return panelLabelPattern.test(text) ? text : undefined;
}

function normalizeInfo(item) {
    const label = normalizeLabel(item?.label);
    const source = item?.source;
    if (!label || typeof source !== "string") return;
    if (panelMetrics.includes(source) || panelDevicePattern.test(source)) return { label, source };
}

function normalizeAction(item) {
    const label = normalizeLabel(item?.label);
    if (!label || !panelIcons.includes(item.icon)) return;
    if (!Array.isArray(item.steps) || !item.steps.length || item.steps.length > maxItems) return;
    const steps = [];
    for (const step of item.steps) {
        const target = step?.target;
        if (typeof target !== "string") return;
        // A partially restored scene could perform a different action than the user saved.
        if (Object.hasOwn(panelGroupOps, target)) {
            if (!panelGroupOps[target].includes(step.op)) return;
        } else if (!panelDevicePattern.test(target) || !panelOps.includes(step.op)) return;
        steps.push({ target, op: step.op });
    }
    return { label, icon: item.icon, steps };
}

function normalizeSection(value, normalizeItem) {
    if (!Array.isArray(value)) return;
    const result = [];
    for (const item of value) {
        const entry = normalizeItem(item);
        if (entry) result.push(entry);
        if (result.length === maxItems) break;
    }
    // Only an explicitly empty section overrides the defaults with no content.
    if (!value.length || result.length) return result;
}

function uniqueIds(entries) {
    const byId = new Map();
    if (!Array.isArray(entries)) return byId;
    for (const entry of entries) {
        const id = entry?.id;
        if (typeof id !== "string" || !id.trim()) continue;
        byId.set(id, byId.has(id) ? null : entry);
    }
    return byId;
}

function normalizeScope(panel, floorById, roomIdsByFloor) {
    const { scope, floorId, roomId } = panel;
    if (scope === "home" && floorId === undefined && roomId === undefined) return { scope };
    const floor = floorById.get(floorId);
    if (!floor) return;
    if (scope === "floor" && roomId === undefined) return { scope, floorId };
    if (scope !== "room") return;
    if (!roomIdsByFloor.has(floorId)) roomIdsByFloor.set(floorId, uniqueIds(floor.rooms));
    if (roomIdsByFloor.get(floorId).get(roomId)) return { scope, floorId, roomId };
}

/** Project-scoped settings. Device availability and access are checked at execution time. */
export function normalizePlanPanels(value, floors) {
    if (!Array.isArray(value) || !value.length) return [];
    const floorById = uniqueIds(floors);
    const roomIdsByFloor = new Map();
    const panels = new Map();
    for (const item of value) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const scope = normalizeScope(item, floorById, roomIdsByFloor);
        if (!scope) continue;
        const key = JSON.stringify(scope);
        if (panels.has(key)) continue;
        const info = normalizeSection(item.info, normalizeInfo);
        const actions = normalizeSection(item.actions, normalizeAction);
        if (info === undefined && actions === undefined) continue;
        if (info !== undefined) scope.info = info;
        if (actions !== undefined) scope.actions = actions;
        panels.set(key, scope);
        if (panels.size === maxPanels) break;
    }
    return [...panels.values()];
}
