import {a as React} from '../vendor/react.js';
import {b as useFrame,u as useThree} from '../vendor/three.js';
import {WebGLRenderTarget,HalfFloatType,Vector2,CustomBlending,OneFactor,ZeroFactor,AddEquation} from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {Pass} from 'three/addons/postprocessing/Pass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {FIXTURE_BLOOM,selectStableFixtureShadows,selectFixtureLightPool} from '../domain/fixture-lighting.js';
import {createLightingUniformCache,createLightingWarmup,lightingCompileView} from '../domain/lighting-performance.js';
import {transparentOutputShader} from '../domain/transparent-output.js';

// The same HDR -> UnrealBloom -> Output chain as house-control. The scene pass
// also draws our existing cartoon outlines into HDR, rather than rendering twice.
class LightingScenePass extends Pass{
 constructor(scene,camera,outline){super();this.scene=scene;this.camera=camera;this.outline=outline;this.needsSwap=false;}
 render(renderer,writeBuffer,readBuffer){
  renderer.setRenderTarget(this.renderToScreen?null:readBuffer);
  if(this.outline)this.outline.render(this.scene,this.camera);
  else renderer.render(this.scene,this.camera);
 }
}
export default function SceneLightingEffects({outlineRenderer=null,quality='balanced'}){
 const {gl,scene,camera,size,viewport,invalidate}=useThree();
 const lightPoolCapacity=React.useRef(new Map());
 const shadowsStarted=React.useRef(false);
 const uniformCache=React.useMemo(()=>createLightingUniformCache(gl),[gl]);
 const preparation=React.useMemo(()=>({warmup:createLightingWarmup(gl),layout:new Map(),rendered:false}),[gl,scene,camera,quality]);
 React.useEffect(()=>()=>uniformCache.dispose(),[uniformCache]);
 const pipeline=React.useMemo(()=>{
  if(quality==='eco'||!gl.extensions.has('EXT_color_buffer_float'))return null;
  const target=new WebGLRenderTarget(4,4,{type:HalfFloatType,samples:quality==='smooth'?0:4});
  const composer=new EffectComposer(gl,target),render=new LightingScenePass(scene,camera,outlineRenderer);
  const bloom=new UnrealBloomPass(new Vector2(4,4),FIXTURE_BLOOM.strength,FIXTURE_BLOOM.radius,FIXTURE_BLOOM.threshold);
  // Large mip blurs merge neighbouring lamps into a room-wide white veil.
  // Tint masks stay zero even when UnrealBloom interpolates radius/factors.
  bloom.radius=0;
  bloom.strength=.18;
  bloom.compositeMaterial.uniforms.bloomTintColors.value.forEach((tint,index)=>tint.setScalar(index===0?1:index===1?.12:0));
  // Keep the presentation canvas transparent; bloom must not replace its alpha.
  Object.assign(bloom.blendMaterial,{blending:CustomBlending,blendEquation:AddEquation,blendSrc:OneFactor,blendDst:OneFactor,blendEquationAlpha:AddEquation,blendSrcAlpha:ZeroFactor,blendDstAlpha:OneFactor});
  const output=new OutputPass();
  output.material.fragmentShader=transparentOutputShader(output.material.fragmentShader);
  composer.addPass(render);composer.addPass(bloom);composer.addPass(output);
  return {composer,render,bloom,output};
 },[gl,scene,camera,outlineRenderer,quality]);
 React.useLayoutEffect(()=>{
  if (pipeline) {
    const pixelBudget = quality === 'high' ? 4_000_000 : 2_000_000;
    const pixelRatio = Math.min(viewport.dpr, Math.sqrt(pixelBudget / Math.max(1, size.width * size.height)));
    pipeline.composer.setPixelRatio(pixelRatio);
    pipeline.composer.setSize(size.width, size.height);
  }
  invalidate();
 },[pipeline,size.width,size.height,viewport.dpr,quality,invalidate]);
 React.useEffect(()=>()=>{
  if(pipeline){pipeline.bloom.dispose();pipeline.output.dispose();pipeline.composer.dispose();}
 },[pipeline]);
 useFrame(()=>{
  const fixtures=[],all=[],descriptors=[];let otherShadows=0;
  scene.traverse(light=>{
   if(!light.isLight)return;
   for(let parent=light.parent;parent;parent=parent.parent)if(!parent.visible)return;
   if(light.userData.fixtureLight){
    all.push(light);
    const descriptor={id:light.uuid,variant:light.userData.fixtureVariant,roomId:light.userData.roomId,active:light.intensity>0};
    descriptors.push(descriptor);if(light.intensity>0)fixtures.push(descriptor);
   }else if(light.visible&&light.castShadow)otherShadows++;
  });
  const pool=selectFixtureLightPool(descriptors,lightPoolCapacity.current);
  if(fixtures.some(light=>light.variant!=='strip'))shadowsStarted.current=true;
  const selected=shadowsStarted.current?selectStableFixtureShadows(descriptors.filter(light=>pool.has(light.id)),fixtures,gl.capabilities.maxTextures,otherShadows):new Set();
  for(const light of all){
   light.visible=pool.has(light.uuid);
   light.castShadow=gl.shadowMap.enabled&&selected.has(light.uuid);
   if(light.shadow){light.shadow.autoUpdate=light.intensity>0;if(light.intensity===0)light.shadow.needsUpdate=false;}
  }
 },.5);
 useFrame(()=>{
  const lamps=[],other=[];
  scene.traverseVisible(light=>{
   if(light.isLight&&!light.userData.fixtureLight)other.push(light);
  });
  // Dormant pool members may be invisible, so visit fixtures separately.
  scene.traverse(light=>{
   if(!light.isLight||!light.userData.fixtureLight)return;
   for(let p=light.parent;p;p=p.parent)if(!p.visible)return;
   lamps.push(light);
  });
  if(!lamps.length)return;
  const desired=new Map(lamps.map(light=>[light,{visible:light.visible,shadow:light.castShadow}]));
  const apply=layout=>{for(const light of lamps){const state=layout.get(light);light.visible=state?.visible??false;light.castShadow=state?.shadow??false;}};
  const key=layout=>{
   const counts={};const add=(light,shadow)=>{const type=light.type;counts[type]=(counts[type]||0)+1;if(shadow)counts[type+'Shadow']=(counts[type+'Shadow']||0)+1;};
   for(const light of other)add(light,light.castShadow);
   for(const [light,state]of layout)if(state.visible)add(light,state.shadow);
   return JSON.stringify(Object.entries(counts).sort());
  };
  const compile=layout=>{
   const target=gl.getRenderTarget(),face=gl.getActiveCubeFace(),level=gl.getActiveMipmapLevel();
   apply(layout);
   try{if(pipeline)gl.setRenderTarget(pipeline.composer.readBuffer);gl.compile(lightingCompileView(scene,gl),camera,scene);}
   finally{gl.setRenderTarget(target,face,level);apply(desired);}
  };
  if(!preparation.rendered){apply(preparation.layout);return;}
  if([...desired.values()].some(state=>state.visible)){
   if(preparation.warmup.prepare(key(desired),()=>compile(desired)))preparation.layout=desired;
   else{apply(preparation.layout);invalidate();}
  }else{
   preparation.layout=desired;
   // Prepare the common first room (one block of spotlights) in the background,
   // without illuminating or allocating shadows for any switched-off fixture.
   const spots=lamps.filter(light=>light.isSpotLight).slice(0,16);
   if(spots.length){
    const descriptors=spots.map(light=>({id:light.uuid,variant:light.userData.fixtureVariant,roomId:light.userData.roomId}));
    const shadows=selectStableFixtureShadows(descriptors,[],gl.capabilities.maxTextures,other.filter(light=>light.castShadow).length);
    const preview=new Map(lamps.map(light=>[light,{visible:spots.includes(light),shadow:gl.shadowMap.enabled&&shadows.has(light.uuid)}]));
    if(!preparation.warmup.prepare(key(preview),()=>compile(preview)))invalidate();
   }
  }
 },.6);
 useFrame((_,delta)=>{
  if(pipeline)pipeline.composer.render(delta);
  else if(outlineRenderer)outlineRenderer.render(scene,camera);
  else gl.render(scene,camera);
  preparation.rendered=true;
  uniformCache.refresh();
 },1);
 return null;
}
