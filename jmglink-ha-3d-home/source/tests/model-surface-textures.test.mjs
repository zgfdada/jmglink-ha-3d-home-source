import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import * as THREE from "three";
import {markModelBaseMaps, matchModelTexture} from "../apps/web/src/domain/model-surface-textures.js";
import {serializeModelScene} from "../apps/web/src/domain/model-worker-packet.js";
import {hydrateModelPacket} from "../apps/web/src/domain/model-worker-client.js";

const bytes = Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 255);
const mark = {size:bytes.length, sha256:createHash("sha256").update(bytes).digest("hex")};
const item = digit => ({id:"tex-"+digit.repeat(64), material:"cloth", width:2, height:1, size:bytes.length});
const baseMap = {userData:{ha3dBaseImage:mark}};

test("only base maps carry the original image signature across worker serialization", async () => {
  const map = new THREE.DataTexture(new Uint8Array(4),1,1);
  const normalMap = map.clone(), other = map.clone();
  const scene = new THREE.Mesh(new THREE.PlaneGeometry(), [
    new THREE.MeshStandardMaterial({map,normalMap}), new THREE.MeshStandardMaterial({map:other}),
  ]);
  const reads = [];
  const parser = {
    associations:new Map([[map,{textures:0}],[other,{textures:1}],[normalMap,{textures:2}]]),
    json:{textures:[{source:1},{source:1},{source:0}],images:[{bufferView:2},{bufferView:7}]},
    async getDependency(type, index) { reads.push([type,index]); return bytes.buffer; },
  };
  await markModelBaseMaps({scene,parser});
  assert.deepEqual(reads,[["bufferView",7]]);
  const packet = structuredClone(serializeModelScene(scene));
  const [first,second] = hydrateModelPacket(packet).scene.material;
  assert.deepEqual(first.map.userData.ha3dBaseImage,mark);
  assert.deepEqual(second.map.userData.ha3dBaseImage,mark);
  assert.equal(first.normalMap.userData.ha3dBaseImage,undefined);
});

test("matching requires unique image content and reflects library edits without downloading unrelated files", async t => {
  const exact = item("a"), different = item("b"), duplicate = {...item("c"),material:"paint"};
  const requests = [];
  t.mock.method(globalThis,"fetch",async url => {
    requests.push(url);
    return new Response(url.includes(different.id) ? bytes.slice().reverse() : bytes);
  });
  assert.equal(await matchModelTexture({userData:{}},[exact]),null);
  assert.equal(await matchModelTexture(baseMap,[{...exact,size:42},{...exact,id:"../file"}]),null);
  assert.deepEqual(requests,[]);
  assert.equal(await matchModelTexture(baseMap,[different,exact]),exact);
  const renamed = {...exact,name:"新名称"};
  assert.equal(await matchModelTexture(baseMap,[renamed]),renamed);
  assert.equal(await matchModelTexture(baseMap,[]),null);
  assert.deepEqual(requests,[different,exact].map(entry=>"./api/texture-library/"+entry.id+"/image"));
  assert.equal(await matchModelTexture(baseMap,[exact,duplicate]),null);
});

test("cancelled or failed image lookups never return a match", async t => {
  const controller = new AbortController(), signals = [];
  t.mock.method(globalThis,"fetch",async (url,{signal}) => {
    signals.push(signal);
    if (!signal) throw new Error("offline");
    controller.abort();
    return new Response(bytes);
  });
  assert.equal(await matchModelTexture(baseMap,[item("d")]),null);
  assert.equal(await matchModelTexture(baseMap,[item("e")],controller.signal),null);
  assert.equal(await matchModelTexture(baseMap,[item("f")],controller.signal),null);
  assert.deepEqual(signals,[undefined,controller.signal]);
});

test("without a digest, all same-size RGBA bytes must match and decoded images are closed", async t => {
  const original = {width:2,height:1,data:bytes};
  const map = {image:original,userData:{ha3dBaseImage:{size:bytes.length,sha256:null}}};
  const savedDocument = globalThis.document, savedBitmap = globalThis.createImageBitmap;
  t.after(() => {
    if (savedDocument === undefined) delete globalThis.document; else globalThis.document = savedDocument;
    if (savedBitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = savedBitmap;
  });
  globalThis.document = {createElement:()=>({getContext:()=>({
    drawImage(image){this.image=image;}, getImageData(){return this.image;},
  })})};
  let closed = 0;
  globalThis.createImageBitmap = async blob => ({
    ...original, data:new Uint8Array(await blob.arrayBuffer()), close(){closed++;},
  });
  const changed = bytes.slice();
  changed[changed.length-1]--;
  t.mock.method(globalThis,"fetch",async url=>new Response(url.includes(item("2").id) ? changed : bytes));
  const exact = item("1");
  assert.equal(await matchModelTexture(map,[{...exact,width:1},item("2"),exact]),exact);
  assert.equal(closed,2);
});
