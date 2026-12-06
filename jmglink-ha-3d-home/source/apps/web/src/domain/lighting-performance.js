// Only cache shared lighting data. Object transforms, materials and texture
// samplers must retain Three's normal upload path (texture units are per draw).
const STATIC = new Set(['physicalWalls','physicalWallHeights','physicalWallNodeBounds','physicalWallNodeRanges']);
const PER_VIEW = new Set(['ambientLightColor','lightProbe','directionalLights','directionalLightShadows','spotLights','spotLightShadows','pointLights','pointLightShadows','hemisphereLights','rectAreaLights','directionalShadowMatrix','spotLightMatrix','pointShadowMatrix']);
export function createLightingUniformCache(renderer){
 let seen=new WeakSet();const restores=[];
 let camera,scene,view=0,installed=false;
 const renderDirect=renderer.renderBufferDirect;
 function direct(nextCamera,nextScene,...args){
  if(camera!==nextCamera||scene!==nextScene){camera=nextCamera;scene=nextScene;view++;}
  return renderDirect.call(this,nextCamera,nextScene,...args);
 }
 return {
  refresh(){
   if(!installed){if(renderDirect)renderer.renderBufferDirect=direct;installed=true;}
   for(const program of renderer.info.programs||[]){
    if(seen.has(program)||program.isReady?.()===false)continue;
    seen.add(program);
    for(const [name,uniform]of Object.entries(program.getUniforms().map)){
     if(!STATIC.has(name)&&!PER_VIEW.has(name))continue;
     const original=uniform.setValue;let previous,frame=-1,previousView=-1,hasValue=false;
     function upload(gl,value,...args){
      const currentFrame=renderer.info.render?.frame;
      // Wall arrays are immutable snapshots; edits/floor changes replace them.
      const sameScope=STATIC.has(name)||(Number.isFinite(currentFrame)&&frame===currentFrame&&previousView===view);
      if(hasValue&&previous===value&&sameScope)return;
      original.call(this,gl,value,...args);
      hasValue=true;previous=value;frame=currentFrame;previousView=view;
     }
     uniform.setValue=upload;restores.push(()=>{if(uniform.setValue===upload)uniform.setValue=original;});
    }
   }
  },
  dispose(){for(const restore of restores)restore();restores.length=0;seen=new WeakSet();installed=false;if(renderer.renderBufferDirect===direct)renderer.renderBufferDirect=renderDirect;},
 };
}

// Poll readiness without reading locations/uniforms, which would synchronously
// wait for the GPU driver. Keep rendering the previous layout while it compiles.
export function createLightingWarmup(renderer){
 const ready=new Set();let pending=null;
 const supported=!!renderer.extensions?.has('KHR_parallel_shader_compile');
 return {
  prepare(key,compile){
   if(!supported||ready.has(key))return true;
   if(pending){
    if(pending.programs.some(program=>!program.isReady()))return false;
    ready.add(pending.key);pending=null;
    if(ready.has(key))return true;
   }
   compile();
   pending={key,programs:(renderer.info.programs||[]).filter(program=>program.isReady&&!program.isReady())};
   if(pending.programs.length===0){ready.add(key);pending=null;return true;}
   return false;
  },
 };
}

// Render one baseline frame first, then use the renderer's actual program keys
// to avoid preparing the same shader for thousands of equivalent materials.
// The objects remain in their real hierarchy; this is only a traversal view.
export function lightingCompileView(scene,renderer){
 const nodes=[],seen=new Set();
 scene.traverseVisible(node=>{
  if(!(node.isMesh||node.isPoints||node.isLine||node.isSprite)||!node.material)return;
  let include=false;
  for(const material of Array.isArray(node.material)?node.material:[node.material]){
   const key=renderer.properties.get(material).currentProgram?.cacheKey;
   if(key===undefined){include=true;continue;}
   if(!seen.has(key)){seen.add(key);include=true;}
  }
  if(include)nodes.push(node);
 });
 return {traverse:visit=>nodes.forEach(visit),traverseVisible(){}};
}
