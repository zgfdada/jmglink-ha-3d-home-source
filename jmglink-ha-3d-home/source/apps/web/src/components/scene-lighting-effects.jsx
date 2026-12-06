import {a as React} from '../vendor/react.js';
import {b as useFrame,u as useThree} from '../vendor/three.js';
import {WebGLRenderTarget,HalfFloatType,Vector2,CustomBlending,OneFactor,ZeroFactor,AddEquation} from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {Pass} from 'three/addons/postprocessing/Pass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {FIXTURE_BLOOM,selectStableFixtureShadows,selectFixtureLightPool} from '../domain/fixture-lighting.js';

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
 useFrame((_,delta)=>{
  if(pipeline)pipeline.composer.render(delta);
  else if(outlineRenderer)outlineRenderer.render(scene,camera);
  else gl.render(scene,camera);
 },1);
 return null;
}
