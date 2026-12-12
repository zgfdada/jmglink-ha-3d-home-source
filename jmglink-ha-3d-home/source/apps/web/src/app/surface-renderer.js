import {surfaceTexturePreference, multiplyTextureColor} from "../../../../packages/schema/src/texture-preferences.js";
import * as THREE from "three";
import {a as React} from "../vendor/react.js";
import {surfacePatternTile} from "../domain/surface-patterns.js";
import {surfaceTopology,splitSurfaceGeometry,faceNames} from "../domain/surface-geometry.js";
import {observeTextureImage, useEditorTextureLibrary} from "../domain/editor-textures.js";

const physical = {
  lacquer:[.24,0,1], paint:[.85,0,1], wood:[.65,0,1], stone:[.26,0,1], cloth:[.97,0,1], metal:[.27,.88,1],
  glass:[.1,0,.3], ceramic:[.36,0,1], terrazzo:[.48,0,1], selfLeveling:[.34,0,1]
};
const objectNames={room:"地面",wall:"墙体",opening:"门窗",fixture:"灯具",furniture:"家具",device:"设备"};
export function surfaceOwner(kind,item,label) {
  return {kind,objectId:item.id,material:item.floorFinish?.material,objectLabel:item.name || label || item.entityId || objectNames[kind]+" "+item.id};
}

function paintedMaterial(source,finish,geometry,side,invalidate,tint) {
  let material;
  if (physical[finish.material] && !source.isMeshStandardMaterial) {
    material=new THREE.MeshStandardMaterial();
    for(const key of ["color","map","alphaMap","alphaTest","emissive","emissiveMap","emissiveIntensity","vertexColors",
      "side","transparent","opacity","depthWrite","depthTest","polygonOffset","polygonOffsetFactor","polygonOffsetUnits","fog","visible"]) {
      if (!(key in source) || !(key in material)) continue;
      if(material[key]?.isColor) material[key].copy(source[key]); else material[key]=source[key];
    }
  } else material=source.clone();
  const preset=physical[finish.material];
  if(preset) {
    const [roughness,metalness,opacity]=preset;
    Object.assign(material,{roughness,metalness,opacity,transparent:opacity<1,depthWrite:opacity===1});
  }
  const customColor=/^#[a-f0-9]{6}$/i.test(finish.color || "");
  let privateMap, unsubscribe;
  function setMap(image,widthM=1,heightM=1) {
    privateMap?.dispose();
    privateMap=new THREE.Texture(image);
    privateMap.colorSpace=THREE.SRGBColorSpace;
    privateMap.wrapS=privateMap.wrapT=THREE.RepeatWrapping;
    const dims=geometry.parameters;
    if(dims?.width && dims?.height && dims?.depth) {
      const extent=side<2?[dims.depth,dims.height]:side<4?[dims.width,dims.depth]:[dims.width,dims.height];
      privateMap.repeat.set(extent[0]/widthM,extent[1]/heightM);
    } else if(geometry.type==="ShapeGeometry" || geometry.type==="ExtrudeGeometry") {
      privateMap.repeat.set(1/widthM,1/heightM);
    }
    privateMap.needsUpdate=true;
    material.map=privateMap;
    material.color?.set(multiplyTextureColor(customColor?finish.color:"#ffffff",tint));
    material.needsUpdate=true;
    invalidate();
  }
  let neutralize=customColor;
  if(finish.texture==="none") material.map=null;
  else if(finish.texture?.startsWith("tex-")) {
    unsubscribe=observeTextureImage(finish.texture,image=>setMap(image));
  } else if(finish.texture?.includes("/")) {
    const [family,style]=finish.texture.split("/");
    const tile=surfacePatternTile(family,style);
    if(tile) {
      neutralize=customColor && !tile.tintCanvas;
      setMap(customColor && tile.tintCanvas || tile.canvas,tile.widthM,tile.heightM);
    }
  }
  if(customColor) material.color?.set(multiplyTextureColor(finish.color,tint));
  // Apply the tint to the source texture's luminance, including compressed GPU
  // textures which cannot be read by Canvas. Preserve alpha, UV and other maps.
  if(neutralize) {
    const previous=material.onBeforeCompile;
    material.onBeforeCompile=function(shader,renderer) {
      previous.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>", [
        "vec3 surfaceNativeTint = diffuseColor.rgb;",
        "#include <map_fragment>",
        "#ifdef USE_MAP",
        "diffuseColor.rgb = surfaceNativeTint * dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));",
        "#endif"
      ].join("\n"));
    };
    material.customProgramCacheKey=()=>"surface-source-tint";
  }
  return {material,dispose(){unsubscribe?.();privateMap?.dispose();material.dispose();}};
}

