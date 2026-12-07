import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFloorplanProject} from '../packages/schema/src/index.js';
import {createSkyProjectSaver} from '../apps/web/src/domain/sky-project-save.js';
test('手动日月时间与北向经过项目标准化和 JSON 重载仍保留，实时模式清空手动时间',()=>{
 const p=normalizeFloorplanProject({northAngle:123,celestialPreviewTime:1796601000000});
 const loaded=normalizeFloorplanProject(JSON.parse(JSON.stringify(p)));assert.equal(loaded.northAngle,123);assert.equal(loaded.celestialPreviewTime,1796601000000);
 assert.equal(normalizeFloorplanProject({...p,celestialPreviewTime:null}).celestialPreviewTime,null);
 assert.equal(normalizeFloorplanProject({celestialPreviewTime:'bad'}).celestialPreviewTime,null);
});
test('连续操作串行保存，合并最新户型并保留颜色；切换户型不串写；失败可重试',async()=>{
 let project={id:'a',version:1,northAngle:0,materials:[{color:'#eeeeee'}]},calls=[];
 const persist=createSkyProjectSaver(()=>project,async p=>{await Promise.resolve();calls.push(p);project={...p,version:p.version+1};return project;});
 await Promise.all([persist('a',{northAngle:90}),persist('a',{celestialPreviewTime:1796601000000})]);
 assert.equal(project.northAngle,90);assert.equal(calls[1].version,2);assert.equal(project.materials[0].color,'#eeeeee');
 project={...project,id:'b'};await assert.rejects(()=>persist('a',{northAngle:180}),/户型已切换/);assert.equal(calls.length,2);
 await persist('b',{celestialPreviewTime:null});assert.equal(project.celestialPreviewTime,null);
});

test('项目磁盘保存并重新打开后保留北向、手动日月时间与原始楼层；恢复实时也落盘',async t=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const path=await import('node:path');
 const {ProjectStore}=await import('../apps/server/src/projects/ProjectStore.js');
 const dir=await mkdtemp(path.join(tmpdir(),'sky-save-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let store=await ProjectStore.create(dir);const original=store.getProject();
 await store.saveProject({...original,northAngle:219,celestialPreviewTime:1796601000000},{expectedVersion:original.version});
 store=await ProjectStore.create(dir);const loaded=store.getProject();
 assert.equal(loaded.northAngle,219);assert.equal(loaded.celestialPreviewTime,1796601000000);assert.deepEqual(loaded.floors,original.floors);
 await store.saveProject({...loaded,celestialPreviewTime:null},{expectedVersion:loaded.version});
 assert.equal((await ProjectStore.create(dir)).getProject().celestialPreviewTime,null);
});
