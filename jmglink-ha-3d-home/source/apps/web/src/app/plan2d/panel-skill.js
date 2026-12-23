export function panelSkillScope({ project, scope, floor, room }) {
  const address = { projectId: project.mcpId || project.id, scope };
  if (scope !== "home") address.floorId = floor.id;
  if (scope === "room") address.roomId = room.id;
  return address;
}
export function downloadPanelSkill() {
  const link = document.createElement("a");
  link.href = "agent-skills/ha3d-mcp-workflow.zip";
  link.download = "ha3d-mcp-workflow.zip";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
