import {surfaceBuiltinTextureKey} from "./surface-materials.js";
import {getCabinetFinishStyle} from "./cabinet-finishes.js";
import {FLOOR_MATERIALS} from "./room-flooring.js";

export const builtinTextureKey = (kind, material, styleId) => `builtin:${kind}:${material}:${styleId}`;

// User colours and global texture tints are both sRGB swatches.
export function multiplyTextureColor(color, tint) {
    if (!tint || tint.toLowerCase() === "#ffffff") return color;
    const base = color || "#ffffff";
    return "#" + [1, 3, 5].map(start => {
        const channel = parseInt(base.slice(start, start + 2), 16);
        const factor = parseInt(tint.slice(start, start + 2), 16) / 255;
        return Math.round(channel * factor).toString(16).padStart(2, "0");
    }).join("");
}

export function floorTexturePreference(finish, preferences) {
    if (!finish || !preferences) return;
    if (finish.textureId) return preferences[finish.textureId];
    const style = finish.style ?? FLOOR_MATERIALS.find(item => item.id === finish.material)?.styles[0].id;
    return preferences[builtinTextureKey("floor_texture", finish.material, style)];
}

export function cabinetTexturePreference(part, preferences) {
    if (!part || !preferences) return;
    if (part.textureId) return preferences[part.textureId];
    const style = getCabinetFinishStyle(part);
    return style && preferences[builtinTextureKey("cabinet_texture", style.material, style.id)];
}

// Render-time finish only. The editable project retains its independent part colour.
export function tintedCabinetPart(part, preferences) {
    const tint = cabinetTexturePreference(part, preferences)?.tint;
    if (!tint || tint.toLowerCase() === "#ffffff") return part;
    return {...part, color: multiplyTextureColor(part.color ?? getCabinetFinishStyle(part)?.color, tint)};
}

export function surfaceTexturePreference(finish, preferences) {
    if (!finish?.texture || !preferences) return;
    if (finish.texture.startsWith("tex-")) return preferences[finish.texture];
    if (finish.texture.includes("/")) return preferences[surfaceBuiltinTextureKey(...finish.texture.split("/"))];
}
