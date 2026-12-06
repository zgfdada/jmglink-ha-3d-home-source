import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {Group,SpotLight,Object3D,Color} from 'three';
import * as lighting from '../apps/web/src/domain/fixture-lighting.js';
import {fixtureEmitterPosition} from '../apps/web/src/domain/fixture-mount.js';
import {normalizeBeamAngle} from '../apps/web/src/domain/light-beam-settings.js';

test('实际灯光组件批量渐变只改强度，关灯不改变渲染光源数量',()=>{
 const src=readFileSync(new URL('../apps/web/src/components/fixture-light.jsx',import.meta.url),'utf8');
 const code=transformSync(src.slice(src.indexOf('function DiscreteFixtureLight('))+'\nreturn DiscreteFixtureLight;', {loader:'jsx',jsxFactory:'React.createElement',jsxFragment:'React.Fragment'}).code;
 const frames=[],refs=[],state={level:0,balance:lighting.FIXTURE_LIGHT_BALANCE,color:new Color('#fff')};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:Symbol()};
 const component=new Function('useLayoutEffect','React','useRef','useMemo','useFrame','useThree','useFixtureLightTransition','fixtureLightProfile','fixtureLightOutput','Object3D','normalizeBeamAngle','DEFAULT_FIXTURE_BEAM_ANGLE','fixtureEmitterPosition',code)(()=>{},React,()=>{const r={current:null};refs.push(r);return r;},fn=>fn(),fn=>frames.push(fn),fn=>fn({invalidate(){}}),()=>state,lighting.fixtureLightProfile,lighting.fixtureLightOutput,Object3D,normalizeBeamAngle,lighting.DEFAULT_FIXTURE_BEAM_ANGLE,fixtureEmitterPosition);
 component({variant:'downlight'});const root=new Group(),lamp=new SpotLight();root.add(lamp);refs[0].current=root;refs[1].current=[lamp];
 for(const level of [0,.001,.1,1,.4,0]){state.level=level;frames.forEach(fn=>fn());let count=0;root.traverseVisible(n=>{if(n.isLight)count++;});assert.equal(count,1,'level '+level);assert.equal(lamp.intensity,lighting.fixtureLightOutput(level,'downlight').intensity);}
});

test('阴影采样槽数量保持固定，优先保留原有已开灯分配',()=>{
 assert.equal(typeof lighting.selectStableFixtureShadows,'function');
 const all=Array.from({length:12},(_,i)=>({id:String(i),variant:'downlight',roomId:String(i%3)}));
 for(let n=0;n<=12;n++){
  const active=all.slice(0,n),stable=lighting.selectStableFixtureShadows(all,active,16,2),previous=lighting.selectFixtureShadows(active,16,2);
  assert.equal(stable.size,8);for(const id of previous)assert.ok(stable.has(id));
 }
 assert.equal(lighting.selectStableFixtureShadows(all,all,8,2).size,0);
});

test('实际逐帧阴影分配保持槽数，关灯不重复绘制阴影，重开恢复更新',()=>{
 const src=readFileSync(new URL('../apps/web/src/components/scene-lighting-effects.jsx',import.meta.url),'utf8');
 const begin=src.indexOf('useFrame(()=>{'),end=src.indexOf('},.5);',begin);
 const scene=new Group(),gl={shadowMap:{enabled:true},capabilities:{maxTextures:16}};
 const lamps=Array.from({length:12},(_,i)=>{const l=new SpotLight();l.intensity=0;l.userData={fixtureLight:true,fixtureVariant:'downlight',roomId:String(i%3)};scene.add(l);return l;});
 const tick=new Function('scene','gl','selectStableFixtureShadows','selectFixtureLightPool','lightPoolCapacity','shadowsStarted',src.slice(begin+'useFrame(()=>{'.length,end));
 const capacity={current:new Map()},started={current:false};
 for(const count of [0,1,6,12,5,0,12]){
  lamps.forEach((l,i)=>{l.intensity=i<count?1:0;});tick(scene,gl,lighting.selectStableFixtureShadows,lighting.selectFixtureLightPool,capacity,started);
  assert.equal(lamps.filter(l=>l.castShadow).length,started.current?8:0);
  lamps.forEach(l=>{assert.equal(l.shadow.autoUpdate,l.intensity>0);if(!l.intensity)assert.equal(l.shadow.needsUpdate,false);});
 }
});

test('55盏灯仅预留16个槽；批量开关不改变容量且不漏掉任意已开灯',()=>{
 const capacity=new Map();
 for(const count of [0,12,0,9,17,0,55,0]){
  const lights=Array.from({length:55},(_,i)=>({id:String(i),variant:'downlight',active:i>=55-count}));
  const selected=lighting.selectFixtureLightPool(lights,capacity);
  assert.equal(selected.size,capacity.get('spot'));
  if(count>0&&count<=12&&capacity.get('spot')<=16)assert.equal(selected.size,16);
  for(const light of lights.filter(l=>l.active))assert.ok(selected.has(light.id));
 }
 assert.equal(capacity.get('spot'),55);
});

