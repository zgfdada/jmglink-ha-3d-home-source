import {Box3, Vector3, Ray, MathUtils} from 'three';
const clamp = MathUtils.clamp;
const vec = a => new Vector3(...a);
const valid = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
export function deviceFocusBounds(root) {
  root.updateWorldMatrix(true, true);
  const bounds = new Box3();
  root.traverseVisible(node => {
    if (!node.isMesh || !node.geometry || node.userData.deviceFocusIgnore) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.every(m => m?.visible === false || (m?.transparent && m.opacity < .1))) return;
    node.geometry.computeBoundingBox();
    node.computeBoundingBox?.();
    const local=node.boundingBox??node.geometry.boundingBox;
    if (local) bounds.union(local.clone().applyMatrix4(node.matrixWorld));
  });
  return bounds.isEmpty() ? null : bounds;
}
export function segmentBlocked(a,b,boxes,clearance=0) {
  const length = a.distanceTo(b);
  if(length < 1e-6) return false;
  const ray = new Ray(a, b.clone().sub(a).normalize());
  return boxes.some(box => {
    const expanded = box.clone().expandByScalar(clearance);
    if(expanded.containsPoint(a) || expanded.containsPoint(b)) return true;
    const hit=ray.intersectBox(expanded,new Vector3());
    return hit && hit.distanceTo(a) < length - .025;
  });
}
export function captureDeviceFocusView(camera,controls,bounds) {
  if(!bounds || bounds.isEmpty() || !controls?.target)return null;
  const center=bounds.getCenter(new Vector3());
  const value={version:1,positionOffset:camera.position.clone().sub(center).toArray(),targetOffset:controls.target.clone().sub(center).toArray(),fov:camera.fov,zoom:camera.zoom};
  return isDeviceFocusView(value)?value:null;
}
export function isDeviceFocusView(value) {
  return value?.version===1 && valid(value.positionOffset) && valid(value.targetOffset)
    && value.positionOffset.every(v=>Math.abs(v)<10000) && value.targetOffset.every(v=>Math.abs(v)<10000)
    && vec(value.positionOffset).distanceTo(vec(value.targetOffset))>.01
    && Number.isFinite(value.fov) && value.fov>=10 && value.fov<=120
    && Number.isFinite(value.zoom) && value.zoom>=.1 && value.zoom<=100;
}
export function deviceFocusViewKey(projectId,selection) {return JSON.stringify([projectId,selection.floorId,selection.id]);}
export function readDeviceFocusViews(storage,key) {
  try {const data=JSON.parse(storage.getItem(key)||'{}');return Object.fromEntries(Object.entries(data).filter(([,view])=>isDeviceFocusView(view)));}catch{return {};}
}
export function saveDeviceFocusView(storage,key,views,id,view) {
  if(!isDeviceFocusView(view))throw new Error('Invalid device view');
  const next={...views,[id]:{...view,mode:'saved'}};storage.setItem(key,JSON.stringify(next));return next;
}
export function computeDeviceFocus({bounds,cameraPosition,currentTarget,fov=35,zoom=1,width=1200,height=800,insets={},obstacles=[],override={},savedView}) {
  if(!bounds || bounds.isEmpty() || !valid(cameraPosition) || !valid(currentTarget)) return null;
  const target=bounds.getCenter(new Vector3());
  if(isDeviceFocusView(savedView)){
    const position=target.clone().add(vec(savedView.positionOffset));
    const lookAt=target.clone().add(vec(savedView.targetOffset));
    if(segmentBlocked(lookAt,position,obstacles,.025))return null;
    return {position:position.toArray(),target:lookAt.toArray(),fov:savedView.fov,zoom:savedView.zoom,distance:position.distanceTo(lookAt),offset:[((insets.right||0)-(insets.left||0))/2,((insets.bottom||0)-(insets.top||0))/2]};
  }
  const radius=Math.max(.08,bounds.getSize(new Vector3()).length()/2);
  const safeW=Math.max(width*.25,width-(insets.left||0)-(insets.right||0));
  const safeH=Math.max(height*.25,height-(insets.top||0)-(insets.bottom||0));
  const tangent=Math.tan(MathUtils.degToRad(clamp(fov,10,120))/2)/Math.max(.1,zoom);
  const halfAngle=Math.atan(Math.min(tangent*safeH/height,tangent*(width/height)*safeW/width));
  const fit=radius/Math.sin(halfAngle)*1.18;
  const distance=Number.isFinite(override.distance) ? Math.max(fit,override.distance) : fit;
  const current=vec(cameraPosition).sub(vec(currentTarget));
  if(current.lengthSq()<1e-6)current.set(1,1,1);
  const yaw=Math.atan2(current.x,current.z);
  const elevation=clamp(Math.atan2(current.y,Math.hypot(current.x,current.z)),.12,1.15);
  const candidates=[];
  const offsets=[0,.45,-.45,.9,-.9,Math.PI/2,-Math.PI/2,Math.PI];
  for(const angle of offsets)for(const lift of [elevation,.3,.75,1.25]){
    const az=Number.isFinite(override.azimuth)?MathUtils.degToRad(override.azimuth):yaw+angle;
    const el=Number.isFinite(override.elevation)?MathUtils.degToRad(clamp(override.elevation,5,85)):lift;
    const direction=new Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el));
    const position=target.clone().addScaledVector(direction,distance);
    // Endpoint and sight line checks use the actual rendered wall/furniture bounds.
    const blocked=segmentBlocked(target,position,obstacles,.025);
    const score=(blocked?1000:0)+direction.angleTo(current.clone().normalize());
    candidates.push({position,target,score,blocked,distance});
  }
  candidates.sort((a,b)=>a.score-b.score);
  const choice=candidates[0];
  // No safe angle: keep the current view instead of driving through an obstacle.
  return choice.blocked?null:{position:choice.position.toArray(),target:target.toArray(),distance,offset:[((insets.right||0)-(insets.left||0))/2,((insets.bottom||0)-(insets.top||0))/2]};
}
export function createDeviceFocusSession(camera,controls) {
  let saved=null, animation=null, route=[], lastObstacles=[];
  const snapshot=()=>({position:camera.position.clone(),target:controls.target.clone(),up:camera.up.clone(),fov:camera.fov,zoom:camera.zoom,view:camera.view?{...camera.view}:null,min:controls.minDistance,max:controls.maxDistance,enabled:controls.enabled,damping:controls.enableDamping,polar:controls.maxPolarAngle});
  const applyView=view=>{if(view?.enabled)camera.setViewOffset(view.fullWidth,view.fullHeight,view.offsetX,view.offsetY,view.width,view.height);else camera.clearViewOffset();};
  const finishRestore=()=>{
    if(!saved)return;
    camera.position.copy(saved.position);camera.up.copy(saved.up);camera.fov=saved.fov;camera.zoom=saved.zoom;applyView(saved.view);
    controls.target.copy(saved.target);controls.minDistance=saved.min;controls.maxDistance=saved.max;controls.maxPolarAngle=saved.polar;controls.enableDamping=false;controls.update();controls.enableDamping=saved.damping;controls.enabled=saved.enabled;
    camera.updateProjectionMatrix();camera.userData.deviceFocusActive=false;saved=null;animation=null;route=[];
  };
  return {
    get active(){return !!saved;},
    get moving(){return !!animation;},
    focus(pose,{width,height,duration=.65,obstacles=[]}={}){
      if(!pose)return false;
      const end=vec(pose.position), start=camera.position.clone();
      if(segmentBlocked(start,end,obstacles,.035))return false;
      if(!saved)saved=snapshot();
      lastObstacles=obstacles;
      if(Number.isFinite(pose.fov))camera.fov=pose.fov;
      if(Number.isFinite(pose.zoom))camera.zoom=pose.zoom;
      camera.updateProjectionMatrix();
      route.push({position:start.clone(),target:controls.target.clone(),offset:[camera.view?.enabled?camera.view.offsetX:0,camera.view?.enabled?camera.view.offsetY:0]});
      camera.userData.deviceFocusActive=true;
      controls.enabled=false;controls.enableDamping=false;controls.minDistance=.01;controls.maxDistance=Infinity;controls.maxPolarAngle=Math.PI;

      animation={start,end,fromTarget:controls.target.clone(),target:vec(pose.target),time:0,duration,restore:false,fromOffset:[camera.view?.enabled?camera.view.offsetX:0,camera.view?.enabled?camera.view.offsetY:0],offset:pose.offset,width,height};
      return true;
    },
    restore(duration=.55){
      if(!saved || animation?.restore)return;
      controls.enabled=false;controls.enableDamping=false;
      const points=segmentBlocked(camera.position,saved.position,lastObstacles,.035)?route.slice().reverse():[];
      const next=points.shift()??{position:saved.position,target:saved.target,offset:[saved.view?.enabled?saved.view.offsetX:0,saved.view?.enabled?saved.view.offsetY:0]};
      animation={start:camera.position.clone(),end:next.position.clone(),fromTarget:controls.target.clone(),target:next.target.clone(),time:0,duration,restore:true,remaining:points,fromOffset:[camera.view?.offsetX||0,camera.view?.offsetY||0],offset:next.offset,width:camera.view?.fullWidth,height:camera.view?.fullHeight};
    },
    step(delta){
      if(!animation)return false;
      const a=animation;a.time+=Math.max(0,Math.min(delta,.1));
      const t=a.duration<=0?1:Math.min(1,a.time/a.duration),ease=t*t*(3-2*t);
      camera.position.lerpVectors(a.start,a.end,ease);controls.target.lerpVectors(a.fromTarget,a.target,ease);
      if(a.width&&a.height)camera.setViewOffset(a.width,a.height,a.fromOffset[0]+(a.offset[0]-a.fromOffset[0])*ease,a.fromOffset[1]+(a.offset[1]-a.fromOffset[1])*ease,a.width,a.height);
      camera.lookAt(controls.target);controls.update();
      if(t===1){if(a.restore){
        const next=a.remaining.shift();
        if(next)animation={...a,start:camera.position.clone(),end:next.position.clone(),fromTarget:controls.target.clone(),target:next.target.clone(),fromOffset:a.offset,offset:next.offset,time:0,duration:Math.min(a.duration,.3)};
        else finishRestore();
      }else{animation=null;controls.enabled=saved.enabled;}}
      return !!animation;
    },
    dispose:finishRestore,
  };
}

export function deviceFocusMode(view) {return isDeviceFocusView(view) && view.mode !== 'auto' ? 'saved' : 'auto';}
export function activeDeviceFocusView(view) {return deviceFocusMode(view)==='saved'?view:undefined;}
export function setDeviceFocusMode(storage,key,views,id,mode) {
  if(!['auto','saved'].includes(mode))throw new Error('Invalid focus mode');
  if(!isDeviceFocusView(views[id])) {
    if(mode==='saved')throw new Error('No saved view');
    return views;
  }
  const next={...views,[id]:{...views[id],mode}};
  storage.setItem(key,JSON.stringify(next));return next;
}
