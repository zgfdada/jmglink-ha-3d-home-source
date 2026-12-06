import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {RoundedBoxGeometry} from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {scanSurfaceScene, surfaceOwner} from "../apps/web/src/app/surface-renderer.js";
import {surfaceTopology} from "../apps/web/src/domain/surface-geometry.js";

function fixture(geometry=new THREE.BoxGeometry()) {
  const scene=new THREE.Scene(), floor=new THREE.Group(), item=new THREE.Group();
  const material=new THREE.MeshStandardMaterial({color:0x338833,roughness:.6});
  floor.userData.surfaceFloorId="ground";
  item.userData.surfaceOwner=surfaceOwner("furniture",{id:"table",name:"桌子"});
  const first=new THREE.Mesh(geometry,material), second=new THREE.Mesh(geometry,material);
  first.name="left"; second.name="right"; second.visible=false;
  scene.add(floor); floor.add(item); item.add(first,second);
  return {scene,first,second,geometry,material,runtime:{scene,states:new Map(),invalidate(){}},editor:{onFaces(){}}};
}

test("pick topology, private face material, hidden part inventory and restoration",()=>{
  const f=fixture(), {runtime,editor}=f;
  scanSurfaceScene(runtime,{},editor);
  assert.equal(runtime.faces.length,12);
  const front=runtime.faces.find(face=>face.partLabel==="left" && face.faceId==="front");
  const project={surfaceFinishes:{[front.key]:{color:"#883333",material:"metal"}}};
  scanSurfaceScene(runtime,project,editor);
  assert.notEqual(f.first.geometry,f.geometry);
  assert.equal(f.second.geometry,f.geometry);
  assert.equal(f.second.material,f.material);
  const hit=new THREE.Raycaster(new THREE.Vector3(0,0,5),new THREE.Vector3(0,0,-1)).intersectObject(f.first,false)[0];
  assert.equal(runtime.hits.get(f.first).descriptors[hit.face.materialIndex].key,front.key);
  const painted=f.first.material[hit.face.materialIndex];
  assert.equal(painted.color.getHexString(),"883333");
  assert.equal(painted.metalness,.88);
  assert.equal(f.first.material.filter(m=>m===f.material).length,5);
  let freed=0;
  painted.addEventListener("dispose",()=>freed++);
  f.first.geometry.addEventListener("dispose",()=>freed++);
  scanSurfaceScene(runtime,{},null);
  assert.equal(freed,2);
  assert.equal(f.first.geometry,f.geometry);
  assert.equal(f.first.material,f.material);
  assert.equal(f.material.color.getHexString(),"338833");
});

test("editor box and home rounded representation preserve face keys across remount",()=>{
  const f=fixture(), home=fixture(new RoundedBoxGeometry(1,1,1,3,.1));
  scanSurfaceScene(f.runtime,{},f.editor);
  const key=f.runtime.faces.find(f=>f.partLabel==="left" && f.faceId==="top").key;
  scanSurfaceScene(home.runtime,{surfaceFinishes:{[key]:{color:"#123456"}}},null);
  assert.equal(home.first.material.filter(m=>m.color.getHexString()==="123456").length,1);
  scanSurfaceScene(home.runtime,{},null);
});

test("imported indexed mesh preserves separate material slots on coincident-facing triangles",()=>{
  const g=new THREE.PlaneGeometry(1,1);
  g.clearGroups(); g.addGroup(0,3,0); g.addGroup(3,3,1);
  const f=fixture(g); f.first.material=[f.material,f.material.clone()];
  scanSurfaceScene(f.runtime,{},f.editor);
  const surfaces=f.runtime.faces.filter(face=>face.partLabel==="left");
  assert.deepEqual(surfaces.map(face=>face.faceId),["0-front","1-front"]);
  const nativeMap=new THREE.Texture();
  f.first.material[1].map=nativeMap;
  scanSurfaceScene(f.runtime,{surfaceFinishes:{[surfaces[1].key]:{color:"#ee3388"}}},f.editor);
  assert.equal(f.first.material[1].map,nativeMap);
  assert.equal(f.first.material[0],f.material);
  const shader={fragmentShader:"#include <map_fragment>"};
  f.first.material[1].onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/dot\(sampledDiffuseColor.rgb/);
  scanSurfaceScene(f.runtime,{},null);
  assert.equal(surfaceTopology(g,true).slots.length,2);
});

test("surface library tints update mounted face material without rewriting saved colour", () => {
  const previous = globalThis.document;
  globalThis.document = {createElement() {return {width:128,height:128,getContext() {return {fillRect(){},drawImage(){},getImageData(){return {data:new Uint8ClampedArray([232,229,218,255])};},putImageData(){}};}};}};
  try {
    const f=fixture();
    scanSurfaceScene(f.runtime,{},f.editor);
    const face=f.runtime.faces.find(item=>item.partLabel==="left" && item.faceId==="front");
    const finish={material:"paint",texture:"paint/smooth",color:"#112233"};
    const project={surfaceFinishes:{[face.key]:finish}};
    const key="builtin:surface_texture:paint:smooth";
    scanSurfaceScene(f.runtime,project,f.editor,{[key]:{tint:"#ffffff"}});
    const painted=()=>f.runtime.states.get(f.first).paints.find(Boolean).material;
    assert.equal(painted().color.getHexString(),"112233");
    scanSurfaceScene(f.runtime,project,f.editor,{[key]:{tint:"#808080"}});
    assert.equal(painted().color.getHexString(),"09111a");
    assert.equal(finish.color,"#112233");
    scanSurfaceScene(f.runtime,{},f.editor);
  } finally {globalThis.document=previous;}
});
