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
  "2D 和 3D 共用全局 Skill 包。把它交给已连接 MCP 的 AI，说明要调整哪个区域的信息栏和快捷操作，或要配置哪些设备与家居。",
);
