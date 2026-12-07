import test from 'node:test';
import assert from 'node:assert/strict';
import {installSkyTrackGestures} from '../apps/web/src/domain/sky-track-gestures.js';

function fixture(){
  const handlers={},applied=[],commits=[],resets=[],captured=new Set();
  let target={kind:0,minute:600};
  const canvas={addEventListener:(name,fn)=>handlers[name]=fn,removeEventListener:name=>delete handlers[name],setPointerCapture:id=>captured.add(id),hasPointerCapture:id=>captured.has(id),releasePointerCapture:id=>captured.delete(id)};
  const dispose=installSkyTrackGestures(canvas,{hitTest:()=>target,apply:hit=>applied.push(hit),reset:kind=>resets.push(kind),commit:kind=>commits.push(kind)});
  const emit=(type,extra={})=>handlers[type]?.({isPrimary:true,button:0,pointerId:1,clientX:10,clientY:10,stopImmediatePropagation(){},preventDefault(){},...extra});
  return {emit,applied,commits,resets,captured,dispose,handlers,setTarget:value=>target=value};
}
test('单击及轻微抖动不跳时间，双击轨道才应用位置',()=>{
  const f=fixture();
  f.emit('pointerdown');f.emit('pointermove',{clientX:12});f.emit('pointerup');f.emit('click');
  assert.equal(f.applied.length,0);assert.equal(f.captured.size,0);
  f.emit('dblclick');assert.equal(f.applied[0].minute,600);
});
test('日月标记双击恢复实时，北向标记双击恢复保存角度',()=>{
  const f=fixture();
  for(const kind of [0,1,'north']){f.setTarget({kind,marker:true});f.emit('dblclick')}
  assert.deepEqual(f.resets,[0,1,'north']);assert.equal(f.applied.length,0);
});
test('拖动直接应用手动位置，释放不重置，拖后双击事件不会意外切回',()=>{
  const f=fixture();f.setTarget({kind:'north',marker:true});f.emit('pointerdown');
  f.setTarget({kind:'north',angle:125});f.emit('pointermove',{clientX:30});f.emit('pointerup');
  f.setTarget({kind:'north',marker:true});f.emit('dblclick');
  assert.deepEqual(f.applied,[{kind:'north',angle:125}]);assert.deepEqual(f.resets,[]);
});
test('取消及卸载释放捕获，非轨道点击留给场景，右键不被接管',()=>{
  const f=fixture();f.emit('pointerdown',{button:2});assert.equal(f.captured.size,0);
  f.emit('pointerdown');f.emit('pointercancel');assert.equal(f.captured.size,0);
  f.setTarget(null);f.emit('pointerdown');f.emit('dblclick');assert.equal(f.applied.length,0);
  f.setTarget({kind:1});f.emit('pointerdown');f.dispose();assert.equal(f.captured.size,0);assert.deepEqual(f.handlers,{});
});

test('drag persistence commits once on release and never for a single click',()=>{
 const f=fixture();f.emit('pointerdown');f.emit('pointerup');assert.deepEqual(f.commits,[]);
 f.emit('pointerdown');f.emit('pointermove',{clientX:40});f.emit('pointermove',{clientX:60});
 assert.deepEqual(f.commits,[]);f.emit('pointerup');assert.deepEqual(f.commits,[0]);
});
