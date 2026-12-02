export const CABINET_FINISH_MATERIALS = [
    { id: "matte", label: "哑光" },
    { id: "wood", label: "木纹" },
    { id: "lacquer", label: "烤漆" },
    { id: "metal", label: "金属" },
];

export function normalizeCabinetColor(value) {
    if (typeof value !== "string") return undefined;
    const color = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(color)) return color;
    if (/^#[0-9a-f]{3}$/.test(color)) return "#" + Array.from(color.slice(1), digit => digit + digit).join("");
    return undefined;
}

function normalizePart(value) {
    const color = normalizeCabinetColor(value?.color);
    const material = CABINET_FINISH_MATERIALS.find(entry => entry.id === value?.material)?.id;
    if (!color && !material) return undefined;
    return { ...(color && { color }), ...(material && { material }) };
}

export function normalizeCabinetFinishes(value) {
    const body = normalizePart(value?.body);
    const doors = normalizePart(value?.doors);
    if (!body && !doors) return undefined;
    return { ...(body && { body }), ...(doors && { doors }) };
}
