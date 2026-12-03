import {a as React} from '../vendor/react.js';
import {u as useThree} from '../vendor/three.js';
import * as THREE from 'three';
import {skyVector} from '../domain/home-sky.js';
import {drawBody} from '../domain/sky-icon.js';
import {ignoreSceneEffectRaycast} from '../domain/scene-picking.js';

const arcColors=[0xc48122,0x607eaa];
function makeIcon(label) {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
  if(label==='北'){
    const g=canvas.getContext('2d');
    g.beginPath();g.arc(48,48,38,0,2*Math.PI);g.fillStyle='#fbf9ef';g.fill();
    g.strokeStyle='#50644d';g.lineWidth=3;g.stroke();g.fillStyle=g.strokeStyle;
    g.font='bold 36px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(label,48,48);
  }else{drawBody(canvas,label==='月'?{lit:0,waxing:true}:null)}
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  return map;
}

export default function HomeSkyTracks({tracks,bodies,north,day,onPreview,radius}) {
  const {camera,gl,invalidate}=useThree();
  const group=React.useRef(null), maps=React.useMemo(()=>['日','月','北'].map(makeIcon),[]);
  const lines=React.useMemo(()=>tracks.map(track=>{
    const samples=track.map(body=>({minute:body.minute,position:new THREE.Vector3(...skyVector(body,north))}));
    const vertices=[];
    for(let i=1;i<samples.length;i++){
      if(samples[i].minute===samples[i-1].minute+2)vertices.push(samples[i-1].position,samples[i].position);
    }
    return {samples,geometry:new THREE.BufferGeometry().setFromPoints(vertices)};
  }),[tracks,north]);
  const ring=React.useMemo(()=>new THREE.BufferGeometry().setFromPoints(Array.from({length:128},(_,i)=>new THREE.Vector3(Math.sin(i*Math.PI/64),0,Math.cos(i*Math.PI/64)))),[]);
  React.useEffect(()=>()=>{ring.dispose();maps.forEach(map=>map.dispose())},[ring,maps]);
  React.useEffect(()=>()=>lines.forEach(line=>line.geometry.dispose()),[lines]);
  React.useLayoutEffect(()=>{
    drawBody(maps[1].image,bodies[1]);maps[1].needsUpdate=true;invalidate();
  },[bodies,maps,invalidate]);
  React.useEffect(()=>{
    const canvas=gl.domElement, projected=new THREE.Vector3();
    let drag=null;
    function nearest(event,index=null) {
      const rect=canvas.getBoundingClientRect();let best=null;
      group.current.updateWorldMatrix(true,false);
      lines.forEach(({samples},i)=>{
        if(index!==null&&i!==index)return;
        for(const {minute,position} of samples){
          projected.copy(position).applyMatrix4(group.current.matrixWorld).project(camera);
          if(projected.z < -1||projected.z>1)continue;
          const dx=rect.left+(projected.x+1)*rect.width/2-event.clientX,dy=rect.top+(1-projected.y)*rect.height/2-event.clientY;
          const distance=dx*dx+dy*dy;
          if(!best||distance<best.distance)best={index:i,minute,distance};
        }
      });return best;
    }
    function down(event){
      if(!event.isPrimary||event.button!==0)return;
      const hit=nearest(event);if(!hit||hit.distance>100)return;
      event.stopImmediatePropagation();event.preventDefault();
      drag={index:hit.index,pointer:event.pointerId};canvas.setPointerCapture(event.pointerId);
      onPreview(day+hit.minute*60000);
    }
    function move(event){
      if(drag?.pointer!==event.pointerId)return;
      event.stopImmediatePropagation();const hit=nearest(event,drag.index);
      if(hit)onPreview(day+hit.minute*60000);
    }
    function end(event){
      if(drag?.pointer!==event.pointerId)return;
      event.stopImmediatePropagation();drag=null;
      if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
    }
    const events={pointerdown:down,pointermove:move,pointerup:end,pointercancel:end,lostpointercapture:end};
    Object.entries(events).forEach(([name,fn])=>canvas.addEventListener(name,fn,true));
    return ()=>{
      Object.entries(events).forEach(([name,fn])=>canvas.removeEventListener(name,fn,true));
      if(drag&&canvas.hasPointerCapture(drag.pointer))canvas.releasePointerCapture(drag.pointer);
    };
  },[lines,camera,gl,onPreview,day]);
  function marker(index,position,size,visible=true){
    return <sprite key={index} visible={visible} renderOrder={9} position={position} scale={[size,size,1]} raycast={ignoreSceneEffectRaycast}>
      <spriteMaterial map={maps[index]} transparent depthTest={false} depthWrite={false} toneMapped={false}/>
    </sprite>;
  }
  return <group ref={group} scale={radius} position={[0,.24,0]}>
    <lineLoop geometry={ring} raycast={ignoreSceneEffectRaycast}><lineBasicMaterial color={0xb6ac94} transparent opacity={.52} depthWrite={false}/></lineLoop>
    {lines.map(({geometry},i)=><lineSegments key={i} geometry={geometry} renderOrder={8} raycast={ignoreSceneEffectRaycast}><lineBasicMaterial color={arcColors[i]} transparent opacity={.84} depthTest={false} depthWrite={false} toneMapped={false}/></lineSegments>)}
    {bodies.map((body,i)=>marker(i,skyVector(body,north),.135,body.elevation>0))}
    {marker(2,skyVector({azimuth:0,elevation:0},north),.11)}
  </group>;
}
