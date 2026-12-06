import {SURFACE_MATERIALS} from "./surface-materials.js";
import { normalizeTextureId } from "./texture-reference.js";

export const CABINET_FINISH_MATERIALS = [
    { id: "matte", label: "哑光" },
    { id: "wood", label: "木纹" },
    { id: "lacquer", label: "烤漆" },
    { id: "metal", label: "金属" },
];

// References document the finish or panel construction. Colours are local preview defaults.
export const CABINET_FINISH_STYLES = [
    {
        id: "minimalist", label: "现代极简", color: "#eeefec", motif: "slab", material: "matte",
        ref: "IKEA VEDDINGE", url: "https://www.ikea.com/us/en/p/veddinge-door-white-80266802/",
    },
    {
        id: "nordic", label: "北欧浅橡", color: "#cdb18c", motif: "oak", material: "wood",
        ref: "Reform STRAP · Natural oak", url: "https://www.reformcph.com/us/kitchens/collections/strap-bjarke-ingels-group",
    },
    {
        id: "walnut", label: "中古胡桃", color: "#76523e", motif: "walnut", material: "wood",
        ref: "IKEA TISTORP", url: "https://www.ikea.com/us/en/rooms/kitchen/tistorp-brown-walnut-effect-kitchen-guide-pub9b10d390/",
    },
    {
        id: "fluted", label: "竖纹格栅", color: "#b79167", motif: "fluted", material: "wood",
        ref: "Superfront Vertical Wood", url: "https://superfront.com/en_us/shop/kitchens/ikea-faktum/vertical/wood",
    },
    {
        id: "shaker", label: "经典框线", color: "#e3e1d9", motif: "shaker", material: "matte",
        ref: "IKEA AXSTAD", url: "https://www.ikea.com/us/en/p/axstad-door-matte-white-60426081/",
    },
    {
        id: "cream", label: "奶油柔白", color: "#efdec8", motif: "satin", material: "lacquer",
        ref: "IKEA HAVSTORP · Beige", url: "https://www.ikea.com/us/en/p/havstorp-door-beige-30475313/",
    },
    {
        id: "industrial", label: "工业拉丝", color: "#a2a8aa", motif: "brushed-metal", material: "metal",
        ref: "Reform REFLECT", url: "https://www.reformcph.com/en/kitchens/collections/reflect-jean-nouvel",
    },
    {
        id: "heritage", label: "深色叠框", color: "#454b49", motif: "moulded", material: "lacquer",
        ref: "IKEA BODBYN · Panel profile", url: "https://www.ikea.com/us/en/rooms/kitchen/bodbyn-off-white-kitchen-guide-pubd6f3a1c0/",
    },
];

export function getCabinetFinishStyle(part) {
    return CABINET_FINISH_STYLES.find(style => style.id === part?.style);
}

export function normalizeCabinetColor(value) {
    if (typeof value !== "string") return undefined;
    const color = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(color)) return color;
    if (/^#[0-9a-f]{3}$/.test(color)) return "#" + Array.from(color.slice(1), digit => digit + digit).join("");
    return undefined;
}

function normalizePart(value) {
    const color = normalizeCabinetColor(value?.color);
    const textureId = normalizeTextureId(value?.textureId);
    const legacyMaterial = CABINET_FINISH_MATERIALS.find(entry => entry.id === value?.material)?.id;
    const textureMaterial = legacyMaterial || SURFACE_MATERIALS.find(entry => entry.id === value?.material)?.id;
    if (textureId) return { textureId, ...(textureMaterial && { material: textureMaterial }), ...(color && { color }) };
    const style = getCabinetFinishStyle(value);
    if (style) return { style: style.id, ...(color && { color }) };
    if (!color && !legacyMaterial) return undefined;
    return { ...(color && { color }), ...(legacyMaterial && { material: legacyMaterial }) };
}

export function normalizeCabinetFinishes(value) {
    const body = normalizePart(value?.body);
    const doors = normalizePart(value?.doors);
    if (!body && !doors) return undefined;
    return { ...(body && { body }), ...(doors && { doors }) };
}