const sampledColors=new WeakMap();
function sourceColor(material) {
  const image=material.map?.image;
  if(!image || typeof document==="undefined") return "#"+material.color.getHexString();
  if(!sampledColors.has(image)) {
    try {
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=1;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(image,0,0,1,1);
      const pixel=ctx.getImageData(0,0,1,1).data;
      sampledColors.set(image,new THREE.Color((pixel[0]<<16)|(pixel[1]<<8)|pixel[2]));
    } catch {sampledColors.set(image,null);}
  }
  const color=sampledColors.get(image);
  return "#"+(color?color.clone().multiply(material.color):material.color).getHexString();
}

const encode=encodeURIComponent;
function skip(node) {
  const data=node.userData || {};
  return data.sceneVisualEffect || data.partMotionOverlay || data.runtimeGlow || data.editorMoveHandle || data.editorWallResizeHandle;
}
function baseMaterial(original,index) {return Array.isArray(original)?original[index]:original;}
function restore(mesh,state) {
  if(mesh.geometry===state.geometry) mesh.geometry=state.source;
  if(mesh.material===state.materials) mesh.material=state.original;
  state.geometry.dispose();
  state.paints.forEach(entry=>entry?.dispose());
}
export function scanSurfaceScene(runtime,project,editor,preferences = {}) {
  const finishes=project.surfaceFinishes || {};
  const edited=new Set(Object.keys(finishes).map(key=>key.split("/").slice(0,3).join("/")));
  const active=new Set(), hits=new Map(), faces=[];
  function meshFaces(mesh,owner,partId,partLabel,prefix) {
    let state=runtime.states.get(mesh);
    if(state && (mesh.geometry!==state.geometry || mesh.material!==state.materials)) {
      restore(mesh,state); runtime.states.delete(mesh); state=null;
    }
    const source=state?.source ?? mesh.geometry;
    const original=state?.original ?? mesh.material;
    if(!source?.attributes.position || !original) return;
    const topology=surfaceTopology(source,Array.isArray(original));
    const descriptors=topology.slots.map(({id,side,materialIndex})=>{
      const material=baseMaterial(original,materialIndex);
      if(!material?.color) return null;
      const key=prefix+"/"+encode(partId)+"/"+id;
      const faceLabel=owner.kind==="room" ? "地板表面" : faceNames[side];
      return {...owner,key,partId,partLabel,faceId:id,faceLabel:faceLabel+(Array.isArray(original)?" · "+(material.name || ("材质 "+(materialIndex+1))):""),
        modelMap:editor && material.map?.userData?.ha3dBaseImage ? material.map : undefined,
        color:editor?sourceColor(material):null,material:owner.material ?? (material.metalness>.65?"metal":material.transparent && material.opacity<.45 && owner.kind!=="wall"?"glass":"paint"),hasTexture:!!material.map};
    });
    const overrides=descriptors.map(face=>face && finishes[face.key]);
    if(overrides.some(Boolean)) {
      if(!state) {
        const geometry=splitSurfaceGeometry(source,topology);
        const materials=topology.slots.map(slot=>baseMaterial(original,slot.materialIndex));
        state={source,original,geometry,materials,paints:[],signatures:[]};
        mesh.geometry=geometry; mesh.material=materials;
        runtime.states.set(mesh,state);
      }
      active.add(mesh);
      overrides.forEach((finish,i)=>{
        const slot=topology.slots[i], material=baseMaterial(original,slot.materialIndex);
        const tint=surfaceTexturePreference(finish,preferences)?.tint;
        const signature=finish?JSON.stringify([tint,finish.material,finish.color,finish.texture,material.map?.uuid,material.color?.getHex()]):"";
        if(state.signatures[i]===signature) return;
        state.signatures[i]=signature;
        state.paints[i]?.dispose();
        const entry=finish?paintedMaterial(material,finish,source,slot.side,runtime.invalidate,tint):null;
        state.paints[i]=entry;
        state.materials[i]=entry?.material || material;
      });
    } else if(state) {
      restore(mesh,state); runtime.states.delete(mesh); state=null;
    }
    if(editor) {
      hits.set(mesh,{descriptors,topology,split:!!state});
      for(const face of descriptors) if(face) faces.push(face);
    }
  }
  function visit(node,floorId) {
    if(skip(node)) return;
    floorId=node.userData?.surfaceFloorId ?? floorId;
    const owner=node.userData?.surfaceOwner;
    if(owner && floorId) {
      const prefix=[floorId,owner.kind,owner.objectId].map(encode).join("/");
      if(!editor && !edited.has(prefix)) return;
      const named=new Map();
      let count=0;
      function part(child,path) {
        if(skip(child)) return;
        if(child.name) path=path.concat(child.name);
        if(child.isMesh && child.geometry && !child.isInstancedMesh && !child.material?.isShaderMaterial) {
          const label=path.join(" / ");
          const index=named.get(label) || 0;
          named.set(label,index+1);
          const id=label?("node:"+label+"#"+index):("mesh:"+index);
          count++;
          meshFaces(child,{...owner,floorId},id,label?(label+(index?" "+(index+1):"")):(owner.kind==="room"?"地板":owner.kind==="wall"?"墙身":"部件 "+count),prefix);
        }
        for(const next of child.children) part(next,path);
      }
      part(node,[]);
      return;
    }
    for(const child of node.children) visit(child,floorId);
  }
  if(editor || edited.size) visit(runtime.scene,null);
  for(const [mesh,state] of runtime.states) if(!active.has(mesh)) {
    restore(mesh,state); runtime.states.delete(mesh);
  }
  runtime.hits=hits;runtime.faces=faces;
  if(editor) {
    const signature=JSON.stringify(faces.map(f=>[f.key,f.objectLabel,f.partLabel,f.color,f.material,f.hasTexture,f.modelMap?.uuid]));
    if(runtime.signature!==signature) {runtime.signature=signature;editor.onFaces?.(faces);}
  } else runtime.signature=null;
}

