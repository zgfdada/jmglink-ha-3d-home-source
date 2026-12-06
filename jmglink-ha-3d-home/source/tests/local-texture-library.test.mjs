import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { ProjectStore } from "../apps/server/src/projects/ProjectStore.js";
import { registerTextureLibraryRoutes } from "../apps/server/src/routes/textureLibrary.js";
import { createCompleteBackup, importProjectPayload } from "../apps/server/src/routes/projectRoutes.js";
import { serializeInstanceBackup, restoreInstance } from "../apps/server/src/routes/instanceBackup.js";
import { switchFloorMaterial } from "../packages/schema/src/room-flooring.js";

const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYl2cDAANWAWmUyYa4AAAAAElFTkSuQmCC";
const floorEntry = {kind:"floor_texture", material:"wood", name:"灰橡", imageDataUrl};
const doorEntry = {kind:"cabinet_texture", material:"wood", name:"门板", imageDataUrl};

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "texture-library-test-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const store = await ProjectStore.create(dir);
  const app = Fastify();
  registerTextureLibraryRoutes(app, store.textureLibrary);
  t.after(() => app.close());
  return {dir, store, app, lib: store.textureLibrary};
}

test("imported rasters are durable, deduplicated by kind and material, and fetched through the local API", async t => {
  const {dir, lib, app} = await fixture(t);
  const result = await app.inject({method:"POST", url:"/api/texture-library", payload:floorEntry});
  assert.equal(result.statusCode, 201, result.body);
  const {texture} = result.json();
  const again = await lib.import({...floorEntry, name:"相同图"});
  assert.equal(again.id, texture.id);
  assert.equal(again.name, floorEntry.name);
  const secondKind = await lib.import(doorEntry);
  assert.notEqual(secondKind.id, texture.id);
  assert.notEqual((await lib.import({...floorEntry, material:"ceramic"})).id, texture.id);
  assert.equal((await ProjectStore.create(dir)).textureLibrary.list().length, 3);
  assert.equal((await app.inject("/api/texture-library")).json().textures[0].imageDataUrl, undefined);
  const asset = await app.inject("/" + texture.imageUrl);
  assert.equal(asset.headers["content-type"], "image/png");
  assert.equal("data:image/png;base64," + asset.rawPayload.toString("base64"), imageDataUrl);
  assert.equal((await app.inject("/api/texture-library/" + texture.id)).json().texture.imageDataUrl, imageDataUrl);
  assert.equal((await app.inject({method:"POST", url:"/api/texture-library", payload:{...floorEntry, imageDataUrl:"data:image/png;base64,YQ=="}})).statusCode, 400);
  assert.equal((await app.inject({method:"DELETE", url:"/api/texture-library/" + texture.id})).statusCode, 204);
  assert.equal((await app.inject("/" + texture.imageUrl)).statusCode, 404);
});

test("shared write queue protects inactive rooms, cabinet body/doors, and rejects stale saves after deletion", async t => {
  const {store, lib, app} = await fixture(t);
  const floor = await lib.import(floorEntry);
  const door = await lib.import(doorEntry);
  await store.createProject({name:"试装户型"});
  const p = structuredClone(store.getProject()), f = p.floors[0];
  f.rooms[0].floorFinish = switchFloorMaterial({material:"wood", textureId:floor.id}, "ceramic");
  f.furniture = [{id:"柜子一", name:"玄关柜", kind:"cabinet", roomId:f.rooms[0].id, cabinetFinishes:{body:{textureId:door.id},doors:{textureId:door.id}}}];
  const saved = store.saveProject(p);
  await assert.rejects(lib.remove(floor.id), e => e.statusCode === 409 && e.locations.some(l => l.includes("试装户型")));
  await saved;
  await store.createProject({name:"另一户型"});
  const blocked = await app.inject({method:"DELETE", url:"/api/texture-library/" + door.id});
  assert.equal(blocked.statusCode, 409);
  assert.equal(blocked.json().locations.length, 2);
  assert.match(blocked.json().error, /玄关柜（柜门）/);
  await store.deleteProject(p.id);
  const active = structuredClone(store.getProject());
  active.floors[0].rooms[0].floorFinish = {material:"wood", textureId:floor.id};
  const deletion = lib.remove(floor.id);
  await assert.rejects(store.saveProject(active), e => e.statusCode === 409);
  await deletion;
  assert.equal(store.getProject().floors[0].rooms[0].floorFinish, undefined);
});

