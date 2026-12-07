import {ceilingShaderDeclarations} from './ceiling-light-occlusion.js';
// Uniform wall visibility is evaluated before the BRDF: both diffuse and specular
// contributions vanish together. It does not depend on receiveShadow or quality.
export function physicalLightShader(shader,uniforms,count,lightingChunk,suppressLocalHighlights=false){
 Object.assign(shader.uniforms,uniforms);
 shader.uniforms.physicalWallCount={value:count};
 const nodeCount=uniforms.physicalWallNodeBounds?.value?.length??0;
 const declarations=`

 uniform int physicalWallCount;
 uniform mat4 physicalViewToFloor;
 ${ceilingShaderDeclarations(uniforms)}
 uniform vec4 physicalWalls[${Math.max(1,count)}];
 uniform vec2 physicalWallHeights[${Math.max(1,count)}];
 ${nodeCount?`uniform int physicalWallNodeCount;
 uniform vec4 physicalWallNodeBounds[${nodeCount}];
 uniform vec4 physicalWallNodeRanges[${nodeCount}];
 bool physicalBoundsHit(vec2 source,vec2 point,vec4 bounds){
  bounds.xy-=vec2(0.000001);bounds.zw+=vec2(0.000001);
  if(any(lessThan(max(source,point),bounds.xy))||any(greaterThan(min(source,point),bounds.zw)))return false;
  vec2 ray=point-source;
  vec2 safeRay=vec2(abs(ray.x)<0.00000001?0.00000001:ray.x,abs(ray.y)<0.00000001?0.00000001:ray.y);
  vec2 a=(bounds.xy-source)/safeRay,b=(bounds.zw-source)/safeRay;
  vec2 nearT=min(a,b),farT=max(a,b);
  return max(0.,max(nearT.x,nearT.y))<=min(1.,min(farT.x,farT.y));
 }`:''}
 bool physicalWallBlocks(int wi,vec3 source,vec3 point){
  vec2 ray=point.xz-source.xz;
  float epsilon=0.0001/max(length(point-source),0.001);
   vec4 wall=physicalWalls[wi];
   if(max(source.x,point.x)<min(wall.x,wall.z)||min(source.x,point.x)>max(wall.x,wall.z)||max(source.z,point.z)<min(wall.y,wall.w)||min(source.z,point.z)>max(wall.y,wall.w))return false;
   vec2 edge=wall.zw-wall.xy;
   float den=ray.x*edge.y-ray.y*edge.x;
   if(abs(den)<0.0000001)return false;
   vec2 q=wall.xy-source.xz;
   float t=(q.x*edge.y-q.y*edge.x)/den;
   float u=(q.x*ray.y-q.y*ray.x)/den;
   float y=mix(source.y,point.y,t);
   return t>epsilon&&t<1.-epsilon&&u>=0.&&u<=1.&&y>=physicalWallHeights[wi].x&&y<=physicalWallHeights[wi].y;
 }
 float physicalWallVisibility(vec3 sourceView,vec3 pointView){
  vec3 source=(physicalViewToFloor*vec4(sourceView,1.)).xyz;
  vec3 point=(physicalViewToFloor*vec4(pointView,1.)).xyz;
  ${nodeCount?`int nodeIndex=0;
  for(int step=0;step<physicalWallNodeCount;step++){
   if(nodeIndex>=physicalWallNodeCount)break;
   vec4 range=physicalWallNodeRanges[nodeIndex];
   if(!physicalBoundsHit(source.xz,point.xz,physicalWallNodeBounds[nodeIndex])){nodeIndex=int(range.z);continue;}
   if(range.y==0.){nodeIndex++;continue;}
   for(int j=0;j<4;j++){
    if(j>=int(range.y))break;
    if(physicalWallBlocks(int(range.x)+j,source,point))return 0.;
   }
   nodeIndex=int(range.z);
  }`:`for(int wi=0;wi<physicalWallCount;wi++){
   if(physicalWallBlocks(wi,source,point))return 0.;
  }`}
  return 1.;
 }
 `;
 let chunk=lightingChunk;
 if(uniforms.physicalCeilingEdges?.value.length){
  const call='getDirectionalLightInfo( directionalLight, directLight );';
  if(!chunk.includes(call))throw new Error('Renderer directional lighting chunk changed');
  // A roof alone shades the upper cabinet while low rays still enter through
  // walls below its edge. Apply the same opening-aware wall visibility to sun
  // and moon. Skip the BVH when the roof already removed the direct light.
  chunk=chunk.replace(call,call+`
 directLight.color*=physicalCeilingVisibility(directLight.direction,geometryPosition);
 if(physicalCeilingEnabled && any(notEqual(directLight.color,vec3(0.))))
  directLight.color*=physicalWallVisibility(geometryPosition+directLight.direction*1000.,geometryPosition);`);
 }
 for(const [method,light] of [['getPointLightInfo','pointLight'],['getSpotLightInfo','spotLight']]){
  const call=`${method}( ${light}, geometryPosition, directLight );`;
  if(!chunk.includes(call))throw new Error('Renderer lighting chunk changed: '+method);
  chunk=chunk.replace(call,`${call}\n if(directLight.visible) directLight.color*=physicalWallVisibility(${light}.position,geometryPosition);`);
 }
 // Only shadow/map samplers require constant indices. Ordinary fixture arrays
 // can use one loop body even when a whole floor of identical lamps turns on.
 for(const [kind,variable,method] of [['POINT','pointLight','getPointLightInfo'],['SPOT','spotLight','getSpotLightInfo']]){
  const limit='NUM_'+kind+'_LIGHTS';
  const loop=chunk.indexOf('i < '+limit+';');
  if(loop<0)continue;
  const start=chunk.lastIndexOf('#pragma unroll_loop_start',loop);
  const end=chunk.indexOf('#pragma unroll_loop_end',loop)+'#pragma unroll_loop_end'.length;
  let original=chunk.slice(start,end);
  const direct=original.match(/RE_Direct\([^;]+;/)?.[0];
  if(!direct)continue;
  // Shadowed/map loops still need constant sampler indices. Guard the whole
  // body inside the unrolled loop, without a continue outside a real loop.
  const assignment=new RegExp(`(${variable} = ${variable}s\\[ i \\];)`);
  original=original.replace(assignment,`$1\n if(any(notEqual(${variable}.color,vec3(0.0)))) {`)
   .replace(/}\s*#pragma unroll_loop_end/,'}\n }\n #pragma unroll_loop_end');
  const shadowLimit='NUM_'+kind+'_LIGHT_SHADOWS';
  const condition=kind==='SPOT'?'NUM_SPOT_LIGHT_MAPS == 0':'1';
  // Only sampler access is unrolled. Never replicate the wall BVH or BRDF
  // in each shadow slot: driver inlining otherwise makes compilation huge.
  const colors='physical'+kind+'ShadowColors';
  const shadowed=original.replace('i < '+limit+';','i < '+shadowLimit+';')
   .replace(`if(directLight.visible) directLight.color*=physicalWallVisibility(${variable}.position,geometryPosition);`,'')
   .replace(direct,`${colors}[i]=directLight.color;`);
  const compact=`#if ${condition}
   #if ${shadowLimit} > 0
   vec3 ${colors}[${shadowLimit}];
   ${shadowed}
   #endif
   for(int lampIndex=0;lampIndex<${limit};lampIndex++){
    ${variable}=${variable}s[lampIndex];
    if(all(equal(${variable}.color,vec3(0.0))))continue;
    ${method}( ${variable}, geometryPosition, directLight );
    #if ${shadowLimit} > 0
    if(lampIndex<${shadowLimit})directLight.color=${colors}[lampIndex];
    #endif
    if(directLight.visible){
     directLight.color*=physicalWallVisibility(${variable}.position,geometryPosition);
     ${direct}
    }
   }
   #else
   ${original}
   #endif`;
  chunk=chunk.slice(0,start)+compact+chunk.slice(end);
 }
 const areaCall='RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
 if(!chunk.includes(areaCall))throw new Error('Renderer lighting chunk changed: area light');
 chunk=chunk.replace(areaCall,`
  if(any(notEqual(rectAreaLight.color,vec3(0.0)))) {
  rectAreaLight.color *= (
   physicalWallVisibility(rectAreaLight.position - rectAreaLight.halfWidth * 0.75, geometryPosition) +
   physicalWallVisibility(rectAreaLight.position, geometryPosition) +
   physicalWallVisibility(rectAreaLight.position + rectAreaLight.halfWidth * 0.75, geometryPosition)
  ) / 3.0;
  ${areaCall}
  }
 `);
 // Toon and legacy lit materials lack the LTC area-light BRDF. Integrate
 // along the strip length and feed the resulting irradiance to their BRDF.
 chunk+=`
 #if ( NUM_RECT_AREA_LIGHTS > 0 ) && !defined( RE_Direct_RectArea ) && defined( RE_Direct )
  for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
   RectAreaLight strip = rectAreaLights[ i ];
   if(any(notEqual(strip.color,vec3(0.0)))) {
   float halfLength = max(length(strip.halfWidth), 0.001);
   vec3 axis = strip.halfWidth / halfLength;
   vec3 toLight = strip.position - geometryPosition;
   float along = dot(toLight, axis);
   vec3 perpendicular = toLight - axis * along;
   float distanceToLine = max(length(perpendicular), 0.015);
   vec3 closest = toLight - axis * clamp(along, -halfLength, halfLength);
   directLight.direction = closest / max(length(closest), 0.015);
   float facing = max(0.0, dot(normalize(cross(strip.halfWidth, strip.halfHeight)), directLight.direction));
   float spread = atan((along + halfLength) / distanceToLine) - atan((along - halfLength) / distanceToLine);
   float visible = physicalWallVisibility(geometryPosition + closest, geometryPosition);
   directLight.color = strip.color * (2.0 * length(strip.halfHeight) * spread * facing * visible / distanceToLine);
   directLight.visible = facing > 0.0 && visible > 0.0;
   RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
   }
  }
 #endif
 `;
 if(suppressLocalHighlights)chunk=suppressFloorLocalHighlights(chunk);
 chunk=softenLocalLightOverlap(chunk);
 shader.fragmentShader=declarations+shader.fragmentShader.replace('#include <lights_fragment_begin>',chunk);
}

// Apply a soft shoulder to accumulated local diffuse illumination, not to
// individual lamps. This preserves hue and gradients while avoiding a hard
// white plateau; sunlight, environment reflections and emitters are unchanged.
export function softenLocalLightOverlap(chunk){
 let local=false;
 const body=chunk.replace(/get(Point|Spot|Directional|Sun)LightInfo\([^;]+;|directLight\.color = strip\.color[^;]+;|RE_Direct(?:_RectArea)?\([^;]+;/g,(call,kind)=>{
  if(kind){local=kind==='Point'||kind==='Spot';return call;}
  if(call.startsWith('directLight.color')){local=true;return call;}
  if(!local&&!call.startsWith('RE_Direct_RectArea'))return call;
  return `{vec3 beforeLocalDiffuse=reflectedLight.directDiffuse;${call}\nlocalFixtureDiffuse+=reflectedLight.directDiffuse-beforeLocalDiffuse;}`;
 });
 return `vec3 localFixtureDiffuse=vec3(0.0);\n${body}\n
 // Compress illumination relative to the textured albedo, so dark veins
 // retain their contrast. Leave headroom for ambient and directional light;
 // the former 2.0 HDR ceiling still washed out pale tiles in a 12-light room.
 float localAlbedo=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
 float localPeak=max(localFixtureDiffuse.r,max(localFixtureDiffuse.g,localFixtureDiffuse.b))/max(localAlbedo,0.001);
 if(localPeak>0.15){
  float excess=localPeak-0.15;
  float compressed=0.15+excess/(1.0+excess/0.35);
  reflectedLight.directDiffuse+=localFixtureDiffuse*(compressed/localPeak-1.0);
 }`;
}

// Floor-only presentation policy: keep local irradiance and wall visibility,
// but omit the sharp analytical lamp image from both base and clearcoat lobes.
// Directional sun/moon and indirect/environment reflections remain untouched.
export function suppressFloorLocalHighlights(chunk){
 let local=false;
 return chunk.replace(/get(Point|Spot|Directional|Sun)LightInfo\([^;]+;|directLight\.color = strip\.color[^;]+;|RE_Direct(?:_RectArea)?\([^;]+;/g,(call,kind)=>{
  if(kind){local=kind==='Point'||kind==='Spot';return call;}
  if(call.startsWith('directLight.color')){local=true;return call;}
  if(!local&&!call.startsWith('RE_Direct_RectArea'))return call;
  return `{
   vec3 floorSavedSpecular = reflectedLight.directSpecular;
   #ifdef USE_CLEARCOAT
    vec3 floorSavedClearcoat = clearcoatSpecularDirect;
   #endif
   ${call}
   reflectedLight.directSpecular = floorSavedSpecular;
   #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect = floorSavedClearcoat;
   #endif
  }`;
 });
}

// Use the shaded material's own base colour, including its colour texture.
export function applySurfaceColorFill(shader, strength) {
 const output = '#include <opaque_fragment>';
 if (!shader.fragmentShader.includes(output) || !shader.fragmentShader.includes('totalEmissiveRadiance')) return;
 shader.uniforms.surfaceColorFill = strength;
 shader.fragmentShader = 'uniform float surfaceColorFill;\n' + shader.fragmentShader.replace(
  output,
  'if (dot(totalEmissiveRadiance, totalEmissiveRadiance) < 0.000001) { outgoingLight += diffuseColor.rgb * surfaceColorFill; }\n' + output,
 );
}

export function bindPhysicalLightOcclusion(root,uniforms,count,lightingChunk,surfaceColorFill){
 const nodes=new Map(),materials=new Map();
 const patch=(material,eligible)=>{
  if(!material||materials.has(material)||!(material.isMeshStandardMaterial||material.isMeshPhysicalMaterial||material.isMeshPhongMaterial||material.isMeshLambertMaterial||material.isMeshToonMaterial))return;
  const fill = surfaceColorFill && eligible && !material.transparent && !material.transmission && !material.emissiveMap && !material.isMeshMatcapMaterial && (material.metalness ?? 0) < .85;
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey;
  const suppressLocalHighlights=material.userData?.suppressFloorLocalHighlights===true;
  materials.set(material,{compile,key});
  material.onBeforeCompile=function(shader,renderer){compile.call(this,shader,renderer);physicalLightShader(shader,uniforms,count,lightingChunk,suppressLocalHighlights);if(fill)applySurfaceColorFill(shader,surfaceColorFill);};
  material.customProgramCacheKey=function(){return key.call(this)+'-ceiling-walls-v2-'+(uniforms.physicalCeilingEdges?.value.length??0)+'-physical-walls-'+count+'-wall-index-'+(uniforms.physicalWallNodeBounds?.value?.length??0)+(fill?'-surface-color-fill':'')+(suppressLocalHighlights?'-floor-local-highlights-off':'');};
  material.needsUpdate=true;
 };
 const add=(node,parentEligible=false)=>{
  if(!node||nodes.has(node)||node.userData?.sceneVisualEffect)return;
  const eligible=node.userData?.surfaceColorFill ?? parentEligible;
  const before=node.onBeforeRender;
  if(node.isMesh){
   node.onBeforeRender=function(renderer,scene,camera,geometry,material,group){before.call(this,renderer,scene,camera,geometry,material,group);patch(material,eligible);};
   for(const mat of Array.isArray(node.material)?node.material:[node.material])patch(mat,eligible);
  }
  const added=e=>add(e.child,eligible),removed=e=>remove(e.child);
  nodes.set(node,{before,added,removed});node.addEventListener('childadded',added);node.addEventListener('childremoved',removed);
  for(const child of node.children)add(child,eligible);
 };
 const remove=node=>{
  if(!node)return;for(const child of node.children)remove(child);
  const old=nodes.get(node);if(!old)return;
  node.removeEventListener('childadded',old.added);node.removeEventListener('childremoved',old.removed);
  if(node.isMesh)node.onBeforeRender=old.before;
  nodes.delete(node);
 };
 add(root);
 return()=>{remove(root);for(const [material,old]of materials){material.onBeforeCompile=old.compile;material.customProgramCacheKey=old.key;material.needsUpdate=true;}materials.clear();};
}
