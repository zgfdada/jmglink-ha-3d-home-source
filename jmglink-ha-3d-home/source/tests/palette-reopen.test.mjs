import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../apps/web/src/components/palette-upgrade.jsx',import.meta.url),'utf8');
const body=source.slice(source.indexOf('export function readUpgradePalette'),source.indexOf('export function PaletteUpgrade')).replace('export ','');
function read({port='8101',base=null,saved={},choice=null}={}){return JSON.parse(JSON.stringify(vm.runInNewContext(body+';readUpgradePalette()',{readHomePreference:(k,f)=>({sceneStyleOverrides:saved,surfacePaletteUpgradeV1:choice}[k]??f),localStorage:{getItem:()=>base},window:{location:{port}}})));}
test('新浏览器和不同入口不再出现过渡期配色弹窗',()=>{for(const port of ['8101','18767','']){assert.equal(read({port}).pending,false,port);assert.equal(read({port,base:'original'}).pending,false);}});
test('旧配色自动保留，旧的使用原色选择继续生效',()=>{const saved={base:'cream',wall:'#abcdef',floor:'#123456',furniture:'#223344',background:'#556677',unknown:'#ffffff'};const a=read({base:'cream',saved});assert.equal(a.pending,false);assert.equal(a.visualStyle,'original');assert.deepEqual(a.colors,{wall:'#abcdef',floor:'#123456',background:'#556677',furniture:'#223344'});assert.deepEqual(read({saved,choice:'original'}).colors,{});assert.deepEqual(read({saved,choice:'keep'}).colors,a.colors);});
test('坏数据不弹窗，不改写任何偏好',()=>{assert.equal(read({base:'bad',saved:{wall:'bad',floor:'#fff'},choice:'bad'}).pending,false);assert.deepEqual(read({saved:{wall:'bad'}}).colors,{});});
