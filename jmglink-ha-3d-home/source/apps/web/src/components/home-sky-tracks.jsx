import {a as React} from '../vendor/react.js';
import {u as useThree} from '../vendor/three.js';
import * as THREE from 'three';
import {skyVector} from '../domain/home-sky.js';
import {drawBody} from '../domain/sky-icon.js';
import {ignoreSceneEffectRaycast} from '../domain/scene-picking.js';

import {createSkyTrackHint} from '../domain/sky-track-hint.js';
import {installSkyTrackGestures} from '../domain/sky-track-gestures.js';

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

export default function HomeSkyTracks({tracks,bodies,north,day,onPreview,onResetTime,onNorthChange,onResetNorth,onCommit,radius}) {
  const {camera,gl,invalidate}=useThree();
  const [unlocked,setUnlocked]=React.useState(null);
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
  // Keep the gesture installed while time/north changes during dragging.
  const latest=React.useRef(null);
  latest.current={lines,bodies,north,day,onPreview,onResetTime,onNorthChange,onResetNorth,onCommit};
  React.useEffect(()=>{
    const canvas=gl.domElement, projected=new THREE.Vector3();
    function hitTest(event,kind=null){
      if(!group.current)return null;
      const state=latest.current,rect=canvas.getBoundingClientRect();
      group.current.updateWorldMatrix(true,false);
      function distance(position){
        projected.copy(position).applyMatrix4(group.current.matrixWorld).project(camera);
        if(projected.z < -1||projected.z>1)return Infinity;
        return Math.hypot(rect.left+(projected.x+1)*rect.width/2-event.clientX,rect.top+(1-projected.y)*rect.height/2-event.clientY);
      }
      if(kind===null){
        // Markers take precedence at crossings; triple click restores their mode.
        const markers=[...state.bodies.map((body,i)=>({kind:i,body})),{kind:'north',body:{azimuth:0,elevation:0}}];
        let marker=null;
        for(const item of markers){
          if(item.kind!=='north'&&item.body.elevation<=0)continue;
          const d=distance(new THREE.Vector3(...skyVector(item.body,state.north)));
          if(d<=22&&(!marker||d<marker.distance))marker={kind:item.kind,marker:true,distance:d};
        }
        if(marker)return marker;
      }
      let best=null;
      function consider(hit,position){
        const d=distance(position);
        if(!best||d<best.distance)best={...hit,distance:d};
      }
      state.lines.forEach(({samples},i)=>{
        if(kind!==null&&kind!==i)return;
        samples.forEach(({minute,position})=>consider({kind:i,minute},position));
      });
      if(state.onNorthChange&&(kind===null||kind==='north')){
        for(let angle=0;angle<360;angle++)consider({kind:'north',angle},new THREE.Vector3(...skyVector({azimuth:0,elevation:0},angle)));
      }
      return best&&(kind!==null||best.distance<=10)?best:null;
    }
    const hint=createSkyTrackHint(canvas);
    const disposeGestures=installSkyTrackGestures(canvas,{
      onHint:hint.show,
      hitTest,
      onLockChange:kind=>{setUnlocked(kind);invalidate();},
      commit:kind=>latest.current.onCommit?.(kind),
      apply:hit=>{
        const state=latest.current;
        if(hit.kind==='north')state.onNorthChange?.(hit.angle);
        else state.onPreview?.(state.day+hit.minute*60000);
      },
      reset:kind=>{
        const state=latest.current;
        if(kind==='north')state.onResetNorth?.();else state.onResetTime?.();
      }
    });
    return ()=>{disposeGestures();hint.dispose();};
  },[camera,gl]);
  function marker(index,position,size,visible=true){
    return <sprite key={index} visible={visible} renderOrder={9} position={position} scale={[size,size,1]} raycast={ignoreSceneEffectRaycast}>
      <spriteMaterial color={unlocked===(index===2?"north":index)?"#a3ffb0":"#ffffff"} map={maps[index]} transparent depthTest={false} depthWrite={false} toneMapped={false}/>
    </sprite>;
  }
  return <group ref={group} scale={radius} position={[0,.24,0]}>
    <lineLoop geometry={ring} raycast={ignoreSceneEffectRaycast}><lineBasicMaterial color={unlocked==='north'?0x71d68b:0xb6ac94} transparent opacity={.52} depthWrite={false}/></lineLoop>
    {lines.map(({geometry},i)=><lineSegments key={i} geometry={geometry} renderOrder={8} raycast={ignoreSceneEffectRaycast}><lineBasicMaterial color={unlocked===i?0x71d68b:arcColors[i]} transparent opacity={.84} depthTest={false} depthWrite={false} toneMapped={false}/></lineSegments>)}
    {bodies.map((body,i)=>marker(i,skyVector(body,north),.135,body.elevation>0))}
    {marker(2,skyVector({azimuth:0,elevation:0},north),.11)}
  </group>;
}
