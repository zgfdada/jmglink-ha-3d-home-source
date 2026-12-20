import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Vector3,PerspectiveCamera,Group,Mesh,BoxGeometry,MeshBasicMaterial} from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {computeDeviceFocus,deviceFocusBounds,createDeviceFocusSession,segmentBlocked} from '../apps/web/src/domain/device-focus.js';
const bounds=new Box3(new Vector3(-.6,1.8,-.15),new Vector3(.6,2.1,.15));
const params={bounds,cameraPosition:[7,7,9],currentTarget:[0,1,0]};
function fixture(){const camera=new PerspectiveCamera(35,1.5,.1,100);camera.position.set(7,7,9);const controls=new OrbitControls(camera,null);controls.target.set(0,1,0);controls.minDistance=3;controls.maxDistance=30;controls.update();return {camera,controls,session:createDeviceFocusSession(camera,controls)};}
function finish(session){for(let i=0;i<100;i++)session.step(1/60);}
test('fits model in desktop and phone safe rectangles',()=>{
 for(const [width,height,insets] of [[1200,800,{right:350}],[390,844,{bottom:340}]]){
  const pose=computeDeviceFocus({...params,width,height,insets});assert.ok(pose);
  const c=new PerspectiveCamera(35,width/height,.1,100);c.position.fromArray(pose.position);c.lookAt(new Vector3(...pose.target));c.setViewOffset(width,height,...pose.offset,width,height);c.updateMatrixWorld();
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
   const p=new Vector3(x,y,z).project(c),px=(p.x+1)*width/2,py=(1-p.y)*height/2;
   assert.ok(px>=0&&px<=width-(insets.right||0));assert.ok(py>=0&&py<=height-(insets.bottom||0));
  }
 }
});
test('world bounds include rotations and parent translation',()=>{const g=new Group();g.position.set(3,5,7);g.rotation.y=Math.PI/2;g.add(new Mesh(new BoxGeometry(2,1,.5),new MeshBasicMaterial()));const b=deviceFocusBounds(g);assert.ok(b.getCenter(new Vector3()).distanceTo(new Vector3(3,5,7))<1e-8);assert.ok(Math.abs(b.getSize(new Vector3()).z-2)<1e-8);});
test('blocked view tries alternate directions and completely enclosed target falls back',()=>{const wall=new Box3(new Vector3(-5,0,.7),new Vector3(5,5,.9));const pose=computeDeviceFocus({...params,obstacles:[wall]});assert.ok(pose);assert.equal(segmentBlocked(new Vector3(...pose.target),new Vector3(...pose.position),[wall]),false);assert.equal(computeDeviceFocus({...params,obstacles:[new Box3(new Vector3(-50,-50,-50),new Vector3(50,50,50))]}),null);});
test('switching and closing mid-flight restores the original pose, projection and limits',()=>{const {camera,controls,session}=fixture();camera.setViewOffset(1200,800,140,-20,1200,800);const before=camera.position.clone(),target=controls.target.clone(),view={...camera.view};session.focus(computeDeviceFocus(params),{width:1200,height:800});session.step(.1);session.focus(computeDeviceFocus({...params,bounds:bounds.clone().translate(new Vector3(2,0,1))}),{width:1200,height:800});session.step(.1);session.restore();finish(session);assert.ok(camera.position.distanceTo(before)<1e-8);assert.ok(controls.target.distanceTo(target)<1e-8);assert.deepEqual(camera.view,view);assert.equal(controls.minDistance,3);assert.equal(controls.maxDistance,30);assert.equal(session.active,false);assert.equal(camera.userData.deviceFocusActive,false);});
test('reduced motion is immediate and repeated close is harmless',()=>{const {camera,session}=fixture();session.focus(computeDeviceFocus(params),{width:1200,height:800,duration:0});session.step(0);assert.equal(camera.userData.deviceFocusActive,true);session.restore(0);session.restore(0);session.step(0);assert.equal(session.active,false);session.dispose();});
test('unsafe motion path never moves the camera',()=>{const {camera,session}=fixture();const p=camera.position.clone();const blocked=new Box3(new Vector3(-20,3,-20),new Vector3(20,4,20));assert.equal(session.focus(computeDeviceFocus(params),{width:1200,height:800,obstacles:[blocked]}),false);assert.ok(camera.position.distanceTo(p)<1e-8);});
import {captureDeviceFocusView,isDeviceFocusView,deviceFocusViewKey,readDeviceFocusViews,saveDeviceFocusView} from '../apps/web/src/domain/device-focus.js';
test('captured view preserves manual pan, orbit and zoom relative to the device',()=>{
 const {camera,controls}=fixture();camera.position.set(-2,3,4);controls.target.set(.4,2,.8);camera.zoom=1.3;camera.updateProjectionMatrix();controls.update();
 const view=captureDeviceFocusView(camera,controls,bounds);assert.ok(isDeviceFocusView(view));
 const pose=computeDeviceFocus({...params,savedView:JSON.parse(JSON.stringify(view))});
 assert.ok(new Vector3(...pose.position).distanceTo(camera.position)<1e-8);assert.ok(new Vector3(...pose.target).distanceTo(controls.target)<1e-8);assert.equal(pose.zoom,1.3);
 const shifted=computeDeviceFocus({...params,bounds:bounds.clone().translate(new Vector3(3,0,1)),savedView:view});assert.ok(new Vector3(...shifted.position).distanceTo(camera.position.clone().add(new Vector3(3,0,1)))<1e-8);
});
test('saved views survive reload, stay isolated by project/floor/device, and report storage errors',()=>{
 let data='';const storage={getItem:()=>data,setItem:(_,v)=>{data=v;}};
 const {camera,controls}=fixture(),view=captureDeviceFocusView(camera,controls,bounds);
 const id=deviceFocusViewKey('project',{floorId:'f1',id:'ac'});
 saveDeviceFocusView(storage,'demo-key',{},id,view);assert.deepEqual(readDeviceFocusViews(storage,'demo-key')[id],{...view,mode:'saved'});
 assert.notEqual(id,deviceFocusViewKey('other',{floorId:'f1',id:'ac'}));assert.notEqual(id,deviceFocusViewKey('project',{floorId:'f2',id:'ac'}));assert.notEqual(id,deviceFocusViewKey('project',{floorId:'f1',id:'lamp'}));
 assert.throws(()=>saveDeviceFocusView({setItem(){throw Error('quota');}},'key',{},id,view));
 data='invalid';assert.deepEqual(readDeviceFocusViews(storage,'demo-key'),{});
 data='{"bad":{"version":1,"positionOffset":[0,0,0]}}';assert.deepEqual(readDeviceFocusViews(storage,'demo-key'),{});
});
test('opening a saved view and closing restores the entry camera rather than the saved device view',()=>{
 const {camera,controls,session}=fixture(),before=camera.position.clone(),target=controls.target.clone();
 const view={version:1,positionOffset:[-2,1,3],targetOffset:[.2,0,.4],fov:40,zoom:1.5};
 session.focus(computeDeviceFocus({...params,savedView:view}),{width:1200,height:800,duration:0});session.step(0);assert.equal(camera.zoom,1.5);
 session.restore(0);session.step(0);assert.ok(camera.position.distanceTo(before)<1e-8);assert.ok(controls.target.distanceTo(target)<1e-8);assert.equal(camera.zoom,1);assert.equal(camera.fov,35);
});


