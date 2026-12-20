// Tracks are locked until double-clicked; a completed drag consumes that unlock.
export function installSkyTrackGestures(canvas,{hitTest,apply,reset,commit,onLockChange,onHint}) {
 let pending=null,unlocked=null,lastTap=null,suppressUntil=0;
 const consume=e=>{e.stopImmediatePropagation();e.preventDefault();};
 const lock=kind=>{unlocked=kind;onLockChange?.(kind);};
 function down(e){
  if(e.isPrimary===false || e.button!==0){if(pending){lock(null);pending=null;}return;}
  const hit=hitTest(e);if(!hit){lock(null);lastTap=null;return;}
  const enabled=unlocked===hit.kind;
  pending={hit,x:e.clientX,y:e.clientY,pointer:e.pointerId,moved:false,enabled};
  if(enabled){consume(e);canvas.setPointerCapture(e.pointerId);}
 }
 function move(e){
  if(pending?.pointer!==e.pointerId)return;
  if(Math.hypot(e.clientX-pending.x,e.clientY-pending.y)>=5)pending.moved=true;
  if(!pending.enabled)return;
  consume(e);if(!pending.moved)return;
  const hit=hitTest(e,pending.hit.kind);if(hit)apply(hit);
 }
 function end(e){
  if(pending?.pointer!==e.pointerId)return;
  const gesture=pending;pending=null;
  if(gesture.enabled)consume(e);
  if(gesture.moved){suppressUntil=Date.now()+500;lastTap=null;}
  if(gesture.enabled && (gesture.moved || e.type==='pointercancel' || e.type==='lostpointercapture')){
   lock(null);onHint?.("locked",gesture.hit.kind,e);if(gesture.moved)commit?.(gesture.hit.kind);
  }
  if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
 }
 function click(e){
  const hit=hitTest(e);if(!hit)return;consume(e);
  if((e.button??0)!==0||Date.now()<suppressUntil)return;
  const now=Date.now();
  const same=lastTap && lastTap.kind===hit.kind && now-lastTap.time<=500 && Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<=25;
  const count=same?lastTap.count+1:1;
  lastTap={kind:hit.kind,time:now,x:e.clientX,y:e.clientY,count};
  if(count===1)onHint?.(unlocked===hit.kind?"unlocked":"locked",hit.kind,e);
  if(count===2){lock(hit.kind);onHint?.("unlocked",hit.kind,e);}
  if(count===3){onHint?.("locked",hit.kind,e);lock(null);lastTap=null;if(hit.marker)reset(hit.kind);else{apply(hit);commit?.(hit.kind);}}
 }
 const double=e=>{if(hitTest(e))consume(e);};
 const events={pointerdown:down,pointermove:move,pointerup:end,pointercancel:end,lostpointercapture:end,click,dblclick:double};
 Object.entries(events).forEach(([name,fn])=>canvas.addEventListener(name,fn,true));
 return ()=>{Object.entries(events).forEach(([name,fn])=>canvas.removeEventListener(name,fn,true));const pointer=pending?.pointer;pending=null;if(pointer!==undefined&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);};
}
