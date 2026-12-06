import test from 'node:test';
import assert from 'node:assert/strict';
import {ShaderChunk,Group,Mesh,MeshPhysicalMaterial} from 'three';
import {bindPhysicalLightOcclusion} from '../apps/web/src/domain/physical-light-occlusion.js';
import {polishedFloorSurface} from '../apps/web/src/domain/polished-floor.js';
import {readFileSync} from 'node:fs';

test('实际灯具恢复可见，不通过隐藏灯壳来消除地砖高光',()=>{
 const source=readFileSync(new URL('../apps/web/src/app/scene.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/CeilingFixtureVisibility|hideCeilingFixtureBody/);
 assert.match(source,/children:t.jsx\(BuiltinFixtureBody,props\)/);
});

test('亮面地砖仅抑制室内灯镜面高光，保留照明、太阳、环境反射和墙体遮挡',()=>{
 const props=polishedFloorSurface({materials:[{id:'tile',roughness:.12}]},{floorMaterialId:'tile'});
 const mat=new MeshPhysicalMaterial(props),root=new Group();root.add(new Mesh(undefined,mat));
 const restore=bindPhysicalLightOcclusion(root,{},1,ShaderChunk.lights_fragment_begin);
 const shader={uniforms:{},fragmentShader:'#include <lights_fragment_begin>'};mat.onBeforeCompile(shader);
 assert.match(shader.fragmentShader,/floorSavedSpecular/);
 for(const section of ['POINT','SPOT','RECT_AREA']){
  const start=shader.fragmentShader.indexOf(`#if ( NUM_${section}_LIGHTS > 0 )`);
  assert.ok(start>=0);assert.match(shader.fragmentShader.slice(start,start+7000),/floorSavedSpecular/);
 }
 const dir=shader.fragmentShader.slice(shader.fragmentShader.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'),shader.fragmentShader.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )'));
 assert.doesNotMatch(dir,/floorSavedSpecular/);
 assert.match(shader.fragmentShader,/physicalWallVisibility/);
 assert.match(shader.fragmentShader,/clearcoatSpecularDirect = floorSavedClearcoat/);
 assert.equal(mat.roughness,.12);assert.equal(mat.clearcoat,.85);
 restore();
});

test('非地砖物体保留室内灯镜面高光',()=>{
 const root=new Group(),mat=new MeshPhysicalMaterial({roughness:.12,clearcoat:1});root.add(new Mesh(undefined,mat));
 const restore=bindPhysicalLightOcclusion(root,{},1,ShaderChunk.lights_fragment_begin);
 const shader={uniforms:{},fragmentShader:'#include <lights_fragment_begin>'};mat.onBeforeCompile(shader);
 assert.doesNotMatch(shader.fragmentShader,/floorSavedSpecular/);restore();
});
