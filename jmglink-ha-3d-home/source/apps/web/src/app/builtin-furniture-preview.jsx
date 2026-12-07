import {a as React} from '../vendor/react.js';
import {g as Canvas, u as useThree, b as useFrame, O as OrbitControls} from '../vendor/three.js';
import {Box3, Vector3} from 'three';
import {BuiltinFurniturePreviewObject} from './scene.js';
import {webglPreviewPool} from '../domain/webgl-preview-pool.js';

const thumbnails = new Map();
function PreviewScene({entry, compact, onCapture, rendererRef}) {
  const group = React.useRef();
  const controls = React.useRef();
  const frames = React.useRef(0);
  const {camera, gl, scene, invalidate} = useThree();
  rendererRef.current = gl;
  const item = React.useMemo(()=>({...entry.dimensions, id:`preview-${entry.kind}`, kind:entry.kind,
    position:[0,0], rotation:0, elevation:0}),[entry]);
  const fit = React.useCallback(()=>{
    if (!group.current) return;
    const bounds = new Box3().setFromObject(group.current);
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const distance = Math.max(size.x,size.y,size.z,.1);
    const front = ['sofa','cabinet','vanity_mirror_cabinet'].includes(entry.kind) ? -1 : 1;
    camera.position.copy(center).add(new Vector3(distance*1.7,distance*1.25,distance*2.3*front));
    camera.lookAt(center); camera.updateProjectionMatrix();
    controls.current?.target.copy(center); controls.current?.update(); invalidate();
  },[camera,invalidate,entry.kind]);
  React.useLayoutEffect(fit,[fit,item]);
  useFrame(()=>{
    gl.render(scene,camera);
    if(compact && ++frames.current === 3) onCapture(gl.domElement.toDataURL('image/png'));
    else if(compact && frames.current < 3) invalidate();
  },1);
  return <>
    <color attach="background" args={['#f1f6fb']} />
    <hemisphereLight args={['#ffffff','#697c96',2.5]} />
    <directionalLight position={[2,4,3]} intensity={2.4} />
    <group ref={group} onDoubleClick={fit}><BuiltinFurniturePreviewObject item={item} /></group>
    {!compact && <OrbitControls ref={controls} enableDamping />}
  </>;
}

export default function BuiltinFurniturePreview({entry,compact=false}) {
  const key=JSON.stringify([entry.kind,entry.dimensions]);
  const host=React.useRef();
  const renderer=React.useRef();
  const [visible,setVisible]=React.useState(!compact);
  const [active,setActive]=React.useState(false);
  const [thumbnail,setThumbnail]=React.useState(()=>thumbnails.get(key));
  const [error,setError]=React.useState('');
  React.useEffect(()=>{
    if(!compact)return;
    const observer=new IntersectionObserver(entries=>setVisible(entries.some(e=>e.isIntersecting)),{rootMargin:'40px'});
    observer.observe(host.current); return ()=>observer.disconnect();
  },[compact]);
  React.useEffect(()=>{
    if(!visible || (compact && thumbnail))return;
    const release=webglPreviewPool.request(()=>setActive(true),()=>setError('模型预览加载失败'),{background:compact});
    return ()=>{setActive(false);renderer.current?.forceContextLoss();renderer.current=null;release();};
  },[visible,compact,thumbnail,key]);
  const capture=React.useCallback(url=>{
    thumbnails.set(key,url);
    // Leave the render callback before unmounting its Canvas.
    queueMicrotask(()=>setThumbnail(url));
  },[key]);
  return <div ref={host} className={`ddc-model-preview${compact?' compact':''}`}>
    {compact && thumbnail ? <img src={thumbnail} alt={`${entry.name}缩略图`} style={{width:'100%',height:'100%',objectFit:'contain'}} />
      : active ? <Canvas frameloop="demand" dpr={compact?1:[1,1.5]} camera={{fov:38,near:.01,far:100}} gl={{alpha:true,antialias:!compact}}>
        <PreviewScene entry={entry} compact={compact} onCapture={capture} rendererRef={renderer} />
      </Canvas> : <span role="status">{error || '正在加载模型…'}</span>}
  </div>;
}
