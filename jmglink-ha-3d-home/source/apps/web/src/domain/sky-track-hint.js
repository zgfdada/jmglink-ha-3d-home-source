// A transient, non-interactive bubble beside the pointer; never intercept scene input.
export function createSkyTrackHint(canvas) {
 const doc=canvas.ownerDocument, bubble=doc.createElement('div');
 bubble.setAttribute('role','status');bubble.setAttribute('aria-live','polite');
 Object.assign(bubble.style,{position:'fixed',zIndex:'10000',pointerEvents:'none',maxWidth:'260px',padding:'11px 15px',borderRadius:'14px',background:'rgba(19,31,47,.94)',color:'#fff',border:'1px solid rgba(255,255,255,.25)',boxShadow:'0 6px 24px #0005',font:'14px/1.6 sans-serif',whiteSpace:'pre-line',display:'none'});
 doc.body.appendChild(bubble);let timer;
 return {show(state,kind,event){
  clearTimeout(timer);const label=kind==='north'?'北向':kind===0?'太阳轨道':'月亮轨道';
  bubble.textContent=state==='unlocked'?'🔓 '+label+'已解锁\n可以拖动，松手自动锁定':'🔒 '+label+'已锁定\n双击轨道或图标后可拖动';
  bubble.style.display='block';const win=doc.defaultView;
  bubble.style.left=Math.max(12,Math.min(event.clientX+18,win.innerWidth-bubble.offsetWidth-12))+'px';
  bubble.style.top=Math.max(12,Math.min(event.clientY+18,win.innerHeight-bubble.offsetHeight-12))+'px';
  timer=setTimeout(()=>{bubble.style.display='none';},3000);
 },dispose(){clearTimeout(timer);bubble.remove();}};
}
