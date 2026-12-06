import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {Group,Object3D,SpotLight} from 'three';
import {fixtureLightProfile,DEFAULT_FIXTURE_BEAM_ANGLE} from '../apps/web/src/domain/fixture-lighting.js';
import {normalizeBeamAngle} from '../apps/web/src/domain/light-beam-settings.js';
import {ceilingFixtureOffset,fixtureEmitterPosition} from '../apps/web/src/domain/fixture-mount.js';
import {wallLightBlockers,lightPathBlocked} from '../apps/web/src/domain/light-occlusion.js';

test('实际聚光灯组件归零 Three 默认高度，发光点位于墙顶之下并被隔墙遮挡',()=>{
 const source=readFileSync(new URL('../apps/web/src/components/fixture-light.jsx',import.meta.url),'utf8');
 const fn=source.slice(source.indexOf('function DiscreteFixtureLight('));
 const code=transformSync(fn+'\nreturn DiscreteFixtureLight;', {loader:'jsx',jsxFactory:'React.createElement',jsxFragment:'React.Fragment'}).code;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:Symbol('fragment')};
 const component=new Function('useLayoutEffect','React','useRef','useMemo','useFrame','useThree','useFixtureLightTransition','fixtureLightProfile','Object3D','normalizeBeamAngle','DEFAULT_FIXTURE_BEAM_ANGLE','fixtureEmitterPosition',code)(()=>{},React,()=>({current:null}),fn=>fn(),()=>{},fn=>fn({invalidate(){}}),()=>({}),fixtureLightProfile,Object3D,normalizeBeamAngle,DEFAULT_FIXTURE_BEAM_ANGLE,fixtureEmitterPosition);
 const build=node=>{
  if(!node||typeof node!=='object')return new Group();
  const object=node.type==='spotLight'?new SpotLight():new Group();
  if(node.props.position)object.position.fromArray(node.props.position);
  for(const child of node.children.flat(Infinity))object.add(build(child));
  return object;
 };
 const blockers=wallLightBlockers({height:2.64,walls:[{id:'divider',start:[1.4,2.4],end:[1.4,6.5305],height:2.8}],openings:[]});
 for(const variant of ['ceiling','downlight','chandelier','wall']){
  const model=build(component({variant}));const mount=new Group();mount.position.set(.9,2.64+ceilingFixtureOffset('light.'+variant),4.2);mount.add(model);mount.updateMatrixWorld(true);
  let lamp;model.traverse(n=>{if(n.isSpotLight)lamp=n;});
  assert.ok(lamp,'actual component must contain a spotlight');
  const source=[lamp.matrixWorld.elements[12],lamp.matrixWorld.elements[13],lamp.matrixWorld.elements[14]];
  assert.ok(source[1]<2.64,`${variant}: actual light source ${source[1]} must remain below ceiling`);
  assert.equal(lightPathBlocked(source,[1.8,2.60,4.2],blockers),true,variant+' must not illuminate the neighbour above its wall');
 }
});

test('离散灯具的实际光源必须贴合灯面，不能悬空数厘米',async()=>{
 const {fixtureEmitterPosition}=await import('../apps/web/src/domain/fixture-mount.js');
 const expected={'light.downlight':[0,-.017,0],'light.ceiling_panel':[0,-.024,0],'light.ceiling_round':[0,-.03,0],'light.ceiling':[0,-.038,0],'light.chandelier':[0,-.542,0],'light.wall_sconce':[0,-.02,.087],'light.floor_lamp':[0,1.03,0]};
 for(const [id,p] of Object.entries(expected))assert.deepEqual(fixtureEmitterPosition(id),p,id);
});
