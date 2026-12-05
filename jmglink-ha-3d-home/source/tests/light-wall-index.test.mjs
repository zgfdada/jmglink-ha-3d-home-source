import test from 'node:test';
import assert from 'node:assert/strict';
import {wallLightBlockers,lightPathBlocked} from '../apps/web/src/domain/light-occlusion.js';
import {buildWallLightIndex,indexedLightPathBlocked,canUseWallLightIndex} from '../apps/web/src/domain/light-wall-index.js';
import {ShaderChunk,Group,Mesh,MeshStandardMaterial} from 'three';
import {physicalLightShader,bindPhysicalLightOcclusion} from '../apps/web/src/domain/physical-light-occlusion.js';

test('空间索引对门窗、短墙、平行与墙顶光路保持精确遮挡结果',()=>{
 const floor={height:2.64,walls:[],openings:[]};
 for(let x=0;x<8;x++)for(let z=0;z<6;z++)floor.walls.push({id:`${x}-${z}`,start:[x,z],end:[x,z+.9],height:(x+z)%3?2.64:1.2});
 floor.openings.push({wallId:'2-2',offset:.45,width:.5,bottom:.4,height:1.5});
 const walls=wallLightBlockers(floor),index=buildWallLightIndex(walls);
 let seed=718;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(let n=0;n<2500;n++){const a=[random()*9-.5,random()*3,random()*7-.5],b=[random()*9-.5,random()*3,random()*7-.5];assert.equal(indexedLightPathBlocked(a,b,index),lightPathBlocked(a,b,walls),JSON.stringify([a,b]));}
 for(const a of [[2,.4,2.4],[2,2.64,2.4],[2.2,2.537,2.5]])for(const b of [[2,2.7,2.8],[3.1,.01,2.8],[1.8,2.60,2.5]])assert.equal(indexedLightPathBlocked(a,b,index),lightPathBlocked(a,b,walls));
});

test('实际光照着色器绑定空间索引并使用不同程序缓存键，仍在BRDF之前遮挡',()=>{
 const uniforms={physicalWallNodeBounds:{value:[{}, {}, {}]},physicalWallNodeRanges:{value:[{}, {}, {}]},physicalWallNodeCount:{value:3}};
 const shader={uniforms:{},fragmentShader:'#include <lights_fragment_begin>'};
 physicalLightShader(shader,uniforms,8,ShaderChunk.lights_fragment_begin);
 assert.match(shader.fragmentShader,/physicalWallNodeBounds\[3\]/);
 assert.match(shader.fragmentShader,/nodeIndex=int\(range.z\)/);
 assert.match(shader.fragmentShader,/physicalWallBlocks\(int\(range.x\)\+j/);
 assert.equal(shader.uniforms.physicalWallNodeCount,uniforms.physicalWallNodeCount);
 const root=new Group(),material=new MeshStandardMaterial();root.add(new Mesh(undefined,material));
 const cleanup=bindPhysicalLightOcclusion(root,uniforms,8,ShaderChunk.lights_fragment_begin);
 assert.match(material.customProgramCacheKey(),/wall-index-3/);cleanup();material.dispose();
});

test('局部光路不扫描全屋所有墙段，完整保留客厅至次卧隔墙',()=>{
 const walls=wallLightBlockers({height:2.64,walls:Array.from({length:96},(_,i)=>({id:String(i),start:[i+1,0],end:[i+1,8],height:2.64})),openings:[]});
 const index=buildWallLightIndex(walls),stats={};
 assert.equal(indexedLightPathBlocked([50.1,2.5,2],[50.8,.01,2],index,stats),false);
 assert.ok(stats.nodeTests>1,'光路在全屋范围内部，必须实际遍历索引而不是只排除根节点');
 assert.ok((stats.wallTests||0)<walls.length/4,JSON.stringify(stats));
 const divider=buildWallLightIndex(wallLightBlockers({height:2.64,walls:[{id:'divider',start:[1.4,2.4],end:[1.4,6.5305],height:2.8}],openings:[]}));
 for(const [x,z]of[[-1.6,2.9],[.9,2.9],[.9,4.2],[.9,5.5],[-1.6,4.2],[-1.6,5.5]])assert.equal(indexedLightPathBlocked([x,2.537,z],[1.8,2.60,3.1],divider),true);
});

test('低 uniform 上限设备回退原精确算法，不为提速导致着色器链接失败',()=>{
 const index=buildWallLightIndex(Array.from({length:95},(_,i)=>({segment:[i,0,i,10],height:[0,2.64]})));
 assert.equal(canUseWallLightIndex(index,224),false);
 assert.equal(canUseWallLightIndex(index,256),false);
 assert.equal(canUseWallLightIndex(index,1024),true);
 assert.equal(canUseWallLightIndex(index,undefined),false);
});