test('focus mode defaults to auto, saving selects saved, switching back keeps the saved pose across reload', async()=>{
 const {deviceFocusMode,activeDeviceFocusView,setDeviceFocusMode,saveDeviceFocusView,readDeviceFocusViews}=await import('../apps/web/src/domain/device-focus.js');
 let json='{}';const storage={getItem:()=>json,setItem:(key,value)=>{json=value}};
 const view={version:1,positionOffset:[2,2,2],targetOffset:[0,0,0],fov:35,zoom:1};
 assert.equal(deviceFocusMode(undefined),'auto');
 assert.throws(()=>setDeviceFocusMode(storage,'key',{},'a','saved'));
 let views=saveDeviceFocusView(storage,'key',{},'a',view);
 assert.equal(deviceFocusMode(views.a),'saved');
 views=setDeviceFocusMode(storage,'key',views,'a','auto');
 views=readDeviceFocusViews(storage,'key');
 assert.equal(deviceFocusMode(views.a),'auto');assert.equal(activeDeviceFocusView(views.a),undefined);
 assert.deepEqual(views.a.positionOffset,view.positionOffset);
 views=setDeviceFocusMode(storage,'key',views,'a','saved');assert.ok(activeDeviceFocusView(views.a));
 views=setDeviceFocusMode(storage,'key',views,'a','auto');views=saveDeviceFocusView(storage,'key',views,'a',view);assert.equal(deviceFocusMode(views.a),'saved');
 assert.equal(deviceFocusMode(view),'saved');
});
