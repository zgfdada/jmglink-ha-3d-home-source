export const DEFAULT_PLAN_THEME = "green";

const presets = new Set([DEFAULT_PLAN_THEME, "blue", "violet", "orange"]);

export function isPlanTheme(value) {
  return typeof value === "string" && (presets.has(value) || /^#[0-9a-f]{6}$/i.test(value));
}
