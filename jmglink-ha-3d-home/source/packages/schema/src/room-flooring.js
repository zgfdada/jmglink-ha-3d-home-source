export const FLOOR_MATERIALS = [
    { id: "wood", label: "木质", lengthCm: 120, widthCm: 20 },
    { id: "ceramic", label: "陶瓷", lengthCm: 60, widthCm: 60 },
    { id: "stone", label: "天然石材", lengthCm: 90, widthCm: 60 },
    { id: "terrazzo", label: "水磨石", lengthCm: 60, widthCm: 60 },
];

export const FLOOR_STYLES = [
    { id: "natural", label: "自然原色" },
    { id: "warm", label: "奶油暖色" },
    { id: "cool", label: "现代灰调" },
    { id: "dark", label: "沉稳深色" },
];

export const MIN_FLOOR_TILE_CM = 5;
export const MAX_FLOOR_TILE_CM = 300;

function tileDimension(value, fallback) {
    return Number.isFinite(value)
        ? Math.min(MAX_FLOOR_TILE_CM, Math.max(MIN_FLOOR_TILE_CM, value))
        : fallback;
}

export function normalizeFloorFinish(value) {
    const material = FLOOR_MATERIALS.find(item => item.id === value?.material);
    if (!material) return undefined;
    return {
        material: material.id,
        style: FLOOR_STYLES.some(item => item.id === value.style) ? value.style : "natural",
        lengthCm: tileDimension(value.lengthCm, material.lengthCm),
        widthCm: tileDimension(value.widthCm, material.widthCm),
    };
}
