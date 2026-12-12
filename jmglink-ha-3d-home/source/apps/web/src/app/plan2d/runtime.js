import * as panelSchema from "../../../../../packages/schema/src/plan-panels.js";
import { isPlanDevice } from "../../../../../packages/schema/src/plan-device-identity.js";
import { wholeHomeInventory } from "../../../../../packages/schema/src/plan-device-registry.js";
import { derivePlan } from "./derive.js";
import { planInventory } from "./inventory.js";
import { planGeometry } from "./map.js";
import { deriveRoomFrames } from "./room-frame.js";
import { planMarkerLayout } from "./marker-layout.js";
import * as planDeviceMarkers from "./device-map.js";
import * as deviceInspect from "./device-inspect.js";
import { renderScopePanels } from "./scope-panels.js";
import { notify as notifyPlan } from "./scope-sidebar.js";
import { panelSkillScope } from "./panel-skill.js";

// Expose the 2D frame's renderer API before the project bridge receives its first snapshot.
Object.assign(window, {
  panelSchema,
  panelSkillScope,
  isPlanDevice,
  wholeHomeInventory,
  derivePlan,
  planInventory,
  planGeometry,
  deriveRoomFrames,
  planMarkerLayout,
  planDeviceMarkers,
  deviceInspect,
  renderScopePanels,
  notifyPlan,
});