test("individual backups and instance project replacement restore their referenced images across fresh stores", async t => {
  const {store, lib} = await fixture(t);
  const texture = await lib.import(floorEntry);
  const p = structuredClone(store.getProject());
  p.floors[0].rooms[0].floorFinish = {material:"wood", textureId:texture.id, pattern:"chevron", rotationDeg:90};
  const saved = await store.saveProject(p);
  const entries = await lib.exportEntries(saved);
  const target = await fixture(t);
  const bundle = createCompleteBackup(saved, {sample:true}, entries);
  const platform = {exportBundle: async () => ({}), importBundle: async () => {}};
  const imported = await importProjectPayload(target.store, platform, target.store.getProject(), bundle);
  assert.equal(imported.floors[0].rooms[0].floorFinish.textureId, texture.id);
  assert.equal((await target.lib.get(texture.id)).imageDataUrl, imageDataUrl);
  const clean = structuredClone(imported);
  delete clean.floors[0].rooms[0].floorFinish;
  await target.store.saveProject(clean);
  const last = (await target.store.listBackups(clean.id))[0];
  await target.lib.remove(texture.id);
  const restored = await target.store.restoreBackup(clean.id, last.id);
  assert.equal(restored.floors[0].rooms[0].floorFinish.textureId, texture.id);
  assert.equal((await target.lib.get(texture.id)).imageDataUrl, imageDataUrl);
  const third = await fixture(t);
  await assert.rejects(third.store.replaceAll([saved], saved.id, []), /纹理/);
  await third.store.replaceAll([saved], saved.id, entries);
  assert.equal((await ProjectStore.create(third.dir)).getProject().floors[0].rooms[0].floorFinish.textureId, texture.id);
  assert.equal((await third.lib.get(texture.id)).imageDataUrl, imageDataUrl);
});

test("streaming and restoring an instance includes unused textures and rolls back a broken reference", async t => {
  const source = await fixture(t);
  const target = await fixture(t);
  const floor = await source.lib.import(floorEntry);
  const cabinet = await source.lib.import(doorEntry);
  const hidden = "builtin:cabinet_texture:wood:fluted";
  await source.lib.edit(floor.id,{name:"主卧木纹",tint:"#eeddee"});
  await source.lib.remove(hidden);
  const project = structuredClone(source.store.getProject());
  project.floors[0].rooms[0].floorFinish = {material:"wood", textureId:floor.id};
  await source.store.saveProject(project);
  const platform = {
    modelTemplates:[], projectReleases:[], projectDrafts:[], projectTests:[],
    exportBundle:async () => ({format:"ha3d-device-platform", controlLibrary:{}, modelTemplates:[]}),
    importBundle:async () => {}, persistAll:async () => {}, getModelTemplates:() => [],
  };
  const sidebars = {state:{}, replaceState:async () => {}};
  let json = "";
  for await (const chunk of serializeInstanceBackup(source.store, platform, sidebars)) json += chunk;
  const backup = JSON.parse(json);
  await restoreInstance(backup, target.store, platform, sidebars);
  assert.deepEqual(target.lib.getPreferences(),source.lib.getPreferences());
  assert.equal((await target.lib.get(cabinet.id)).imageDataUrl, imageDataUrl);
  assert.equal(target.store.getProject().floors[0].rooms[0].floorFinish.textureId, floor.id);
  const broken = {...backup, textureLibrary:[await source.lib.get(cabinet.id)]};
  await assert.rejects(restoreInstance(broken, target.store, platform, sidebars), /纹理/);
  assert.deepEqual(target.lib.getPreferences(),source.lib.getPreferences());
  assert.equal((await target.lib.get(floor.id)).imageDataUrl, imageDataUrl);
  assert.equal(target.store.getProject().floors[0].rooms[0].floorFinish.textureId, floor.id);
});

