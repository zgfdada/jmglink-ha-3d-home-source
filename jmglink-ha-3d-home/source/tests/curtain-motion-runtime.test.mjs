import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { HomeAssistantClient } from '../apps/server/src/ha/HomeAssistantClient.js';
import { registerSidebarServices } from '../apps/server/src/sidebar/SidebarServices.js';
import { createCurtainCommand } from '../packages/schema/src/curtain-command.js';
import { canResumeCurtainCommand, clearCurtainCommands, lastCurtainCommand, receiveCurtainCommand, subscribeCurtainCommands } from '../apps/web/src/domain/curtain-command-feed.js';
import { previewDeviceEntities } from '../apps/web/src/domain/preview-device-entities.js';

const entity = {domain:'cover', entityId:'cover.test',state:'open',attributes:{current_position:20,supported_features:12}};
const action = {entityId:entity.entityId,type:'set_cover_position',position:70};

test('accepted service commands are distinct from sensor samples and survive out-of-order HTTP results', async () => {
  const ha = new HomeAssistantClient({ha:{token:'isolated-test'}});
  ha.entities.set(entity.entityId,entity);
  const calls = [], commands = [], reported = [];
  ha.on('cover_command', command => commands.push(command));
  ha.on('entity_updated', value => reported.push(value));
  ha.callHomeAssistantService = () => new Promise((resolve,reject) => calls.push({resolve,reject}));
  const first=ha.performAction(action);
  const second=ha.performAction({...action,position:40});
  const progress={...entity,state:'closing',attributes:{...entity.attributes,current_position:51}};
  ha.entities.set(entity.entityId,progress);
  calls[1].resolve();
  const secondResult=await second;
  assert.equal(secondResult.curtainCommand.target,40);
  assert.equal(secondResult.attributes.current_position,51);
  calls[0].resolve();
  assert.equal(await first,progress);
  const failed=ha.performAction({...action,type:'turn_on'});
  calls[2].reject(Error('mock service failure'));
  await assert.rejects(failed,/mock service failure/);
  assert.deepEqual(commands.map(c=>c.target),[40]);
  assert.deepEqual(reported,[]);
  assert.equal(ha.entities.get(entity.entityId),progress);
});

test('supported stop issues one command and an unsupported stop calls no service', async () => {
  const ha=new HomeAssistantClient({ha:{token:'isolated-test'}});
  ha.entities.set(entity.entityId,entity);
  let count=0;
  ha.callHomeAssistantService=async () => {count++};
  assert.equal((await ha.performAction({entityId:entity.entityId,type:'stop_cover'})).curtainCommand.target,'stop');
  ha.entities.set(entity.entityId,{...entity,attributes:{supported_features:4}});
  await assert.rejects(ha.performAction({entityId:entity.entityId,type:'stop_cover'}),/停止能力/);
  assert.equal(count,1);
});

test('sidebar partial-position services notify only bound curtains after HA accepts',async t=>{
  const ha=new HomeAssistantClient({ha:{restUrl:'http://mock.invalid/api',token:'isolated-test'}});
  ha.entities.set(entity.entityId,entity);
  const widget={id:'curtain',entityIds:[entity.entityId],actions:[{id:'position',label:'开度',domain:'cover',service:'set_cover_position',target:'primary',data:{}}]};
  const app=Fastify();
  t.after(()=>app.close());
  registerSidebarServices(app,ha,{get:()=>({draft:{widgets:[widget],pages:[]}})},{getProject:()=>({})});
  const calls=[];
  const commands=[];
  ha.on('cover_command',c=>commands.push(c));
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/services'))return Response.json([{domain:'cover',services:{set_cover_position:{}}}]);
    calls.push(JSON.parse(options.body));return new Response('',{status:calls.length===1?200:503});
  });
  const request={method:'POST',url:'/api/sidebar-services/action',headers:{'sec-fetch-site':'same-origin'},payload:{projectId:'preview',workspace:'draft',widgetId:'curtain',actionId:'position',data:{position:70}}};
  const sent=await app.inject(request);
  assert.equal(sent.statusCode,200);
  assert.deepEqual(sent.json().curtainCommands,JSON.parse(JSON.stringify(commands)));
  assert.equal(commands[0].target,70);
  assert.equal((await app.inject(request)).statusCode,502);
  assert.equal(commands.length,1);
  assert.equal(calls.length,2);
  assert.equal(ha.entities.get(entity.entityId),entity);
});

test('command replay is limited to the actual partial journey and simulation uses a separate scope', () => {
  clearCurtainCommands();
  const cmd=createCurtainCommand(entity,'set_cover_position',{position:70});
  let notices=0;const stop=subscribeCurtainCommands(()=>notices++);
  try {
    receiveCurtainCommand(cmd);receiveCurtainCommand({...cmd});receiveCurtainCommand({...cmd,id:cmd.id-1});
    assert.equal(notices,1);
    const event=lastCurtainCommand(entity.entityId);
    assert.equal(canResumeCurtainCommand(event,event.receivedAt+9999,20),true);
    assert.equal(canResumeCurtainCommand(event,event.receivedAt+10000,20),false);
    assert.equal(canResumeCurtainCommand({...event,target:'stop'},event.receivedAt,20),false);
    const isolated=previewDeviceEntities({floors:[{devices:[entity]}]},{[entity.entityId]:entity});
    assert.equal(isolated[entity.entityId].previewCurtainCommand,null);
  } finally {stop();clearCurtainCommands();}
});
