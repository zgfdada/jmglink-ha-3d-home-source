import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {neutralSceneLighting} from '../apps/web/src/domain/neutral-scene-lighting.js';

const paletteSource=readFileSync(new URL('../apps/web/src/components/palette-upgrade.jsx',import.meta.url),'utf8');
function readPalette({base,saved={},choice,port='8101'}={}) {
 const body=paletteSource.slice(paletteSource.indexOf('export function readUpgradePalette'),paletteSource.indexOf('export function PaletteUpgrade')).replace('export ','');
 return JSON.parse(JSON.stringify(vm.runInNewContext(`${body};readUpgradePalette()`,{
  readHomePreference:(key,fallback)=>({sceneStyleOverrides:saved,surfacePaletteUpgradeV1:choice}[key]??fallback),
  localStorage:{getItem:()=>base},window:{location:{port}},
 })));
}
test('保留颜色不再保留卡通、奶油或玻璃的渲染模式，也不重写已有颜色',()=>{
 for(const base of ['cartoon','cream','glass','original']) {
  const saved={base,wall:'#f1e2d3',floor:'#abcDEF',background:'#112233',furniture:'#554433',unknown:'#ffffff'};
  const result=readPalette({base,saved,choice:'keep'});
  assert.equal(result.visualStyle,'original',base);
  assert.deepEqual(result.colors,{wall:saved.wall,floor:saved.floor,background:saved.background,furniture:saved.furniture});
  assert.equal(result.pending,false);
 }
});
test('首次升级和使用原色选择保留原有提示与颜色选择语义',()=>{
 assert.equal(readPalette({base:'cartoon'}).pending,true);
 assert.equal(readPalette({base:'cartoon'}).visualStyle,'original');
 assert.deepEqual(readPalette({base:'cream',saved:{floor:'#f1e2d3'},choice:'original'}).colors,{});
 assert.equal(readPalette({port:'18756'}).pending,false);
 assert.deepEqual(readPalette({saved:{wall:'bad',floor:'#fff'},choice:'keep'}).colors,{});
});

const sceneSource=readFileSync(new URL('../apps/web/src/app/scene.js',import.meta.url),'utf8');
function lighting(original,mode='overview',style='glass',presentation=true) {
 const start=sceneSource.indexOf('const sceneLighting = [')+'const sceneLighting = '.length;
 const array=sceneSource.slice(start,sceneSource.indexOf('\n  ];',start)+4);
 return vm.runInNewContext(`(${array})`,{
  t:{jsx:(type,props)=>({type,props})},homeSky:null,HomeSkyTracks:null,M:{distance:10},
  original,u:presentation,v:style==='cartoon',P:style==='cream',I:true,w:mode,W:true,ee:true,
  neutralLighting:!presentation||original ? neutralSceneLighting(1):null,
  S:1,B:1,F:1,ambientScale:1,directScale:1,T:{glow:'#ffd08a'},
  lightSettings:{enabled:true},attachSun:()=>{},sunLight:{},sunPosition:[8,14,9],sunTarget:{},
  moonActive:false,solarActive:false,solar:{aboveHorizon:true},moon:{intensity:.1},
  celestialIntensity:(base)=>base,R:{shadows:true,shadowMapSize:[512,512]},
  SUN_SHADOW_PROPS:{'shadow-camera-near':.1,'shadow-camera-far':100},
  normalizeShadowIntensity:()=>1,shadowIntensity:1,CelestialShadowProbe:()=>{},onCelestialMemory:()=>{},
 }).filter(Boolean);
}
test('原色关闭场景装饰补光，保留日月主光和中性环境光',()=>{
 for(const mode of ['overview','lighting','shade','environment']){
  const lights=lighting(true,mode);
  assert.equal(lights.filter(x=>x.type==='pointLight').length,0,mode);
  assert.equal(lights.filter(x=>x.type==='directionalLight').length,1,mode);
  assert.equal(lights.find(x=>x.type==='ambientLight').props.color,'#ffffff');
  assert.equal(lights.find(x=>x.type==='directionalLight').props.castShadow,true);
 }
 assert.equal(lighting(true,'security').filter(x=>x.type==='pointLight').length,1,'保留安防提示');
 assert.ok(lighting(false,'lighting').filter(x=>x.type==='pointLight').length>0,'旧模式对比仍可复现');
});
test('实际场景灯光数组的主页与编辑页使用同一基础光照',()=>{
 const home=lighting(true),editor=lighting(false,'overview','glass',false);
 for(const type of ['ambientLight','hemisphereLight','directionalLight']){
  const a=home.find(x=>x.type===type).props,b=editor.find(x=>x.type===type).props;
  if(type==='hemisphereLight')assert.deepEqual(JSON.parse(JSON.stringify(a.args)),JSON.parse(JSON.stringify(b.args)));
  else assert.equal(a.intensity,b.intensity,type);
 }
});
