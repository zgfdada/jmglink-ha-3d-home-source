import test from 'node:test';
import assert from 'node:assert/strict';
import {ceilingBlocksDirection,ceilingPolygons} from '../apps/web/src/domain/ceiling-light-occlusion.js';
const roof=[[[0,0],[4,0],[4,4],[0,4]]];
test('低角度光线穿过天花板底面或侧面时，即使错过顶面仍被阻挡',()=>{
 assert.equal(ceilingBlocksDirection([.1,2.642,2],[-1,.16,0],2.64,roof),true,'贴顶柜位于屋顶内，射线从侧面离开');
 assert.equal(ceilingBlocksDirection([.1,2.66,2],[-1,.16,0],2.64,roof),true,'屋顶体积内部');
 assert.equal(ceilingBlocksDirection([-.1,2.65,2],[1,.16,0],2.64,roof),true,'光线从屋顶侧面进入');
 assert.equal(ceilingBlocksDirection([-.1,2.65,2],[-1,.16,0],2.64,roof),false,'室外光路没有碰到屋顶');
 const strip=[[[0,0],[.1,0],[.1,4],[0,4]]];
 assert.equal(ceilingBlocksDirection([-.2,2.64,2],[1,.1,0],2.64,strip),true,'进出平面均在屋外但中间穿过薄顶边');
 assert.equal(ceilingBlocksDirection([-.2,2.64,5],[1,.1,0],2.64,strip),false);
});
test('到顶柜、近顶柜被天花板遮挡，窗下斜射与室外仍通光',()=>{
 for(const y of [2.642,2.64,2.639,2.5])assert.equal(ceilingBlocksDirection([2,y,2],[1,.25,0],2.64,roof),true);
 assert.equal(ceilingBlocksDirection([2,0,2],[1,.25,0],2.64,roof),false);
 assert.equal(ceilingBlocksDirection([5,2.64,2],[1,.25,0],2.64,roof),false);
 assert.equal(ceilingBlocksDirection([2,3,2],[0,1,0],2.64,roof),false);
 assert.equal(ceilingBlocksDirection([2,2,2],[0,-1,0],2.64,roof),false);
});

test('低角度日月光同时检查屋顶和实体墙，柜门下半部不穿墙受光，窗口仍通光',async()=>{
 const {wallLightBlockers,lightPathBlocked}=await import('../apps/web/src/domain/light-occlusion.js');
 const {physicalLightShader}=await import('../apps/web/src/domain/physical-light-occlusion.js');
 const {ShaderChunk}=await import('three');
 const floor={height:2.64,walls:[{id:'east',start:[4,0],end:[4,4],height:2.64}],openings:[]};
 const direction=[1,.2,0],point=[2,1.3,2],source=point.map((v,i)=>v+direction[i]*100);
 assert.equal(ceilingBlocksDirection(point,direction,2.64,roof),false,'低处光路从屋顶边缘下方进入');
 assert.equal(ceilingBlocksDirection([2,2.5,2],direction,2.64,roof),true);
 assert.equal(lightPathBlocked(source,point,wallLightBlockers(floor)),true,'实体墙必须补上低处遮挡');
 floor.openings=[{wallId:'east',offset:2,width:1,bottom:1,height:1}];
 assert.equal(lightPathBlocked(source,point,wallLightBlockers(floor)),false,'真实窗口不被封死');
 const shader={uniforms:{},fragmentShader:'#include <lights_fragment_begin>'};
 physicalLightShader(shader,{physicalCeilingEdges:{value:[1,2,3,4]}},1,ShaderChunk.lights_fragment_begin);
 const direct=shader.fragmentShader.slice(shader.fragmentShader.indexOf('getDirectionalLightInfo( directionalLight, directLight );'));
 assert.match(direct,/if\(physicalCeilingEnabled[^\n]*\n[^\n]*physicalWallVisibility\(geometryPosition\+directLight.direction\*1000\.,geometryPosition\)/);
 assert.ok(direct.indexOf('physicalWallVisibility')<direct.indexOf('RE_Direct('));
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
