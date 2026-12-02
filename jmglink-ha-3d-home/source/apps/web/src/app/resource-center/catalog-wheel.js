// Browsers expose both physical wheel notches and touchpad momentum as wheel events.
// Require a fresh gesture at the boundary so reaching it never also changes page.
export function createWheelGesture() {
  let previousTime = -Infinity, previousDirection = 0, turned = false;
  return (time, direction, atBoundary, canTurn) => {
    const fresh = direction !== previousDirection || time - previousTime > 180;
    previousTime = time;
    previousDirection = direction;
    if (fresh) turned = false;
    if (turned) return 'absorb';
    if (!fresh || !atBoundary || !canTurn) return 'scroll';
    turned = true;
    return 'turn';
  };
}

const wheelOwners = [
  'input', 'select', 'textarea', '[contenteditable]:not([contenteditable="false"])',
  'canvas', 'iframe', '[role="slider"]', '[role="dialog"]', 'dialog',
  '.cm-editor', '.sb-code-area:not(.rd-widget-info)', '.sb-dev-inspector', '.motion-code-panel',
  '.sb-widget-live-preview', '.sb-design-preview', '.cl-preview',
  '.rd-portable-preview', '.motion-resource-preview', '.ddc-model-editor-preview',
].join(',');

export function bindCatalogWheel(viewport, getPage, pending) {
  const gesture = createWheelGesture();
  function wheel(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.altKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const path = event.composedPath();
    const containerIndex = path.indexOf(viewport);
    if (containerIndex < 0) return;
    const inside = path.slice(0, containerIndex).filter(node => node.nodeType === 1);
    if (inside.some(node => node.matches(wheelOwners)) || inside.some(node => node.classList.contains('rd-footer-host'))) return;
    const scrollAreas = inside.filter(node => /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY));
    const direction = Math.sign(event.deltaY);
    const atBoundary = scrollAreas.every(node => direction > 0
      ? node.scrollTop + node.clientHeight >= node.scrollHeight - 1
      : node.scrollTop <= 1);
    const {offset, size, total, disabled, onChange} = getPage();
    const target = offset + direction * size;
    const action = gesture(event.timeStamp, direction, atBoundary, !disabled && target >= 0 && target < total);
    if (action === 'scroll') return;
    event.preventDefault();
    if (action === 'turn') {
      pending.current = {offset:target, direction, scrollAreas};
      onChange(target);
    }
  }
  viewport.addEventListener('wheel', wheel, {passive:false});
  return () => viewport.removeEventListener('wheel', wheel);
}