test("both builtin and imported swatches persist local names and tints without modifying the source image", async t => {
  const {app, dir, lib} = await fixture(t);
  const imported = await lib.import(doorEntry);
  const builtin = "builtin:cabinet_texture:wood:fluted";
  for (const id of [builtin, imported.id]) {
    const url = "/api/texture-library/" + encodeURIComponent(id);
    const patch = await app.inject({method:"PATCH", url, payload:{name:"樱桃红", tint:"#AA4433"}});
    assert.equal(patch.statusCode, 200, patch.body);
    assert.deepEqual(patch.json().preference, {name:"樱桃红",tint:"#aa4433"});
    assert.deepEqual((await ProjectStore.create(dir)).textureLibrary.getPreferences()[id], patch.json().preference);
    assert.equal((await app.inject({method:"PATCH", url, payload:{tint:"invalid"}})).statusCode, 400);
    assert.equal((await app.inject({method:"PATCH", url, payload:{name:null}})).statusCode, 200);
    assert.deepEqual((await app.inject("/api/texture-library")).json().preferences[id], {tint:"#aa4433"});
  }
  assert.equal((await lib.get(imported.id)).imageDataUrl,imageDataUrl);
  await lib.remove(imported.id);
  assert.equal(lib.getPreferences()[imported.id],undefined);
  assert.equal((await app.inject({method:"DELETE",url:"/api/texture-library/"+encodeURIComponent(builtin)})).statusCode,204);
  assert.equal((await ProjectStore.create(dir)).textureLibrary.getPreferences()[builtin].hidden,true);
});

test("deletion checks builtin floor material history and cabinet parts and refuses a stale save", async t => {
  const {store,lib}=await fixture(t);
  const floor="builtin:floor_texture:wood:natural", cabinet="builtin:cabinet_texture:wood:fluted";
  const project=structuredClone(store.getProject());
  const f=project.floors[0];
  f.rooms[0].floorFinish=switchFloorMaterial({material:"wood"},"ceramic");
  f.furniture=[{id:"柜子",name:"展示柜",kind:"cabinet",cabinetFinishes:{body:{style:"fluted"},doors:{style:"fluted"}}}];
  const save=store.saveProject(project);
  await assert.rejects(lib.remove(floor),e=>e.statusCode===409&&e.locations.some(x=>x.includes("地面")));
  await save;
  await assert.rejects(lib.remove(cabinet),e=>e.statusCode===409&&e.locations.length===2);
  const clean=structuredClone(store.getProject());
  delete clean.floors[0].rooms[0].floorFinish;
  await store.saveProject(clean);
  const deleting=lib.remove(floor);
  await assert.rejects(store.saveProject(project),e=>e.statusCode===409);
  await deleting;
  assert.equal(lib.getPreferences()[floor].hidden,true);
});

test("restoring a saved floor swatch revives its archived tint without overriding existing local customisations", async t => {
  const source=await fixture(t),target=await fixture(t);
  const floor="builtin:floor_texture:wood:natural";
  await source.lib.edit(floor,{name:"蜜色实木",tint:"#ffcc99"});
  const p=structuredClone(source.store.getProject());
  p.floors[0].rooms[0].floorFinish={material:"wood"};
  const saved=await source.store.saveProject(p);
  const bundle=createCompleteBackup(saved,{sample:true},await source.lib.exportEntries(saved),source.lib.getPreferences(saved));
  const platform={exportBundle:async()=>({}),importBundle:async()=>{}};
  await target.lib.remove(floor);
  await importProjectPayload(target.store,platform,target.store.getProject(),bundle);
  assert.deepEqual(target.lib.getPreferences()[floor],source.lib.getPreferences()[floor]);
  await target.lib.edit(floor,{name:"本地蜜色"});
  await importProjectPayload(target.store,platform,target.store.getProject(),bundle);
  assert.equal(target.lib.getPreferences()[floor].name,"本地蜜色");
  const clean=structuredClone(source.store.getProject());
  delete clean.floors[0].rooms[0].floorFinish;
  await source.store.saveProject(clean);
  const {id}=(await source.store.listBackups(clean.id))[0];
  await source.lib.remove(floor);
  await source.store.restoreBackup(clean.id,id);
  assert.deepEqual(source.lib.getPreferences()[floor],{name:"蜜色实木",tint:"#ffcc99"});
});

