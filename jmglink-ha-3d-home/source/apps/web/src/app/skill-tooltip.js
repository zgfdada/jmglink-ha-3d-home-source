import "./skill-tooltip.css";

// Keep the hint outside the clipped 2D card and the draggable 3D panel.
export function bindSkillTooltip(root, id, text) {
  const hint = document.createElement("div");
  hint.className = "home-skill-tooltip";
  hint.id = id;
  hint.setAttribute("role", "tooltip");
  hint.textContent = text;
  hint.hidden = true;
  document.body.append(hint);

  const events = new AbortController();
  const on = (el, type, listener, capture = false) =>
    el.addEventListener(type, listener, { signal: events.signal, capture });
  const control = () => root.querySelector('[aria-describedby="' + id + '"]');
  let timer;
  function hide() {
    clearTimeout(timer);
    hint.hidden = true;
  }
  function show(event) {
    const target = control();
    if (!target?.contains(event.target) || event.pointerType === "touch") return;
    if (event.type === "focusin" && !target.matches(":focus-visible")) return;
    clearTimeout(timer);
    const rect = target.getBoundingClientRect();
    hint.hidden = false;
    const edge = 10, gap = 8;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const left = (rect.left + rect.right - hint.offsetWidth) / 2;
    const below = rect.bottom + gap;
    const above = rect.top - gap - hint.offsetHeight;
    const top = below + hint.offsetHeight <= height - edge ? below : above;
    hint.style.left = Math.max(edge, Math.min(left, width - hint.offsetWidth - edge)) + "px";
    hint.style.top = Math.max(edge, top) + "px";
  }
  function leave() {
    if (hint.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!hint.matches(":hover") && !control()?.matches(":hover, :focus-visible")) hide();
    }, 140);
  }

  // The 2D sidebar replaces its descendants on live device updates.
  on(root, "pointerover", show);
  on(root, "focusin", show);
  on(root, "pointerout", leave);
  on(root, "pointerleave", leave);
  on(root, "focusout", leave);
  on(hint, "pointerleave", leave);
  on(root, "click", hide);
  on(document, "keydown", event => { if (event.key === "Escape") hide(); });
  on(window, "scroll", hide, true);
  on(window, "resize", hide);
  on(window, "blur", hide);
  return () => {
    events.abort();
    hide();
    hint.remove();
  };
}
