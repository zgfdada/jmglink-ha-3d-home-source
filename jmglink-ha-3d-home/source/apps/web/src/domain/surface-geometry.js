import {Vector3, BufferGeometry, BufferAttribute} from "three";

const axes = ["right","left","top","bottom","front","back"];
export const faceNames = ["右面","左面","顶面","底面","正面","背面"];
const cache = new WeakMap();

// Assign triangles by local normal. Box and bevelled-box render variants consequently
// use the same six side names. Retain separate source slots on multi-material meshes.
export function surfaceTopology(geometry, multi) {
  let variants = cache.get(geometry);
  if (!variants) cache.set(geometry, variants = new Map());
  if (variants.has(multi)) return variants.get(multi);
  const p = geometry.attributes.position, index = geometry.index;
  const count = Math.floor((index?.count ?? p.count) / 3);
  const triangles = new Int32Array(count).fill(-1);
  const slots = [], byKey = new Map();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const ranges = multi ? geometry.groups : [{start:0,count:count*3,materialIndex:0}];
  const first = geometry.drawRange.start, last = first + geometry.drawRange.count;
  for (const range of ranges) {
    const end = Math.min(count*3, last, range.start+range.count);
    for (let offset=Math.max(first,range.start); offset+2<end; offset+=3) {
      const at = i => index ? index.getX(i) : i;
      a.fromBufferAttribute(p,at(offset));
      b.fromBufferAttribute(p,at(offset+1)).sub(a);
      c.fromBufferAttribute(p,at(offset+2)).sub(a);
      b.cross(c);
      const x=Math.abs(b.x), y=Math.abs(b.y), z=Math.abs(b.z);
      if (x+y+z===0) continue;
      const side = x>=y && x>=z ? (b.x<0?1:0) : y>=z ? (b.y<0?3:2) : (b.z<0?5:4);
      const materialIndex=range.materialIndex ?? 0;
      const id = (multi ? materialIndex+"-" : "")+axes[side];
      let slot=byKey.get(id);
      if(slot===undefined) {
        slot=slots.length;
        slots.push({id,side,materialIndex,count:0});
        byKey.set(id,slot);
      }
      slots[slot].count++;
      triangles[offset/3]=slot;
    }
  }
  const result={slots,triangles};
  variants.set(multi,result);
  return result;
}

// Keep skinning, morph targets and UV channels, and create a private index and groups.
// At most one draw per source-material/side, including meshes with interleaved faces.
export function splitSurfaceGeometry(source, topology) {
  const geometry = new BufferGeometry().copy(source);
  const index = source.index;
  const total=topology.slots.reduce((n,slot)=>n+3*slot.count,0);
  const reordered = source.attributes.position.count>65535 ? new Uint32Array(total) : new Uint16Array(total);
  const cursors=[];
  geometry.clearGroups();
  let start=0;
  for(const [i,slot] of topology.slots.entries()) {
    cursors.push(start);
    geometry.addGroup(start,slot.count*3,i);
    start+=slot.count*3;
  }
  topology.triangles.forEach((slot,i)=>{
    if(slot<0) return;
    for(let k=0;k<3;k++) reordered[cursors[slot]++]=index?index.getX(i*3+k):i*3+k;
  });
  geometry.setIndex(new BufferAttribute(reordered,1));
  if(!geometry.attributes.uv) {
    // Model files may omit UVs entirely. Give added finishes a planar projection
    // in model coordinates, choosing the plane from the local vertex normal.
    const p=geometry.attributes.position;
    if(!geometry.attributes.normal) geometry.computeVertexNormals();
    const n=geometry.attributes.normal;
    const uv=new Float32Array(p.count*2);
    for(let i=0;i<p.count;i++) {
      const x=Math.abs(n.getX(i)), y=Math.abs(n.getY(i)), z=Math.abs(n.getZ(i));
      uv[2*i]=x>=y && x>=z?p.getZ(i):p.getX(i);
      uv[2*i+1]=y>x && y>=z?p.getZ(i):p.getY(i);
    }
    geometry.setAttribute("uv",new BufferAttribute(uv,2));
  }
  geometry.setDrawRange(0,total);
  return geometry;
}


