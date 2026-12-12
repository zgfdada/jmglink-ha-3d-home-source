import "./skin.css";
import "./theme.css";
import "./supplement.css";
import "./point-style.css";
import "./scope-panels.css";
import "./scope-sidebar.css";
import "./device-map.css";
import "./device-inspect.css";
import "./runtime.js";
import "./plan-ui.js";

import "../../styles/shared-device-panel.css";
import "./device-surface.css";
import "./phone-layout.css";
import { bindPhoneLayout } from "./phone-layout.js";
import { narrow } from "./page-common.js";
import { bindSkillTooltip } from "../skill-tooltip.js";

bindPhoneLayout(document, window, narrow);

bindSkillTooltip(
  document.getElementById("inspector"),
  "plan-skill-tip",
  "把下载的 SKILL.md 交给已连接 3DHome 的 AI，告诉它你想怎样调整当前区域的信息栏和快捷操作。",
);
