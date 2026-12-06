import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Mesh,BoxGeometry,MeshBasicMaterial,SpotLight,LineSegments,BufferGeometry,LineBasicMaterial} from 'three';
import {hideCeilingFixtureBody,createFixtureBodyVisibility} from '../apps/web/src/domain/ceiling-fixture-visibility.js';

test('主页从天花板上方看时隐藏四种天花灯本体；编辑、室内仰视和选中状态仍能看见',()=>{
 for(const modelId of ['light.downlight','light.ceiling','light.ceiling_round','light.ceiling_panel']) {
  const view={modelId,presentation:true,selected:false,cameraY:9,mountY:2.6};
  assert.equal(hideCeilingFixtureBody(view),true);
  assert.equal(hideCeilingFixtureBody({...view,presentation:false}),false);
  assert.equal(hideCeilingFixtureBody({...view,selected:true}),false);
  assert.equal(hideCeilingFixtureBody({...view,cameraY:1.6}),false);
  assert.equal(hideCeilingFixtureBody({...view,cameraY:NaN}),false);
 }
 for(const modelId of ['light.wall_sconce','light.floor_lamp','light.chandelier','light.strip'])
  assert.equal(hideCeilingFixtureBody({modelId,presentation:true,cameraY:9,mountY:2.6}),false);
});

test('只隐藏灯壳和光晕网格，不隐藏、移动或禁用实际光源；恢复原可见性与拾取',()=>{
 const root=new Group(),body=new Mesh(new BoxGeometry(),new MeshBasicMaterial()),hiddenPart=body.clone(),light=new SpotLight();
 hiddenPart.visible=false;light.position.set(0,-.09,0);light.intensity=20;
 const outline=new LineSegments(new BufferGeometry(),new LineBasicMaterial());
 root.add(body,hiddenPart,outline,light);const raycast=body.raycast;
 const controller=createFixtureBodyVisibility(root);
 assert.equal(controller.setHidden(true),true);
 assert.equal(body.visible,false);assert.equal(hiddenPart.visible,false);
 assert.equal(outline.visible,false,'灯壳轮廓线也隐藏，避免空心圆残留');
 const hits=[];body.raycast(null,hits);assert.deepEqual(hits,[]);
 assert.equal(light.visible,true);assert.equal(light.intensity,20);assert.equal(light.position.y,-.09);
 assert.equal(root.visible,true);assert.equal(controller.setHidden(true),false);
 controller.setHidden(false);assert.equal(body.visible,true);assert.equal(hiddenPart.visible,false);assert.equal(body.raycast,raycast);
 controller.setHidden(true);controller.dispose();assert.equal(body.visible,true);assert.equal(body.raycast,raycast);
 body.geometry.dispose();body.material.dispose();outline.geometry.dispose();outline.material.dispose();
});
