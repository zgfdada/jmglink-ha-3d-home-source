const vector = v => Array.isArray(v) && v.length===3 && v.every(n=>Number.isFinite(n)&&Math.abs(n)<10000);
export function normalizeDeviceFocusView(value) {
 if(!value || !['auto','saved',undefined].includes(value.mode))return undefined;
 const valid=value.version===1 && vector(value.positionOffset) && vector(value.targetOffset)
  && Math.hypot(...value.positionOffset.map((n,i)=>n-value.targetOffset[i]))>.01
  && Number.isFinite(value.fov)&&value.fov>=10&&value.fov<=120
  && Number.isFinite(value.zoom)&&value.zoom>=.1&&value.zoom<=100;
 if(!valid)return value.mode==='auto'?{mode:'auto'}:undefined;
 return {version:1,mode:value.mode==='auto'?'auto':'saved',positionOffset:[...value.positionOffset],targetOffset:[...value.targetOffset],fov:value.fov,zoom:value.zoom};
}
export function findDeviceFocusTarget(project,selection) {
 const floor=project?.floors.find(f=>f.id===selection?.floorId);
 const owner=floor?.devices.find(d=>d.id===(selection.fixtureOf??selection.id));
 return selection?.fixtureOf?owner?.controlledLightFixtures?.find(f=>f.id===selection.id):owner;
}
