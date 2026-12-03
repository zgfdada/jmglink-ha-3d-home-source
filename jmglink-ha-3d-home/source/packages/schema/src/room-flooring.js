import woodCollection from "./floor-style-collections/wood.js";
import ceramicCollection from "./floor-style-collections/ceramic.js";
import stoneCollection from "./floor-style-collections/stone.js";
import terrazzoCollection from "./floor-style-collections/terrazzo.js";
import seamlessCollection from "./floor-style-collections/self-leveling.js";
import { normalizeTextureId } from "./texture-reference.js";

function materialStyles(natural, warm, cool, dark) {
    return Object.entries({ natural, warm, cool, dark }).map(([id, label]) => ({ id, label }));
}

function catalogue({brand, collection, url, styles}, originals = []) {
    return { collection: {brand, collection, url}, styles: [...originals, ...styles] };
}

export const FLOOR_MATERIALS = [
    {
        id: "wood", label: "木质", lengthCm: 120, widthCm: 20, pattern: "staggered",
        ...catalogue(woodCollection, materialStyles("原木", "蜂蜜橡木", "烟灰橡木", "深胡桃")),
        sizes: [[90, 15], [120, 20], [150, 22]],
    },
    {
        id: "ceramic", label: "陶瓷", lengthCm: 60, widthCm: 60, pattern: "straight",
        ...catalogue(ceramicCollection, materialStyles("素白", "奶油釉", "水泥灰", "炭黑釉")),
        sizes: [[30, 30], [60, 60], [80, 80]],
    },
    {
        id: "stone", label: "天然石材", lengthCm: 90, widthCm: 60, pattern: "straight",
        ...catalogue(stoneCollection, materialStyles("浅色大理石", "暖米洞石", "冷灰石纹", "深墨石纹")),
        sizes: [[60, 60], [90, 60], [120, 60]],
    },
    {
        id: "terrazzo", label: "水磨石", lengthCm: 60, widthCm: 60, pattern: "straight",
        ...catalogue(terrazzoCollection, materialStyles("本色米粒", "暖沙碎石", "灰调碎石", "黑底碎石")),
        sizes: [[30, 30], [60, 60], [90, 90]],
    },
    { id: "selfLeveling", label: "无缝自流平", continuous: true, ...catalogue(seamlessCollection) },
];

export const FLOOR_PATTERNS = [
    { id: "straight", label: "正铺" },
    { id: "staggered", label: "错缝铺" },
    { id: "herringbone", label: "人字拼" },
    { id: "chevron", label: "鱼骨拼" },
];
// Earlier clients presented these colour families before offering material-specific styles.
export const FLOOR_STYLES = materialStyles("自然原色", "奶油暖色", "现代灰调", "沉稳深色");

export const MIN_FLOOR_TILE_CM = 5;
export const MAX_FLOOR_TILE_CM = 300;

function tileDimension(value, fallback) {
    return Number.isFinite(value)
        ? Math.min(MAX_FLOOR_TILE_CM, Math.max(MIN_FLOOR_TILE_CM, value))
        : fallback;
}

function normalizeSettings(material, value) {
    const style = material.styles.some(item => item.id === value?.style) ? value.style : material.styles[0].id;
    const textureId = normalizeTextureId(value?.textureId);
    const surface = textureId ? { style, textureId } : { style };
    if (material.continuous) return surface;
    return {
        ...surface,
        pattern: FLOOR_PATTERNS.some(item => item.id === value?.pattern) ? value.pattern : material.pattern,
        lengthCm: tileDimension(value?.lengthCm, material.lengthCm),
        widthCm: tileDimension(value?.widthCm, material.widthCm),
        rotationDeg: Number.isFinite(value?.rotationDeg) ? ((Math.round(value.rotationDeg) % 360) + 360) % 360 : 0,
    };
}

function withActiveSettings(material, settings, history) {
    return { material, ...settings, materialSettings: { ...history, [material]: settings } };
}

export function normalizeFloorFinish(value) {
    const material = FLOOR_MATERIALS.find(item => item.id === value?.material);
    if (!material) return undefined;
    const history = {};
    for (const item of FLOOR_MATERIALS) {
        const saved = value.materialSettings?.[item.id];
        if (saved && typeof saved === "object" && !Array.isArray(saved)) {
            history[item.id] = normalizeSettings(item, saved);
        }
    }
    const active = normalizeSettings(material, { ...history[material.id], ...value });
    return withActiveSettings(material.id, active, history);
}

export function switchFloorMaterial(finish, materialId) {
    const material = FLOOR_MATERIALS.find(item => item.id === materialId);
    if (!material || finish?.material === materialId) return finish;
    const history = normalizeFloorFinish(finish)?.materialSettings;
    const settings = history?.[materialId] ?? normalizeSettings(material);
    return withActiveSettings(materialId, settings, history);
}

export function updateFloorFinish(finish, patch) {
    const material = FLOOR_MATERIALS.find(item => item.id === finish?.material);
    if (!material) return finish;
    const history = normalizeFloorFinish(finish).materialSettings;
    const settings = normalizeSettings(material, { ...history[material.id], ...patch });
    return withActiveSettings(material.id, settings, history);
}

// Copy the visible finish, not the source room's choices for other materials.
export function applyRoomFloorFinish(existing, source) {
    const next = normalizeFloorFinish(source);
    if (!next) return existing;
    const current = normalizeFloorFinish(existing);
    if (current?.material === next.material && current.style === next.style && current.textureId === next.textureId &&
        current.pattern === next.pattern && current.lengthCm === next.lengthCm &&
        current.widthCm === next.widthCm && current.rotationDeg === next.rotationDeg) return existing;
    return withActiveSettings(next.material, next.materialSettings[next.material], current?.materialSettings);
}
