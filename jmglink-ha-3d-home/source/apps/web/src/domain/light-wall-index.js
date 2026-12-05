import {lightPathBlocked} from './light-occlusion.js';

// Stackless, preorder BVH. A node is [XZ bounds, first wall/count/escape].
// The index only rejects impossible candidates; exact wall/opening tests stay unchanged.
export const WALL_INDEX_LEAF_SIZE = 4;
export function canUseWallLightIndex(index,maxFragmentUniforms){
 // Reserve vectors for light structs, material properties, maps and shadows.
 return index.nodes.length>1&&Number.isFinite(maxFragmentUniforms)&&
  index.walls.length*2+index.nodes.length*2+256<=maxFragmentUniforms;
}
export function buildWallLightIndex(blockers) {
 const walls=[],nodes=[];
 function build(items){
  const bounds=[Infinity,Infinity,-Infinity,-Infinity];
  for(const {segment:[ax,az,bx,bz]} of items){bounds[0]=Math.min(bounds[0],ax,bx);bounds[1]=Math.min(bounds[1],az,bz);bounds[2]=Math.max(bounds[2],ax,bx);bounds[3]=Math.max(bounds[3],az,bz);}
  const node={bounds,range:[0,0,0,0]};nodes.push(node);
  if(items.length<=WALL_INDEX_LEAF_SIZE){node.range[0]=walls.length;node.range[1]=items.length;walls.push(...items);}
  else{const axis=bounds[2]-bounds[0]>=bounds[3]-bounds[1]?0:1;items.sort((a,b)=>(a.segment[axis]+a.segment[axis+2])-(b.segment[axis]+b.segment[axis+2]));const mid=Math.floor(items.length/2);build(items.slice(0,mid));build(items.slice(mid));}
  node.range[2]=nodes.length;
 }
 if(blockers.length)build([...blockers]);
 return {walls,nodes};
}

function boundsHit(source,point,bounds){
 let near=0,far=1;
 for(const [axis,offset]of[[0,0],[2,1]]){
  const delta=point[axis]-source[axis],low=bounds[offset]-1e-6,high=bounds[offset+2]+1e-6;
  if(Math.abs(delta)<1e-8){if(source[axis]<low||source[axis]>high)return false;continue;}
  const a=(low-source[axis])/delta,b=(high-source[axis])/delta;
  near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));if(near>far)return false;
 }
 return true;
}
export function indexedLightPathBlocked(source,point,index,stats={}){
 let nodeIndex=0;
 while(nodeIndex<index.nodes.length){
  const node=index.nodes[nodeIndex];stats.nodeTests=(stats.nodeTests||0)+1;
  if(!boundsHit(source,point,node.bounds)){nodeIndex=node.range[2];continue;}
  if(!node.range[1]){nodeIndex++;continue;}
  for(let i=0;i<node.range[1];i++){stats.wallTests=(stats.wallTests||0)+1;if(lightPathBlocked(source,point,[index.walls[node.range[0]+i]]))return true;}
  nodeIndex=node.range[2];
 }
 return false;
}
