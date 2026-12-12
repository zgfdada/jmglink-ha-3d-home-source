import { downloadPanelSkill } from "./panel-skill.js";
import { escapeText as safe } from "./page-common.js";
const paths = {
  home: "M2.5 11 12 3l9.5 8M5 10v10h5v-6h4v6h5V10",
  away: "M12 5V3H4v18h8v-2m-3-7h12m-5-5 5 5-5 5",
  light: "M9 17c0-2.8-3.5-3.6-3.5-8a6.5 6.5 0 0 1 13 0c0 4.4-3.5 5.2-3.5 8zM10 21h4",
  power: "M12 2v10M6.3 5.6a9 9 0 1 0 11.4 0",
  curtain: "M2 4h20M4 5v15h5l-2-8c3-1 4-4 4-7m9 0v15h-5l2-8c-3-1-4-4-4-7M5 13h3m8 0h3",
  climate:
    "M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M3.6 10l3.6-1-.9-3.3m11.4 12.6-.9-3.3 3.6-1M3.6 14l3.6 1-.9 3.3m11.4-12.6-.9 3.3 3.6 1",
  reading: "M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14",
  film: "M3 9h18v11H3zM3 9 2 5l18-3 1 4zM7 4l3 4m3-5 3 4M10 12l5 2.5-5 2.5z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5",
  moon: "M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15ZM17 3v6m-3-3h6",
  devices: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  camera: "M3 6h12v12H3zM15 10l6-3v10l-6-3z",
  offline:
    "M3 3l18 18M2 9a16 16 0 0 1 4-2m4-1a15 15 0 0 1 12 3M5 13a11 11 0 0 1 5-2m5.4 0a11 11 0 0 1 3.6 2M8 17a6 6 0 0 1 7-1m-3 4h.01",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
};
function glyph(name) {
  const type = Object.hasOwn(paths, name) ? name : "power";
  return (
    '<svg class="sb-icon sb-' +
    type +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true"><path d="' +
    paths[type] +
    '"/></svg>'
  );
}
function miniPlan(ctx) {
  const floor = ctx.scope === "home" ? ctx.project.floors.find((f) => f.rooms.length) : ctx.floor;
  if (!floor?.rooms.length) return "";
  const shapes = [];
  for (const [id, points] of floor.polygons) {
    const selected = ctx.room?.id === id;
    shapes.push(
      '<polygon points="' +
        points.map((point) => point.slice(0, 2).join(",")).join(" ") +
        '" fill="' +
        (selected ? "currentColor" : "none") +
        '"/>',
    );
  }
  return (
    '<svg class="sb-plan" aria-hidden="true" viewBox="' +
    floor.bounds.join(" ") +
    '">' +
    shapes.join("") +
    "</svg>"
  );
}
function curtainRow(label, { position, status }) {
  const hasPosition = position !== null;
  const amount = hasPosition
    ? '<span>' + safe(status) + '</span><strong>' + safe(position) + '<small>%</small></strong>'
    : '<span>' + safe(status) + '</span>';
  const indicator = hasPosition
    ? '<div class="sb-drape" aria-hidden="true" style="--opening:' + position + '%">' +
      '<div class="sb-rail"></div><div class="sb-glass">' +
      '<svg viewBox="0 0 280 44" preserveAspectRatio="none">' +
      '<path class="sb-ridge" d="M0 26Q24 6 54 22T107 29Q126 20 154 30T211 18Q240 5 280 22V44H0Z"/>' +
      '<path class="sb-hill" d="M0 34Q48 23 90 33T173 34Q209 22 242 30T280 28V44H0Z"/>' +
      '</svg><i></i><i></i></div></div>'
    : "";
  return (
    '<div class="sb-stat sb-curtain-row"><span class="sb-symbol">' + glyph("curtain") + '</span>' +
    '<div class="sb-caption"><span>' + safe(label) + '</span></div>' +
    '<div class="sb-opening">' + amount + '</div>' + indicator + '</div>'
  );
}
function infoRow(row, metric) {
  if (metric?.curtain) return curtainRow(row.label, metric.curtain);
  const value = metric?.value ?? "暂无数据";
  const numeric = typeof value === "number";
  const unit = metric?.unit ? "<small>" + safe(metric.unit) + "</small>" : "";
  const detail = metric?.detail ? "<p>" + safe(metric.detail) + "</p>" : "";
  return (
    '<div class="sb-stat"><span class="sb-symbol">' +
    glyph(metric?.icon || "devices") +
    "</span>" +
    '<div class="sb-caption"><span>' +
    safe(row.label) +
    "</span>" +
    detail +
    "</div>" +
    '<strong class="' +
    (numeric ? "sb-amount" : "sb-value") +
    '">' +
    safe(value) +
    unit +
    "</strong></div>"
  );
}
function quickButton(row, index, plan) {
  const detail = plan?.description || "绑定的设备或操作暂不可用";
  const hint = !plan ? "暂不可用" : row.steps.length > 1 ? row.steps.length + " 个动作" : "";
  return (
    '<button class="sb-quick" type="button" data-quick="' +
    index +
    '" title="' +
    safe(detail) +
    '" aria-label="' +
    safe(row.label) +
    '"' +
    (plan ? "" : " disabled") +
    ">" +
    '<span class="sb-top">' +
    glyph(row.icon) +
    (hint ? "<small>" + hint + "</small>" : "") +
    "</span><strong>" +
    safe(row.label) +
    "</strong></button>"
  );
}
let toastTimer;
function notify(message) {
  let el = document.querySelector(".sb-toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "sb-toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  clearTimeout(toastTimer);
  el.textContent = message;
  el.hidden = false;
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}
function render(aside, ctx, bindings) {
  const { scope, project, floor, room } = ctx;
  const name = scope === "home" ? project.name : room?.name || floor.name;
  const context = scope === "home" ? "全屋" : room ? floor.name + " / 房间" : "楼层";

  const { sections, metrics } = bindings;
  const metricById = new Map(metrics.map((metric) => [metric.id, metric]));
  const actions = sections.actions.map(bindings.resolve);
  const info = sections.info.map((row) => infoRow(row, metricById.get(row.source))).join("");
  const shortcuts = sections.actions
    .map((row, index) => quickButton(row, index, actions[index]))
    .join("");
  aside.innerHTML =
    '<section class="sb-card" aria-label="信息栏"><header class="sb-heading">' +
    miniPlan(ctx) +
    '<div class="sb-place"><span>' +
    safe(context) +
    "</span><h2>" +
    safe(name) +
    "</h2></div>" +
    '<button class="sb-edit" type="button" data-skill aria-describedby="plan-skill-tip">' +
    glyph("download") +
    "下载 Skill</button></header>" +
    '<div class="sb-body"><h3>信息栏</h3>' +
    (info || '<p class="sb-empty">暂无信息项</p>') +
    "</div></section>" +
    '<section class="sb-card sb-body" aria-label="快捷操作"><h3>快捷操作</h3>' +
    (shortcuts
      ? '<div class="sb-actions">' + shortcuts + "</div>"
      : '<p class="sb-empty">暂无快捷操作</p>') +
    "</section>";
  aside.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    if (button.hasAttribute("data-skill")) {
      try {
        downloadPanelSkill(ctx);
      } catch {
        notify("暂时无法下载当前区域的 Skill");
      }
      return;
    }
    const index = Number(button.dataset.quick);
    const plan = actions[index];
    if (!plan) return;
    ctx.applyChanges(plan.updates);
  };
}
export { render, notify };
