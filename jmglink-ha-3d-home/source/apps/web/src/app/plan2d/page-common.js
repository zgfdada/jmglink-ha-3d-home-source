import { bindPlanTheme } from "./theme.js";

const $ = (selector) => document.querySelector(selector);
const icons = {
  home: '<path d="m3 11 9-8 9 8M5.5 10v10h5v-6h3v6h5V10"/>',
  plan: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M12 3v7h9M3 13h6v8M12 10v4"/>',
  room: '<path stroke-width=".9" d="M3 2h13v3h5v16H8v-4H3zM3 9h7v8m5-12v8h6M10 12h5m-1 4h7M6 3v6"/>',
  sliders:
    '<path d="M3 7h5m5 0h8M3 17h9m5 0h4"/><circle cx="10.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  focus: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="3"/>',
  pointer: '<path d="m5 3 14 9-7 1-3 7z"/>',
  light: '<path d="M9 17c0-2.7-3-3.7-3-7a6 6 0 1 1 12 0c0 3.3-3 4.3-3 7zM10 20h4"/>',
  climate:
    '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5M3.6 10.4l3.5-.9-.9-3.4m11.6 11.8-.9-3.4 3.5-.9m-17.8 0 3.5.9-.9 3.4M17.8 6.1l-.9 3.4 3.5.9"/>',
  cover: '<path d="M3 4h18M4 6v14h5l-2-8c3-1 4-4 4-6M20 6v14h-5l2-8c-3-1-4-4-4-6M5 13h3m8 0h3"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="m5 5 14 14m0-14L5 19"/>',
};
function icon(key) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    icons[key] +
    "</svg>"
  );
}
function paintIcons(root) {
  for (const node of root.querySelectorAll("[data-icon]")) node.innerHTML = icon(node.dataset.icon);
}
const map = $("#map"),
  labels = $("#labels");
const portrait = matchMedia("(orientation: portrait)"),
  narrow = matchMedia("(max-width: 700px), (orientation: landscape) and (max-width: 1000px) and (max-height: 540px)");
bindPlanTheme(portrait);
paintIcons(document);
const settings = $("#settings"),
  options = $("#options");
options.onclick = () => {
  settings.showModal();
  window.frameElement?.toggleAttribute("data-plan-settings", true);
  options.setAttribute("aria-expanded", "true");
};
settings.onclose = () => {
  window.frameElement?.removeAttribute("data-plan-settings");
  options.setAttribute("aria-expanded", "false");
};
settings.onclick = (event) => {
  if (event.target === settings) {
    const b = settings.getBoundingClientRect();
    if (
      event.clientX < b.left ||
      event.clientX > b.right ||
      event.clientY < b.top ||
      event.clientY > b.bottom
    )
      settings.close();
  }
};
$("#showFurn").onchange = (event) => map.classList.toggle("no-furniture", !event.target.checked);
export { $, map, labels, narrow, paintIcons };
export function escapeText(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
}
export function bindMapNavigation({ view, viewport, pan, suppress }) {
  narrow.addEventListener("change", view);
  $("#showLabels").onchange = (event) => {
    labels.classList.toggle("hide-text", !event.target.checked);
    view();
  };
  let drag;
  map.addEventListener("pointerdown", (event) => {
    suppress(false);
    const { cx, cy, zoom } = viewport();
    const scale = map.getScreenCTM()?.a;
    if (zoom > 1 && event.button === 0 && scale > 0) {
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, cx, cy, scale, moved: false };
    }
  });
  map.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) map.setPointerCapture(event.pointerId);
    drag.moved = true;
    $("#board").classList.add("dragging");
    pan(drag.cx - dx / drag.scale, drag.cy - dy / drag.scale);
    view();
  });
  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    if (drag.moved) suppress(true);
    drag = null;
    $("#board").classList.remove("dragging");
  }
  map.addEventListener("pointerup", endDrag);
  map.addEventListener("pointercancel", endDrag);
  map.addEventListener("pointerleave", (event) => {
    if (!drag?.moved) endDrag(event);
  });
}
