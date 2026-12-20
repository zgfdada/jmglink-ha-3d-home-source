import test from 'node:test';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {ProjectStore} from '../apps/server/src/projects/ProjectStore.js';
import {normalizeFloorplanProject,sampleProject} from '../packages/schema/src/index.js';
import {normalizeDeviceFocusView,findDeviceFocusTarget} from '../packages/schema/src/device-focus-view.js';
import {createDeviceFocusProjectSaver} from '../apps/web/src/domain/device-focus-project.js';
const view={version:1,mode:'saved',positionOffset:[2,2,2],targetOffset:[0,0,0],fov:35,zoom:1};
function fixture(){const p=structuredClone(sampleProject);p.floors[0].devices=[{id:'ac',entityId:'climate.test',kind:'climate',floorId:p.floors[0].id,position:[1,1,1],rotation:[0,0,0],controlledLightFixtures:[{id:'child',position:[1,2,1]}]}];return p;}
test('schema retains device and child views across normalization and rejects malformed poses',()=>{
 const p=fixture(),d=p.floors[0].devices[0];d.focusView=view;d.controlledLightFixtures[0].focusView={...view,mode:'auto'};
 const n=normalizeFloorplanProject(p);assert.deepEqual(n.floors[0].devices[0].focusView,view);assert.equal(n.floors[0].devices[0].controlledLightFixtures[0].focusView.mode,'auto');
 assert.equal(normalizeDeviceFocusView({...view,zoom:Infinity}),undefined);assert.deepEqual(normalizeDeviceFocusView({mode:'auto'}),{mode:'auto'});
});
test('server disk reload and separate clients retain pose and mode; stale writers cannot overwrite',async()=>{
 const root=process.platform==='win32'?'C:/Users/ZT/.codex/.tmp/device-focus-shared-tests':join(tmpdir(),'device-focus-shared-tests');await mkdir(root,{recursive:true});const dir=await mkdtemp(root+'/run-');
 try {
  const store=await ProjectStore.create(dir);let project=await store.saveProject(fixture());
  const sel={floorId:project.floors[0].id,id:'ac'};
  const save=createDeviceFocusProjectSaver(()=>project,async p=>project=await store.saveProject(p,{expectedVersion:p.version}));
  await save(project.id,sel,view);
  const reloaded=await ProjectStore.create(dir);assert.deepEqual(findDeviceFocusTarget(reloaded.getProject(project.id),sel).focusView,view);
  const stale=structuredClone(project);await save(project.id,sel,{...view,mode:'auto'});
  assert.equal(findDeviceFocusTarget(store.getProject(project.id),sel).focusView.mode,'auto');
  await assert.rejects(store.saveProject(stale,{expectedVersion:stale.version}),e=>e.statusCode===409);
  await save(project.id,sel,view,{onlyIfMissing:true});assert.equal(findDeviceFocusTarget(project,sel).focusView.mode,'auto');
  await assert.rejects(save('different',sel,view));await assert.rejects(save(project.id,{...sel,id:'missing'},view));
 } finally {await rm(dir,{recursive:true,force:true});}
});
