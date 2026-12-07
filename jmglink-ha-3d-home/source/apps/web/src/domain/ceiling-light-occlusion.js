// Hidden roof slab: floor.height + 2mm to +62mm, matching ShadowOnlyRoof.
// Evaluate direct sun/moon occlusion before the BRDF, independent of shadow resolution.
export function ceilingPolygons(floor) {
 return (floor.rooms??[]).map(r=>r.polygon).filter(p=>Array.isArray(p)&&p.length>=3&&p.every(v=>v.length>=2&&v.slice(0,2).every(Number.isFinite)));
}
export function ceilingBlocksDirection(point,direction,height,polygons){
 if(direction[1]<=.00001||point[1]>height+.0621)return false;
 const enter=Math.max(0,height+.002-point[1])/direction[1],exit=Math.max(0,height+.062-point[1])/direction[1];
 const x=point[0]+direction[0]*enter,z=point[2]+direction[2]*enter,dx=direction[0]*(exit-enter),dz=direction[2]*(exit-enter);
 return polygons.some(p=>{let inside=false;for(let i=0,j=p.length-1;i<p.length;j=i++){
  const a=p[i],b=p[j],ex=b[0]-a[0],ez=b[1]-a[1],qx=a[0]-x,qz=a[1]-z,den=dx*ez-dz*ex;
  if(Math.abs(den)>1e-8){const t=(qx*ez-qz*ex)/den,u=(qx*dz-qz*dx)/den;if(t>=0&&t<=1&&u>=0&&u<=1)return true;}
  if((a[1]>z)!==(b[1]>z)&&x<ex*(z-a[1])/ez+a[0])inside=!inside;
 }return inside;});
}
export function ceilingShaderDeclarations(uniforms){
 const count=uniforms.physicalCeilingEdges?.value.length??0;
 if(!count)return '';
 return `uniform vec4 physicalCeilingEdges[${count}];
 uniform float physicalCeilingHeight;
 uniform bool physicalCeilingEnabled;
 // Edge groups are terminated by an explicit end index, preserving concave rooms.
 uniform float physicalCeilingEnds[${count}];
 float physicalCeilingVisibility(vec3 directionView,vec3 pointView){
  if(!physicalCeilingEnabled)return 1.;
  vec3 direction=(physicalViewToFloor*vec4(directionView,0.)).xyz;
  vec3 point=(physicalViewToFloor*vec4(pointView,1.)).xyz;
  if(direction.y<=.00001||point.y>physicalCeilingHeight+.0621)return 1.;
  // Intersect the complete slab, not just its top plane: a grazing ray can
  // enter the underside and leave a side without ever hitting the top.
  float enter=max(0.,physicalCeilingHeight+.002-point.y)/direction.y;
  float exit=max(0.,physicalCeilingHeight+.062-point.y)/direction.y;
  vec2 hit=point.xz+direction.xz*enter;
  vec2 ray=direction.xz*(exit-enter);
  bool inside=false;
  for(int edgeIndex=0;edgeIndex<${count};edgeIndex++){
   vec4 e=physicalCeilingEdges[edgeIndex];
   vec2 edge=e.zw-e.xy,q=e.xy-hit;
   float den=ray.x*edge.y-ray.y*edge.x;
   if(abs(den)>.00000001){
    float t=(q.x*edge.y-q.y*edge.x)/den,u=(q.x*ray.y-q.y*ray.x)/den;
    if(t>=0.&&t<=1.&&u>=0.&&u<=1.)return 0.;
   }
   if((e.y>hit.y)!=(e.w>hit.y)){
    if(hit.x<(e.z-e.x)*(hit.y-e.y)/(e.w-e.y)+e.x)inside=!inside;
   }
   if(physicalCeilingEnds[edgeIndex]>.5){if(inside)return 0.;inside=false;}
  }
  return 1.;
 }`;
}
