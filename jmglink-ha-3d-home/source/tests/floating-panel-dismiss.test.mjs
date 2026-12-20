import test from 'node:test';
import assert from 'node:assert/strict';
import {bindFloatingPanelDismiss} from '../apps/web/src/domain/floating-panel-dismiss.js';
function fixture(){
 const listeners=new Map();let closed=0;
 const doc={addEventListener:(t,f)=>listeners.set(t,f),removeEventListener:(t)=>listeners.delete(t)};
 const inside={},outside={},control={closest:()=>true};
 const dispose=bindFloatingPanelDismiss(doc,()=>({contains:t=>t===inside}),()=>closed++);
 const emit=(type,patch={})=>listeners.get(type)?.({pointerId:1,isPrimary:true,button:0,clientX:0,clientY:0,target:outside,preventDefault(){throw Error('consumed')},stopPropagation(){throw Error('consumed')},...patch});
 return {emit,inside,control,dispose,listeners,get closed(){return closed;}};
}
test('blank click dismisses on click, never on press; cleanup removes every listener',()=>{
 const f=fixture();f.emit('pointerdown');assert.equal(f.closed,0);f.emit('pointerup');assert.equal(f.closed,0);f.emit('click');assert.equal(f.closed,1);f.dispose();assert.equal(f.listeners.size,0);
});
test('drag including return to origin and wheel retain panel; next blank tap works',()=>{
 const f=fixture();f.emit('pointerdown');f.emit('pointermove',{clientX:20});f.emit('pointerup');f.emit('click');assert.equal(f.closed,0);
 f.emit('pointerdown');f.emit('wheel');f.emit('pointerup');f.emit('click');assert.equal(f.closed,0);
 f.emit('pointerdown');f.emit('pointerup',{clientX:3});f.emit('click');assert.equal(f.closed,1);
});
test('pinch, cancellation, right click, inside controls and portals retain panel',()=>{
 const f=fixture();f.emit('pointerdown');f.emit('pointerdown',{pointerId:2,isPrimary:false});f.emit('pointerup',{pointerId:2});f.emit('pointerup');f.emit('click');assert.equal(f.closed,0);
 f.emit('pointerdown');f.emit('pointercancel');f.emit('click');assert.equal(f.closed,0);
 for(const patch of [{button:2},{target:f.inside},{target:f.control}]){f.emit('pointerdown',patch);f.emit('pointerup',patch);f.emit('click',patch);}assert.equal(f.closed,0);
});
