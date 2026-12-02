import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {registerDiscussionProxy} from '../apps/server/src/resource-center/discussions.js';
import {validateDraft, rasterType} from '../apps/web/src/app/discussion-attachments.js';

const MiB=1024*1024;
const id='00000000-0000-4000-8000-000000000010';

test('客户端分别转发三种话题状态，兼容旧归档参数',async t=>{
  const app=Fastify();
  t.after(()=>app.close());
  registerDiscussionProxy(app,{async ensureDefaultUser(){},async request(route){return {route}}});
  for(const state of ['active','pending','archived']){
    const response=await app.inject('/api/resource-center/discussions?offset=30&state='+state);
    const query=new URL(response.json().route,'http://localhost').searchParams;
    assert.equal(query.get('state'),state);
    assert.equal(query.get('offset'),'30');
    assert.equal(query.has('archived'),state==='archived');
  }
  assert.equal((await app.inject('/api/resource-center/discussions?state=other')).statusCode,400);
});

test('讨论代理允许完整附件草稿，并按鉴权请求读取原件',async t=>{
  const app=Fastify({bodyLimit:MiB});
  t.after(()=>app.close());
  let initialized=false;
  let received;
  const data=Buffer.alloc(10*MiB,90).toString('base64');
  registerDiscussionProxy(app,{
    async ensureDefaultUser(){initialized=true;},
    async request(route,options){
      assert.equal(initialized,true);
      initialized=false;
      received={route,options};
      return options.method==='POST'?{id}:{data,name:'one.log',mime:'text/plain'};
    }
  });
  const attachments=[{name:'one.log',data},{name:'two.log',data}];
  for(const path of ['', '/'+id+'/replies']){
    const payload={body:'正文',attachments,...(path?{parentFloor:2}:{title:'标题'})};
    const result=await app.inject({method:'POST',url:'/api/resource-center/discussions'+path,payload});
    assert.equal(result.statusCode,200);
    assert.equal(received.route,'/v1/discussions'+path);
    assert.deepEqual(received.options.body,payload);
  }
  const res=await app.inject('/api/resource-center/discussions/attachments/'+id);
  assert.equal(received.route,'/v1/discussions/attachments/'+id);
  assert.equal(received.options.method,'GET');
  assert.equal(received.options.anonymous,undefined);
  assert.equal(received.options.limit,14*MiB);
  assert.ok(received.options.limit>=res.body.length);
  assert.equal(res.headers['cache-control'],'private, no-store');
  assert.equal(res.json().data,data);
  assert.equal((await app.inject('/api/resource-center/discussions/attachments/bad')).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:'/api/resource-center/discussions/profile',payload:{value:data}})).statusCode,413);
});

test('草稿数量、单文件和总大小边界及图片格式',()=>{
  const file=(size,name='test.PNG')=>({size,name});
  validateDraft([file(10*MiB),file(10*MiB)]);
  for(const files of [[file(1),file(1),file(1),file(1)],[file(10*MiB+1)],[file(10*MiB),file(10*MiB),file(1)],[file(0)],[file(1,'bad.svg')]]) {
    assert.throws(()=>validateDraft(files));
  }
  assert.equal(rasterType(Uint8Array.of(137,80,78,71,13,10,26,10)),'image/png');
  assert.equal(rasterType(Uint8Array.of(255,216,255)),'image/jpeg');
  assert.equal(rasterType(Buffer.from('RIFF1234WEBP')),'image/webp');
  assert.equal(rasterType(Buffer.from('<svg/>')),'');
});