export function pickSurfaceFace(runtime,event) {
  if(!runtime) return;
  const rect=runtime.canvas.getBoundingClientRect();
  if(!rect.width || !rect.height) return;
  const pointer=new THREE.Vector2(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
  const ray=new THREE.Raycaster();
  ray.setFromCamera(pointer,runtime.camera);
  for(const hit of ray.intersectObjects([...runtime.hits.keys()],false)) {
    let visible=true;
    for(let p=hit.object;p;p=p.parent) if(!p.visible) {visible=false;break;}
    if(!visible) continue;
    const {descriptors,topology,split}=runtime.hits.get(hit.object);
    const slot=split?hit.face.materialIndex:topology.triangles[hit.faceIndex];
    const mat=baseMaterial(hit.object.material,hit.face.materialIndex);
    if(mat?.visible===false || mat?.transparent && mat.opacity<=0.001) continue;
    if(descriptors[slot]) return descriptors[slot];
  }
}
export function SurfaceFinishBridge({project,editor,useThree,useFrame}) {
  const {preferences}=useEditorTextureLibrary();
  const {scene,gl,camera,invalidate}=useThree();
  const runtime=React.useMemo(()=>({scene,canvas:gl.domElement,camera,invalidate,states:new Map(),hits:new Map(),faces:[]}),[scene,gl]);
  runtime.camera=camera;runtime.editor=editor;runtime.invalidate=invalidate;
  React.useLayoutEffect(()=>{
    return ()=>{
      for(const [mesh,state] of runtime.states) restore(mesh,state);
      runtime.states.clear();
    };
  },[runtime,scene]);
  const finishes=project.surfaceFinishes;
  const active=!!editor || !!finishes && Object.keys(finishes).length>0;
  React.useLayoutEffect(()=>{runtime.lastTime=undefined;invalidate();},[project,preferences,!!editor,invalidate,runtime]);
  React.useLayoutEffect(()=>{runtime.signature=null;},[!!editor,runtime]);
  useFrame(({clock},delta)=>{
    if(!active && !runtime.states.size) {runtime.signature=null;return;}
    const now=clock.elapsedTime;
    // On-demand renders after async model loads must scan even if the preceding
    // frame was recent. During continuous animation cap inventory scans at 4 Hz.
    if(runtime.lastTime!==undefined && now-runtime.lastTime<.25 && delta<.045) {
      if(!runtime.trailing) runtime.trailing=setTimeout(()=>{runtime.trailing=null;runtime.lastTime=undefined;invalidate();},260);
      return;
    }
    runtime.lastTime=now;scanSurfaceScene(runtime,project,editor,preferences);
  });
  React.useEffect(()=>()=>clearTimeout(runtime.trailing),[runtime]);
  React.useEffect(()=>{
    if(!editor) return;
    const canvas=runtime.canvas;
    let start;
    function down(event){start=event.isPrimary!==false && event.button===0 ? {x:event.clientX,y:event.clientY,id:event.pointerId}:null;}
    function move(event){if(start && Math.hypot(event.clientX-start.x,event.clientY-start.y)>5) start=null;}
    function up(event){
      move(event);
      if(!start || start.id!==event.pointerId) return;
      start=null;
      const face=pickSurfaceFace(runtime,event);
      if(face) runtime.editor?.onPick?.(face);
    }
    function cancel(){start=null;}
    function click(event){event.stopImmediatePropagation();}
    canvas.addEventListener("pointerdown",down,true);canvas.addEventListener("pointermove",move,true);
    canvas.addEventListener("pointerup",up,true);canvas.addEventListener("pointercancel",cancel,true);
    canvas.addEventListener("click",click,true);
    return ()=>{
      canvas.removeEventListener("pointerdown",down,true);canvas.removeEventListener("pointermove",move,true);
      canvas.removeEventListener("pointerup",up,true);canvas.removeEventListener("pointercancel",cancel,true);
      canvas.removeEventListener("click",click,true);
    };
  },[!!editor,runtime,scene]);
  return null;
}