test("逐面饰面在重启后保留，并保护使用中的导入纹理", async t => {
  const {dir, store, lib} = await fixture(t);
  const project = structuredClone(store.getProject());
  assert.equal(project.surfaceFinishes, undefined);
  const texture = await lib.import(doorEntry);
  const face = "floor1/cabinet/back";
  project.surfaceFinishes = {
    [face]: {material:"wood", texture:texture.id, color:"#00FF88"},
    "floor1/wall/front": {texture:"none"},
    invalid: {color:"bad", texture:"/bad"}
  };
  await store.saveProject(project);
  const reopened = await ProjectStore.create(dir);
  assert.deepEqual(reopened.getProject().surfaceFinishes, {
    [face]: {material:"wood", texture:texture.id, color:"#00ff88"},
    "floor1/wall/front": {texture:"none"}
  });
  await assert.rejects(reopened.textureLibrary.remove(texture.id), e => e.statusCode === 409);
  assert.ok((await reopened.textureLibrary.exportEntries(reopened.getProject())).some(entry => entry.id === texture.id));
  await reopened.saveProject({...reopened.getProject(), surfaceFinishes:{}});
  await reopened.textureLibrary.remove(texture.id);
});

test("统一饰面纹理可用于地面与柜体，备份恢复保留新旧偏好及纹理 ID", async t => {
  const source = await fixture(t), target = await fixture(t);
  const texture = await source.lib.import({...floorEntry, kind:"surface_texture"});
  const old = await source.lib.import(floorEntry);
  assert.notEqual(texture.id, old.id);
  const simpleKey = "builtin:surface_texture:paint:smooth";
  const oldKey = "builtin:cabinet_texture:matte:minimalist";
  await source.lib.edit(simpleKey,{name:"我的平涂",tint:"#aabbcc"});
  await source.lib.edit(oldKey,{tint:"#ccbbaa"});
  await source.lib.edit(texture.id,{tint:"#887766"});
  const p = structuredClone(source.store.getProject());
  p.floors[0].rooms[0].floorFinish = {material:"wood",textureId:texture.id};
  p.floors[0].furniture = [{id:"test-cabinet",kind:"cabinet",cabinetFinishes:{body:{textureId:texture.id,material:"wood"},doors:{style:"minimalist"}}}];
  p.surfaceFinishes = {"test/wall/front":{material:"paint",texture:"paint/smooth",color:"#abcdef"}};
  const saved = await source.store.saveProject(p);
  await assert.rejects(source.lib.remove(simpleKey), e => e.statusCode === 409);
  await assert.rejects(source.lib.remove(texture.id), e => e.statusCode === 409);
  const bundle = createCompleteBackup(saved,{},await source.lib.exportEntries(saved),source.lib.getPreferences(saved));
  const platform = {exportBundle:async()=>({}),importBundle:async()=>{}};
  const imported = await importProjectPayload(target.store,platform,target.store.getProject(),bundle);
  assert.equal(imported.floors[0].rooms[0].floorFinish.textureId,texture.id);
  assert.equal(imported.floors[0].furniture[0].cabinetFinishes.body.textureId,texture.id);
  for (const id of [simpleKey,oldKey,texture.id]) assert.deepEqual(target.lib.getPreferences()[id],source.lib.getPreferences()[id]);
  const reopened = await ProjectStore.create(target.dir);
  assert.deepEqual(reopened.textureLibrary.getPreferences(),target.lib.getPreferences());
  const bad = structuredClone(saved);
  bad.floors[0].rooms[0].floorFinish.material = "stone";
  await assert.rejects(source.store.saveProject(bad), e => e.statusCode === 409);
});
