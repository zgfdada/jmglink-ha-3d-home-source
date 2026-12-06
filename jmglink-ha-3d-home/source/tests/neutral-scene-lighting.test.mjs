import test from 'node:test';
import assert from 'node:assert/strict';
import {neutralSceneLighting} from '../apps/web/src/domain/neutral-scene-lighting.js';
test('主页原色和编辑页使用相同的中性照明基准，不依赖主题或房间开灯状态',()=>{
 const editor=neutralSceneLighting(),homeDay=neutralSceneLighting(1);
 assert.deepEqual(homeDay,editor);
 assert.equal(homeDay.ambientIntensity,.76);assert.equal(homeDay.hemisphereIntensity,1.2);assert.equal(homeDay.sunIntensity,1.8);
 assert.equal(homeDay.ambientColor,'#ffffff');assert.deepEqual(homeDay.hemisphereColors,['#ffffff','#aaaaaa']);
});
test('昼夜缩放连续变化，不借修改地砖颜色或自发光提亮',()=>{
 const night=neutralSceneLighting(0),dawn=neutralSceneLighting(.35),day=neutralSceneLighting(1);
 for(const key of ['ambientIntensity','hemisphereIntensity','sunIntensity'])assert.ok(night[key]<dawn[key]&&dawn[key]<day[key]);
 assert.deepEqual(neutralSceneLighting(-1),night);assert.deepEqual(neutralSceneLighting(3),day);assert.deepEqual(neutralSceneLighting(NaN),day);
 assert.equal('floorColor' in day,false);assert.equal('emissive' in day,false);
});
