import {a as React} from '../vendor/react.js';
import {u as useThree,b as useFrame} from '../vendor/three.js';
import '../styles/device-focus.css';
import {computeDeviceFocus,deviceFocusBounds,createDeviceFocusSession,captureDeviceFocusView} from '../domain/device-focus.js';
export default function DeviceFocusController({selection,viewportInsets={},resetKey,onResult,viewCaptureRef}) {
  const {camera,controls,scene,size,invalidate,gl}=useThree();
  const session=React.useMemo(()=>controls?createDeviceFocusSession(camera,controls):null,[camera,controls]);
  const report=React.useRef(onResult);report.current=onResult;
  React.useEffect(()=>()=>{session?.dispose();gl.domElement.parentElement?.parentElement?.parentElement?.classList.remove("device-focus-active");},[session,gl]);
  React.useEffect(()=>{
    if(!viewCaptureRef)return;
    const capture=()=>{
      if(!selection || !session || session.moving)return null;
      let root=null;scene.traverseVisible(node=>{const d=node.userData.deviceFocus;if(d?.id===selection.id&&d.floorId===selection.floorId)root=node;});
      return root?captureDeviceFocusView(camera,controls,deviceFocusBounds(root)):null;
    };
    viewCaptureRef.current=capture;
    return ()=>{if(viewCaptureRef.current===capture)viewCaptureRef.current=null;};
  },[viewCaptureRef,selection,session,camera,controls,scene]);
  React.useEffect(()=>{
    if(!session)return;
    if(!selection){session.restore();invalidate();return;}
    let root=null;const obstacles=[];
    scene.updateMatrixWorld(true);
    scene.traverseVisible(node=>{
      const owner=node.userData.deviceFocus;
      if(owner?.id===selection.id && owner.floorId===selection.floorId)root=node;
      const surface=node.userData.surfaceOwner;
      if(['wall','furniture'].includes(surface?.kind)){
        const box=deviceFocusBounds(node);if(box)obstacles.push(box);
      }
    });
    const bounds=root&&deviceFocusBounds(root);
    const pose=bounds&&computeDeviceFocus({bounds,cameraPosition:camera.position.toArray(),currentTarget:controls.target.toArray(),fov:camera.fov,zoom:camera.zoom,width:size.width,height:size.height,insets:viewportInsets,obstacles,override:selection.override,savedView:selection.savedView});
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const ok=!!pose&&session.focus(pose,{width:size.width,height:size.height,duration:reduced?0:.65,obstacles});
    if(!ok)session.restore(reduced?0:.4);
    report.current?.(ok?'聚焦设备':'当前遮挡较多，保留原视角');invalidate();
  },[session,selection,size.width,size.height,resetKey,viewportInsets.left,viewportInsets.right,viewportInsets.top,viewportInsets.bottom]);
  useFrame((_,delta)=>{if(session?.step(delta))invalidate();gl.domElement.parentElement?.parentElement?.parentElement?.classList.toggle("device-focus-active",!!session?.active);},-.5);
  return null;
}

