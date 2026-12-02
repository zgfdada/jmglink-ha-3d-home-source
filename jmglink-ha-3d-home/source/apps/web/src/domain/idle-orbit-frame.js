import {floorStackGap} from './floor-stack.js';
import {objectVerticalHeight, resolveFloorVerticalElevations, resolveVerticalReferenceFootprint} from './vertical-reference.js';

const pitch = Math.PI / 4;

// The renderer translates the visible storeys by the centre of their wall bounds.
// Dimensions below stay in project coordinates until the final centre is known.
export function idleOrbitBounds(floors, wallBounds, entities, showDevices, visibleDevice=()=>true, visibleFixtures=()=>true) {
  let xmin=Infinity, xmax=-Infinity, zmin=Infinity, zmax=-Infinity;
  let ymin=0, ymax=0, elevation=0;
  const include=(x,z,dx=0,dz=0)=>{
    if(![x,z,dx,dz].every(Number.isFinite))return;
    xmin=Math.min(xmin,x-dx); xmax=Math.max(xmax,x+dx);
    zmin=Math.min(zmin,z-dz); zmax=Math.max(zmax,z+dz);
  };
  const gap=floorStackGap(floors);
  for(const floor of floors){
    const height=floor.height??2.8;
    ymax=Math.max(ymax,elevation+height);
    for(const wall of floor.walls) {
      include(...wall.start); include(...wall.end);
    }
    for(const room of floor.rooms??[])for(const [x,z] of room.polygon??[])include(x,z);
    const offsets=resolveFloorVerticalElevations(floor,entities,{presentation:true});
    const addModel=(type,item,entity)=>{
      const fp=resolveVerticalReferenceFootprint(type,item,entity);
      if(!fp)return;
      const c=Math.abs(Math.cos(fp.rotation)), s=Math.abs(Math.sin(fp.rotation));
      include(...fp.center,(c*fp.width+s*fp.depth)/2,(s*fp.width+c*fp.depth)/2);
      const bottom=elevation+(offsets.get(type+':'+item.id)??0);
      ymin=Math.min(ymin,bottom);
      const height=type==='furniture' && Number.isFinite(item.height) ? item.height : objectVerticalHeight(item,entity,{presentation:true});
      ymax=Math.max(ymax,bottom+height);
    };
    for(const item of floor.furniture??[])addModel('furniture',item);
    if(showDevices)for(const item of floor.devices??[]){
      const entity=entities?.[item.entityId];
      if(visibleDevice(item,entity))addModel('device',item,entity);
      if(!visibleFixtures(item,entity))continue;
      for(const fixture of item.controlledLightFixtures??[]){
        if(fixture.position)include(fixture.position[0],fixture.position[2]);
      }
    }
    elevation+=height+gap;
  }
  if(xmin===Infinity){
    include(wallBounds.minX,wallBounds.minZ); include(wallBounds.maxX,wallBounds.maxZ);
  }
  return {
    target:[(xmin+xmax-wallBounds.minX-wallBounds.maxX)/2,(ymin+ymax)/2,(zmin+zmax-wallBounds.minZ-wallBounds.maxZ)/2],
    radius:Math.max(0.5,Math.hypot(xmax-xmin,zmax-zmin)/2),halfHeight:(ymax-ymin)/2,
  };
}

// Fit the enclosing vertical cylinder for every heading. The right/up/forward
// components are correlated, so a shallow house needn't fill a bounding sphere.
export function idleOrbitDistance({radius,halfHeight},width,height,insets,fov){
  const tanHalfFov=Math.tan(fov*Math.PI/360);
  const tanX=tanHalfFov*Math.max(1,width-insets.left-insets.right)/Math.max(height,1);
  const tanY=tanHalfFov*Math.max(1,height-insets.top-insets.bottom)/Math.max(height,1);
  const c=Math.cos(pitch), s=Math.sin(pitch);
  const horizontal=radius*Math.hypot(c,1/tanX)+halfHeight*s;
  const upper=radius*Math.abs(c-s/tanY)+halfHeight*Math.abs(s+c/tanY);
  const lower=radius*Math.abs(c+s/tanY)+halfHeight*Math.abs(s-c/tanY);
  return Math.max(3,Math.max(horizontal,upper,lower)*1.06);
}

export function advanceFramedOrbit(camera,controls,frame,distance,rpm,seconds){
  const dt=Math.min(seconds,0.1), blend=-Math.expm1(-6*dt);
  const position=camera.position, target=controls.target;
  const x=position.x-target.x,y=position.y-target.y,z=position.z-target.z;
  const radius=Math.hypot(x,y,z),horizontal=Math.hypot(x,z);
  const heading=Math.atan2(x,z)-2*Math.PI*rpm*dt/60;
  const currentPitch=Math.atan2(y,horizontal);
  const angle=currentPitch+(pitch-currentPitch)*blend;
  const length=radius+(distance-radius)*blend;
  target.set(target.x+(frame.target[0]-target.x)*blend,target.y+(frame.target[1]-target.y)*blend,target.z+(frame.target[2]-target.z)*blend);
  position.set(target.x+Math.sin(heading)*Math.cos(angle)*length,target.y+Math.sin(angle)*length,target.z+Math.cos(heading)*Math.cos(angle)*length);
  controls.update();
}
