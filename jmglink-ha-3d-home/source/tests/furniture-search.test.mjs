import test from 'node:test';
import assert from 'node:assert/strict';
import {furnitureCatalog, searchFurniture} from '../apps/web/src/domain/furniture-search.js';

const models = [
  {id:'custom-sofa',name:'双人沙发',tags:['客厅','现代'],dimensions:{width:2,depth:1}},
  {id:'wood',name:'橡木储物',description:'卧室柜子',tags:['原木'],dimensions:{width:1,depth:.5}},
];
const catalog = furnitureCatalog(['sofa','cabinet'], {
  sofa:{label:'沙发',width:2.2,depth:.9},cabinet:{label:'柜体',width:1.6,depth:.6},
},models);
test('内置与自定义家具在同一搜索结果中，选中键保持兼容',()=>{
  assert.deepEqual(searchFurniture(catalog,'沙发').map(e=>e.key),['sofa','model:custom-sofa']);
  assert.deepEqual(searchFurniture(catalog,'柜子').map(e=>e.key),['cabinet','model:wood']);
  assert.equal(searchFurniture(catalog,'').length,4);
  assert.equal(catalog[2].model,models[0]);
});
test('匹配名称、标签、说明和英文别名，多个关键词联合筛选',()=>{
  assert.deepEqual(searchFurniture(catalog,'客厅 现代').map(e=>e.key),['model:custom-sofa']);
  assert.deepEqual(searchFurniture(catalog,' ＳＯＦＡ ').map(e=>e.key),['sofa']);
  assert.equal(searchFurniture(catalog,'不存在').length,0);
  assert.equal(searchFurniture(catalog,'原木')[0].model,models[1]);
});
