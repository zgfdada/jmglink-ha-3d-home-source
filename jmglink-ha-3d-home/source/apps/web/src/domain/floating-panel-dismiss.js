// Observe complete gestures without consuming scene input.
export function bindFloatingPanelDismiss(document, getPanel, close) {
  const pointers = new Set();
  let start = null, tap = false;
  const protectedTarget = target => {
    const panel = getPanel();
    return !panel || panel.contains(target) || target?.closest?.('dialog, [role="listbox"], button, a, input, select, textarea, [role="button"]');
  };
  const down = event => {
    pointers.add(event.pointerId);
    if (pointers.size !== 1 || event.isPrimary === false || event.button !== 0) {
      start = null; tap = false; return;
    }
    start = {id:event.pointerId,x:event.clientX,y:event.clientY};
    tap = !protectedTarget(event.target);
  };
  const move = event => {
    if (start?.id === event.pointerId && Math.hypot(event.clientX-start.x,event.clientY-start.y)>4) tap=false;
  };
  const up = event => { move(event); pointers.delete(event.pointerId); };
  const cancel = event => { pointers.delete(event.pointerId); start=null; tap=false; };
  const wheel = () => {tap=false;};
  const click = event => {
    const dismiss = tap && start && pointers.size === 0 && (event.button ?? 0) === 0 && !protectedTarget(event.target);
    start=null; tap=false;
    if (dismiss) close();
  };
  const listeners={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,wheel,click};
  for(const [type,fn] of Object.entries(listeners)) document.addEventListener(type,fn,true);
  return () => {for(const [type,fn] of Object.entries(listeners)) document.removeEventListener(type,fn,true);};
}
