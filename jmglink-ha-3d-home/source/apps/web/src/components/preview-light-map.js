import {CanvasTexture, LinearFilter, Vector4} from 'three';
import {resolveBeamAngle} from '../domain/light-beam-settings.js';
import {fixtureTemperatureColor,resolveLightChromaticity} from '../domain/light-color.js';

// Cache the unobstructed footprint in floor coordinates. Some imported lamps have no room ID.
function visibleFootprint(x,z,walls){
  const angles=Array.from({length:32},(_,i)=>i*Math.PI/16);
  for(const {start,end} of walls){
    for(const [px,pz] of [start,end]){
      const a=Math.atan2(pz-z,px-x);
      angles.push(a-.00001,a,a+.00001);
    }
  }
  const path=new Path2D();
  const directions=[...new Set(angles.map(a=>(a+2*Math.PI)%(2*Math.PI)))].sort((a,b)=>a-b);
  directions.forEach((angle,i)=>{
    const dx=Math.cos(angle),dz=Math.sin(angle);
    let distance=8;
    for(const {start:[ax,az],end:[bx,bz]} of walls){
      const wx=bx-ax,wz=bz-az,det=dx*wz-dz*wx;
      if(Math.abs(det)<1e-9)continue;
      const t=((ax-x)*wz-(az-z)*wx)/det;
      const u=((ax-x)*dz-(az-z)*dx)/det;
      if(t>.00001 && t<distance && u>=0 && u<=1)distance=t;
    }
    if(i)path.lineTo(x+distance*dx,z+distance*dz);
    else path.moveTo(x+distance*dx,z+distance*dz);
  });
  path.closePath();
  return path;
}

export function createPreviewLightMap(floor){
  const points=floor.rooms.flatMap(room=>room.polygon);
  const xs=points.map(p=>p[0]), zs=points.map(p=>p[1]);
  const left=Math.min(0,...xs)-1, top=Math.min(0,...zs)-1;
  const width=Math.max(1,...xs)-left+1, height=Math.max(1,...zs)-top+1;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const texture=new CanvasTexture(canvas);
  texture.flipY=false; texture.minFilter=LinearFilter;
  texture.generateMipmaps=false;
  const rooms=new Path2D();
  for(const room of floor.rooms){
    if(room.polygon.length<3)continue;
    room.polygon.forEach(([x,z],i)=>i?rooms.lineTo(x,z):rooms.moveTo(x,z));
    rooms.closePath();
  }
  return {canvas,texture,rooms,roofShade:{value:0},footprints:new Map(),walls:(floor.walls??[]).filter(w=>!w.virtual&&!w.transparent),bounds:new Vector4(left,top,width,height)};
}

// A floor-space light map keeps shader cost independent of the number of lights.
export function paintPreviewLights(map,floor,entities,settings){
  const ctx=map.canvas.getContext('2d');
  const {x:left,y:top,z:width,w:height}=map.bounds;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,256,256);
  ctx.setTransform(256/width,0,0,256/height,-left*256/width,-top*256/height);
  ctx.fillStyle='black';
  ctx.fill(map.rooms);
  const draw=(fixture,entity,model)=>{
    const [x,y,z]=fixture.position??[];
    if(!Number.isFinite(x)||!Number.isFinite(z))return;
    const angle=resolveBeamAngle(settings?.beam,model,fixture.id);
    const radius=Math.max(.12,Math.max(1,y||floor.height)*Math.tan(angle*Math.PI/360));
    const attributes=entity.attributes??{};
    const color=resolveLightChromaticity(entity,fixtureTemperatureColor(attributes.color_temp_kelvin)).color;
    const strength=(settings?.fixture?.illumination??1.15)*Math.min(1,(attributes.brightness??255)/255);
    if(strength<=0)return;
    ctx.save();
    const key=x+','+z;
    if(!map.footprints.has(key))map.footprints.set(key,visibleFootprint(x,z,map.walls));
    ctx.clip(map.footprints.get(key));
    const fade=ctx.createRadialGradient(x,z,0,x,z,radius);
    fade.addColorStop(0,color);fade.addColorStop(.30,color+'df');fade.addColorStop(.65,color+'60');fade.addColorStop(1,color+'00');
    ctx.globalAlpha=1-Math.exp(-strength*2.2/(1+radius*.35));
    ctx.globalCompositeOperation='screen';ctx.fillStyle=fade;
    ctx.fillRect(x-radius,z-radius,2*radius,2*radius);
    ctx.restore();
  };
  for(const device of floor.devices??[]){
    const entity=entities?.[device.entityId];
    if(entity?.state!=='on')continue;
    if(device.kind==='light'||entity.domain==='light'||/^(switch\.)?light\./.test(device.modelId))draw(device,entity,device.modelId);
    for(const fixture of device.controlledLightFixtures??[])draw(fixture,entity,fixture.modelId??'light.downlight');
  }
  map.texture.needsUpdate=true;
}
