const concreteChart = "https://int.arturoflooring.com/fileadmin/MAM/110423/Arturo_INT_Colour_Overview_Concreta_2025-07.pdf";
const resinChart = "https://int.arturoflooring.com/fileadmin/MAM/154758/Arturo_Colouroverview_PU-2030_INT_2025-03.pdf";

// Approximate display colours. Grain is generated locally in world coordinates.
const mineral = [
    ["dove", "暖鸽灰", "#ad9c92"],
    ["fossil", "化石棕", "#7d7067"],
    ["pebble", "卵石灰", "#b6b0aa"],
    ["rust", "铁锈红棕", "#a26b4d"],
    ["sand", "沙丘米", "#c7ad8e"],
    ["shadow", "阴影灰褐", "#7a7571"],
    ["shell", "贝壳米白", "#cec4b8"],
    ["silver", "银砂灰", "#c3beb8"],
    ["smoke", "烟煤灰", "#5c5754"],
    ["steel", "钢灰", "#949293"],
].map(([id, label, color]) => ({
    id, label, color, motif: "mineral", ref: "Concreta · " + id[0].toUpperCase() + id.slice(1), url: concreteChart,
}));

const resin = [
    ["9001", "树脂奶白", "#e8e2d4"],
    ["6019", "树脂薄荷绿", "#bfd8bd"],
    ["5024", "树脂雾蓝", "#6596ab"],
    ["3012", "树脂陶粉", "#c58673"],
    ["1002", "树脂沙黄", "#c6a664"],
    ["7016", "树脂炭灰", "#393f43"],
].map(([ral, label, color]) => ({
    id: "pu-" + ral, label, color, motif: "resin", ref: "PU2030 · RAL " + ral, url: resinChart,
}));

export default {
    brand: "Arturo", collection: "Concreta / PU2030",
    url: "https://int.arturoflooring.com/design/design-collecties",
    styles: [...mineral, ...resin],
};
