import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, stat, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { request } from 'node:http';
import v8 from 'node:v8';
import { createHash } from 'node:crypto';
import Fastify from 'fastify';
import { ProjectStore } from '../apps/server/src/projects/ProjectStore.js';
import { SidebarStore } from '../apps/server/src/sidebar/SidebarStore.js';
import { DevicePlatformStore } from '../apps/server/src/device-platform/DevicePlatformStore.js';
import { ControlLibraryStore } from '../apps/server/src/control-library/ControlLibraryStore.js';
import { MotionLibraryStore } from '../apps/server/src/motion-library/MotionLibraryStore.js';
import { registerInstanceBackup } from '../apps/server/src/routes/instanceBackup.js';
const input = process.env.HA3D_TEST_INSTANCE_BACKUP;
test('real legacy backup survives bounded HTTP restore with intact resources', {skip:!input, timeout:120000}, async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'ha3d-instance-192-'));
  const app=Fastify({logger:false});
  const create=async()=>{
    const projects=await ProjectStore.create(dir);
    const platform=await DevicePlatformStore.create(dir,path.join(dir,'assets'));
    platform.controlLibrary=await ControlLibraryStore.create(dir,platform);
    platform.motionLibrary=await MotionLibraryStore.create(dir);
    const sidebars=await SidebarStore.create(dir);
    return {projects,platform,sidebars};
  };
  const max={};
  const sample=()=>{
    for(const [k,v] of Object.entries(process.memoryUsage())) max[k]=Math.max(max[k]??0,v);
    for(const s of v8.getHeapSpaceStatistics()) if(s.space_name==='old_space') max.oldSpace=Math.max(max.oldSpace??0,s.space_used_size);
  };
  const sampler=setInterval(sample,5).unref();
  try {
    let stores=await create();
    const previous = structuredClone(stores.projects.getProject());
    previous.id='preexisting-house';
    await stores.projects.replaceAll([previous],previous.id);
    const previousId=stores.projects.currentProjectId;
    await registerInstanceBackup(app,{...stores,dataDir:dir});
    const addr=await app.listen({host:'127.0.0.1',port:0});
    const prefix=Buffer.from('{"confirm":true,"backup":');
    async function post(suffix) {
      const fileSize=(await stat(input)).size;
      return new Promise((resolve,reject)=>{
        const req=request(addr+'/api/instance-backup',{method:'POST',headers:{'content-type':'application/json','content-length':prefix.length+fileSize+suffix.length}},res=>{
          let body='';res.setEncoding('utf8');res.on('data',x=>body+=x);res.on('end',()=>resolve([res.statusCode,body]));
        });
        req.on('error',reject);
        const body=Readable.from((async function*(){yield prefix;yield* createReadStream(input);yield suffix;})());
        body.on('error',reject);body.pipe(req);
      });
    }
    const [status,body]=await post('}');
    assert.equal(status,200,body);
    const info=JSON.parse(body);
    assert.equal(info.projects,1);
    assert.notEqual(info.currentProjectId,previousId);
    sample();
    if(global.gc) global.gc();
    assert.equal((await post('}'))[0],200);
    sample();
    const bindings=stores.platform.bindings.length;
    const history=stores.platform.projectReleases.length+stores.platform.projectDrafts.length+stores.platform.projectTests.length;
    assert.equal(bindings, 7);
    assert.equal(history, 16);
    assert.equal(stores.projects.textureLibrary.list().length, 3);
    const modelDir=stores.platform.modelAssetDir;
    const hashes=new Set();
    for(const name of await readdir(modelDir)){
      const hash=createHash('sha256');
      for await(const chunk of createReadStream(path.join(modelDir,name)))hash.update(chunk);
      hashes.add(hash.digest('hex'));
    }
    const expected=process.env.HA3D_TEST_INSTANCE_HASHES;
    if(expected){
      const list=JSON.parse(await readFile(expected,'utf8'));
      assert.deepEqual([...hashes].sort(),list);
    }
    assert.ok((await readdir(path.join(dir,'instance-backups'))).some(n=>n.startsWith('before-import-')));
    assert.equal((await post('x'))[0],400);
    assert.equal(stores.projects.currentProjectId,info.currentProjectId);
    sample();
    console.log(JSON.stringify({size:(await stat(input)).size,bindings,history,sampledPeakMiB:Object.fromEntries(Object.entries(max).map(([k,v])=>[k,Math.round(v/1048576*10)/10])),maxRSSMiB:Math.round(process.resourceUsage().maxRSS/102.4)/10,heapLimitMiB:v8.getHeapStatistics().heap_size_limit/1048576}));
  } finally {clearInterval(sampler);await app.close();await rm(dir,{recursive:true,force:true});}
});
