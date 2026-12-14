// Only application-owned visual/UI preferences, never an origin's whole storage.
const keys = new Set([
  ...["ambientLight","ambientFurnitureColor","furnitureFillPeriods","furnitureColorFill","sidebarDock","cameraOrbit",
    "backgroundImage","sceneQuality","weatherForecastVisible","overviewDataSettings","sceneVisualStyle",
    "sceneStyleOverrides","surfacePaletteUpgradeV1","stylePresets"].map(key => "ha3d.home." + key),
  "ha3d.celestialLighting","ha3d.shadowIntensity","ha3d.sidebar.hidden","ha3d.sidebar.collapsed",
  "ha3d.voice.pipeline","ha3d.device-center-project-view","ha3d:show-dimensions","ha3d:show-device-labels","ha3d-resource-panel-width",
]);
export const isBackupPreference = key => keys.has(key) || /^ha3d\.home\.overviewDataSettings\.[\w.-]{1,160}$/.test(key) || /^ha3d\.catalog\.pageSize\.[\w.-]{1,80}$/.test(key);
export function portablePreferences(input) {
  const clean = {};
  let chars = 0;
  if (!input || typeof input !== "object" || Array.isArray(input)) return clean;
  for (const [k,v] of Object.entries(input)) {
    if (!isBackupPreference(k) || typeof v !== "string") continue;
    if (k === "ha3d.home.backgroundImage" && !/^"(?:data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)?"$/.test(v)) continue;
    chars += k.length + v.length;
    if (chars > 5 * 1024 * 1024 || Object.keys(clean).length > 256)
      throw Object.assign(Error("Browser preferences exceed backup size limits"),{statusCode:413});
    clean[k] = v;
  }
  return clean;
}
