import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ResourceCenter} from '../apps/server/src/resource-center/ResourceCenter.js';
import {ProjectStore} from '../apps/server/src/projects/ProjectStore.js';

const imageDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYl2cDAANWAWmUyYa4AAAAAElFTkSuQmCC';

for (const type of ['cabinet_texture','floor_texture','surface_texture']) {
  test(type+' can be prepared, shared, previewed and reinstalled after local deletion', async t=>{
    const dir=await mkdtemp(path.join(tmpdir(),'texture-transfer-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const objects=new Map();
    let release;
    async function remote(url,{method,body}) {
      const route=new URL(url).pathname;
      if(route==='/v1/submissions')return Response.json({items:[]});
      if(route==='/v1/blobs/check')return Response.json({available:[]});
      if(route.startsWith('/v1/blobs/')) {
        const hash=route.split('/').pop();
        if(method==='PUT'){objects.set(hash,body);return Response.json({});}
        return new Response(objects.get(hash));
      }
      if(route==='/v1/releases'){
        assert.deepEqual(JSON.parse(body),release.manifest);
        return Response.json({status:'pending'});
      }
      if(route==='/v1/resources/'+release.manifest.resource+'/1.0.0')return Response.json(release);
      throw Error('unexpected request '+route);
    }
    async function client(name) {
      const projects=await ProjectStore.create(path.join(dir,name));
      const center=await ResourceCenter.create({projects,origin:'https://textures.example.test',
        directory:path.join(dir,name,'center'),fetchImpl:remote});
      t.after(()=>center.stopSync());
      return center;
    }
    const uploader=await client('publisher');
    uploader.session={user:{username:'texture-author'},expiresAt:Date.now()+60000,accessToken:'test'};
    const local=await uploader.projects.textureLibrary.import({name:'测试样片',kind:type,material:'wood',imageDataUrl});
    const prepared=await uploader.prepare({type,sourceId:local.id,name:'浅橡纹',slug:'oak',version:'1.0.0',license:'CC0-1.0'});
    release={manifest:prepared.manifest,manifestSha256:prepared.manifestSha256};
    assert.equal(release.manifest.entry,'texture.json');
    await uploader.publish(prepared.preparedId,true);
    const receiver=await client('receiver');
    const locator={resource:release.manifest.resource,version:'1.0.0',manifestSha256:release.manifestSha256};
    const preview=await receiver.previewPackage(locator);
    assert.deepEqual(preview.entry,{kind:type,name:'浅橡纹',material:'wood',imageDataUrl});
    const first=await receiver.install(locator);
    assert.equal(first.localId,local.id);
    assert.equal((await receiver.install(locator)).alreadyInstalled,true);
    assert.equal(receiver.status().installations.length,1);
    await receiver.projects.textureLibrary.remove(first.localId);
    assert.equal(receiver.status().installations.length,0);
    assert.equal((await receiver.install(locator)).localId,first.localId);
    assert.equal((await receiver.projects.textureLibrary.get(first.localId)).imageDataUrl,imageDataUrl);
  });
}

for (const type of ['cabinet_texture','floor_texture','surface_texture']) {
 test(type+' direct upload uses automatic revision and preserves the local texture', async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'texture-direct-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const projects=await ProjectStore.create(dir);let submitted=0;
  const center=await ResourceCenter.create({projects,origin:'https://textures.example.test',directory:path.join(dir,'center'),fetchImpl:async(url,{body})=>{
   const route=new URL(url).pathname;
   if(route==='/v1/submissions')return Response.json({items:[]});
   if(route==='/v1/blobs/check')return Response.json({available:[]});
   if(route.startsWith('/v1/blobs/'))return Response.json({});
   assert.equal(route,'/v1/releases/auto');
   const payload=JSON.parse(body);assert.ok(payload.requestId);assert.equal(payload.manifest.type,type);
   submitted++;return Response.json({status:'pending'});
  }});t.after(()=>center.stopSync());
  center.session={user:{username:'test'},expiresAt:Date.now()+60000,accessToken:'test'};
  const local=await projects.textureLibrary.import({name:'原纹理',kind:type,material:'wood',imageDataUrl});
  const before=await projects.textureLibrary.get(local.id);
  for(let i=0;i<2;i++)assert.equal((await center.uploadTexture({type,sourceId:local.id,name:'原纹理'})).status,'pending');
  assert.equal(submitted,2);assert.deepEqual(await projects.textureLibrary.get(local.id),before);
  await assert.rejects(()=>center.uploadTexture({type:'model',sourceId:'none'}),/仅支持纹理/);
 });
}
