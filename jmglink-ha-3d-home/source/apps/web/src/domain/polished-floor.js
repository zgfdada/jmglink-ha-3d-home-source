// Reuse existing project materials, which are already persisted by all clients.
// Only explicitly smooth non-metal floors opt into PBR across presentation styles.
export function polishedFloorSurface(project,room){
 const material=project?.materials?.find(m=>m.id===room.floorMaterialId);
 if(!Number.isFinite(material?.roughness)||material.roughness>.2||(material.metalness??0)>.2)return null;
 return {roughness:Math.max(.04,material.roughness),metalness:material.metalness??0,clearcoat:.85,clearcoatRoughness:.07,reflectivity:.5,userData:{suppressFloorLocalHighlights:true}};
}
