// Delay changes until a deliberate double click or a drag exceeding 5 CSS pixels.
export function installSkyTrackGestures(canvas,{hitTest,apply,reset,commit}) {
  let pending=null, suppressDoubleUntil=0;
  const consume=e=>{e.stopImmediatePropagation();e.preventDefault()};
  function down(e){
    if(!e.isPrimary||e.button!==0)return;
    const hit=hitTest(e);if(!hit)return;
    consume(e);
    pending={hit,x:e.clientX,y:e.clientY,pointer:e.pointerId,moved:false};
    canvas.setPointerCapture(e.pointerId);
  }
  function move(e){
    if(pending?.pointer!==e.pointerId)return;
    consume(e);
    if(!pending.moved&&Math.hypot(e.clientX-pending.x,e.clientY-pending.y)<5)return;
    pending.moved=true;
    const hit=hitTest(e,pending.hit.kind);
    if(hit)apply(hit);
  }
  function end(e){
    if(pending?.pointer!==e.pointerId)return;
    consume(e);
    if(pending.moved){suppressDoubleUntil=Date.now()+500;commit?.(pending.hit.kind);}
    pending=null;
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
  }
  function click(e){if(hitTest(e))consume(e)}
  function double(e){
    const hit=hitTest(e);if(!hit)return;
    consume(e);
    if(Date.now()<suppressDoubleUntil)return;
    if(hit.marker)reset(hit.kind);else {apply(hit);commit?.(hit.kind);}
  }
  const events={pointerdown:down,pointermove:move,pointerup:end,pointercancel:end,lostpointercapture:end,click,dblclick:double};
  Object.entries(events).forEach(([name,fn])=>canvas.addEventListener(name,fn,true));
  return ()=>{
    Object.entries(events).forEach(([name,fn])=>canvas.removeEventListener(name,fn,true));
    const pointer=pending?.pointer;pending=null;
    if(pointer!==undefined&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);
  };
}
