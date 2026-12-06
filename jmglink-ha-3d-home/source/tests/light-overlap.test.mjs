import test from 'node:test';
import assert from 'node:assert/strict';
import {ShaderChunk} from 'three';
import {physicalLightShader,softenLocalLightOverlap} from '../apps/web/src/domain/physical-light-occlusion.js';

test('阴影采样展开段不再复制墙体遍历和BRDF，保留统一循环的精确遮挡',()=>{
 const shader={uniforms:{},fragmentShader:'#include <lights_fragment_begin>'};
 physicalLightShader(shader,{},95,ShaderChunk.lights_fragment_begin);
 const text=shader.fragmentShader;
 for(const kind of ['POINT','SPOT']){
  const start=text.indexOf(`vec3 physical${kind}ShadowColors`),end=text.indexOf('#pragma unroll_loop_end',start);
  assert.ok(start>=0&&end>start);
  const sample=text.slice(start,end);
  assert.doesNotMatch(sample,/physicalWallVisibility|RE_Direct\(/);
  assert.match(sample,/get(?:Point)?Shadow\(/);
  assert.match(sample,new RegExp(`physical${kind}ShadowColors\\[i\\]=directLight.color`));
 }
 assert.match(text,/if\(lampIndex<NUM_SPOT_LIGHT_SHADOWS\)directLight.color=physicalSPOTShadowColors\[lampIndex\]/);
 assert.match(text,/directLight.color\*=physicalWallVisibility\(spotLight.position,geometryPosition\)/);
});

test('叠光柔和压缩只作用于室内灯漫反射，保留日月与镜面效果',()=>{
 const text=softenLocalLightOverlap(ShaderChunk.lights_fragment_begin);
 const dir=text.slice(text.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'),text.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )'));
 assert.doesNotMatch(dir,/beforeLocalDiffuse|localFixtureDiffuse/);
 assert.doesNotMatch(text,/directSpecular\s*=|clearcoatSpecularDirect\s*=/);
 const expression=text.match(/float compressed=([^;]+);/)[1];
 const compress=peak=>peak<=.8?peak:new Function('excess',`return ${expression}`)(peak-.8);
 assert.equal(compress(.2),.2);assert.equal(compress(.8),.8);
 let last=0;
 for(const peak of [0,.2,.8,.81,1,2,5,20,100]){const value=compress(peak);assert.ok(value>=last&&value<=peak&&value<2.001);last=value;}
 assert.ok(Math.abs(compress(.800001)-.800001)<1e-10,'过渡连续而不是硬截断');
 assert.match(text,/localFixtureDiffuse\*\(compressed\/localPeak-1.0\)/,'各颜色通道同比缩放，不统一涂白');
});
