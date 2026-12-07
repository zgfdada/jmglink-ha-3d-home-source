import test from 'node:test';
import assert from 'node:assert/strict';
import {ceilingBlocksDirection,ceilingPolygons} from '../apps/web/src/domain/ceiling-light-occlusion.js';
const roof=[[[0,0],[4,0],[4,4],[0,4]]];
test('到顶柜、近顶柜被天花板遮挡，窗下斜射与室外仍通光',()=>{
 for(const y of [2.642,2.64,2.639,2.5])assert.equal(ceilingBlocksDirection([2,y,2],[1,.25,0],2.64,roof),true);
 assert.equal(ceilingBlocksDirection([2,0,2],[1,.25,0],2.64,roof),false);
 assert.equal(ceilingBlocksDirection([5,2.64,2],[1,.25,0],2.64,roof),false);
 assert.equal(ceilingBlocksDirection([2,3,2],[0,1,0],2.64,roof),false);
 assert.equal(ceilingBlocksDirection([2,2,2],[0,-1,0],2.64,roof),false);
});
test('凹形房间和分离房间保留屋外空洞',()=>{
 const p=[[[0,0],[3,0],[3,1],[1,1],[1,3],[0,3]],[[4,0],[5,0],[5,1],[4,1]]];
 for(const [x,z,b] of [[.5,2,true],[2,2,false],[4.5,.5,true],[3.5,.5,false]])assert.equal(ceilingBlocksDirection([x,2.64,z],[0,1,0],2.64,p),b);
 assert.deepEqual(ceilingPolygons({rooms:[{polygon:roof[0]}]}),roof);
});

test('柜顶饰面接收阴影，屋顶判断先于日月光BRDF且矩阵先声明',async()=>{
 const {readFile}=await import('node:fs/promises');const {physicalLightShader}=await import('../apps/web/src/domain/physical-light-occlusion.js');const {ShaderChunk}=await import('three');
 const source=await readFile(new URL('../apps/web/src/app/scene.js',import.meta.url),'utf8');assert.match(source,/position: \[0, e.height \+ 0.002, 0\],\s*receiveShadow: true/);
 const shader={uniforms:{},fragmentShader:'#include <lights_fragment_begin>'};physicalLightShader(shader,{physicalCeilingEdges:{value:[1,2,3,4]}},0,ShaderChunk.lights_fragment_begin);
 assert.ok(shader.fragmentShader.indexOf('uniform mat4 physicalViewToFloor')<shader.fragmentShader.indexOf('float physicalCeilingVisibility'));assert.match(shader.fragmentShader,/getDirectionalLightInfo[^;]+;\s*directLight.color\*=physicalCeilingVisibility/);
});
