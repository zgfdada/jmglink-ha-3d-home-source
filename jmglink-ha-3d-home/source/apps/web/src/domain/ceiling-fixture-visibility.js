const ceilingBodies=new Set(['light.downlight','light.ceiling','light.ceiling_round','light.ceiling_panel']);
export function hideCeilingFixtureBody({modelId,presentation,selected=false,cameraY,mountY}) {
 return !!presentation && !selected && ceilingBodies.has(modelId)
  && Number.isFinite(cameraY) && Number.isFinite(mountY) && cameraY>mountY+.05;
}

// Keep the real light nodes active. A cutaway ceiling does not make the back
// of an embedded lamp into a second fixture on the floor.
export function createFixtureBodyVisibility(root) {
 const meshes=new Map();let hidden=false;
 const noPicking=()=>{};
 function restore(){for(const [mesh,previous] of meshes){mesh.visible=previous.visible;mesh.raycast=previous.raycast;}meshes.clear();}
 return {
  setHidden(next){
   if(next===hidden)return false;
   hidden=next;
   if(!hidden){restore();return true;}
   root.traverse(node=>{
    if(!node.isMesh&&!node.isLine&&!node.isSprite&&!node.isPoints)return;
    meshes.set(node,{visible:node.visible,raycast:node.raycast});
    node.visible=false;node.raycast=noPicking;
   });
   return true;
  },
  dispose(){restore();hidden=false;},
 };
}
