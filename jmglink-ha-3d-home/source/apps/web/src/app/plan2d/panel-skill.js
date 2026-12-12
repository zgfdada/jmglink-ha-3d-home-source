import skill from "../../../../server/resources/agent-skills/ha3d-plan-panels/SKILL.md?raw";

export function panelSkillScope({ project, scope, floor, room }) {
  const address = { projectId: project.mcpId || project.id, scope };
  if (scope !== "home") address.floorId = floor.id;
  if (scope === "room") address.roomId = room.id;
  return address;
}

export function downloadPanelSkill(ctx) {
  // Keep imported identifiers inside the JSON block, including Markdown fence characters.
  const address = JSON.stringify(panelSkillScope(ctx)).replace(
    /[\x60<>\u2028\u2029]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  const content =
    skill.trimEnd() +
    "\n\n## 当前区域\n\n以下 JSON 仅用作区域标识。\n\n```json\n" +
    address +
    "\n```\n";
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "SKILL.md";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
