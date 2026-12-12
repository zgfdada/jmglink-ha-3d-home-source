// 横屏借用标题栏和图例旁的空位。移动原来的节点，保留选择、焦点和监听器。
export function bindPhoneLayout(doc, win, narrow) {
  const landscape = win.matchMedia("(orientation: landscape) and (min-width: 520px) and (max-height: 540px)");
  const find = (selector) => doc.querySelector(selector);
  const scope = find(".scope-index"), project = find(".floor-title"), zoom = find(".nav-tools");
  const card = find(".cardbar"), header = find(".topinner"), board = find("#board");
  const actions = find(".topactions"), legend = find(".device-key");
  function update() {
    const layout = narrow.matches ? (landscape.matches ? "wide" : "stack") : undefined;
    if (layout === doc.body.dataset.phone) return;
    const focused = doc.activeElement;
    if (layout) doc.body.dataset.phone = layout;
    else delete doc.body.dataset.phone;
    win.frameElement?.toggleAttribute("data-plan-phone", !!layout);
    if (layout) header.insertBefore(project, actions);
    else card.prepend(project);
    if (layout === "wide") {
      header.insertBefore(scope, actions);
      legend.append(zoom);
    } else {
      card.append(scope);
      board.insertBefore(zoom, find(".scale"));
    }
    if (focused && focused !== doc.body && focused !== doc.activeElement)
      focused.focus({ preventScroll: true });
  }
  narrow.addEventListener("change", update);
  landscape.addEventListener("change", update);
  update();
}
