import {a as React} from '../vendor/react.js';
import {b as useFrame} from '../vendor/three.js';
import {Vector3} from 'three';
import {hideCeilingFixtureBody,createFixtureBodyVisibility} from '../domain/ceiling-fixture-visibility.js';

export default function CeilingFixtureVisibility({modelId,presentation,selected,children}) {
 const root=React.useRef(),controller=React.useRef();
 const points=React.useMemo(()=>({camera:new Vector3(),mount:new Vector3()}),[]);
 React.useLayoutEffect(()=>{
  const visibility=createFixtureBodyVisibility(root.current);controller.current=visibility;
  return ()=>{visibility.dispose();controller.current=null;};
 },[modelId]);
 useFrame(({camera})=>{
  if(!root.current||!controller.current)return;
  root.current.getWorldPosition(points.mount);camera.getWorldPosition(points.camera);
  controller.current.setHidden(hideCeilingFixtureBody({modelId,presentation,selected,cameraY:points.camera.y,mountY:points.mount.y}));
 });
 return <group ref={root}>{children}</group>;
}
