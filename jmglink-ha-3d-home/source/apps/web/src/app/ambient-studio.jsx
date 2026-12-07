import {skyDay,skyLocation,skyPositions,skyTracks} from "../domain/home-sky.js";
import {r as getReactDom} from '../vendor/three.js';
import {useIdleRotation} from '../components/use-idle-rotation.js';
import {F as DeviceControls} from './scene.js';
import {fillPeriod} from '../domain/furniture-light-presets.js';
import {a as React} from '../vendor/react.js';
import {fixtureLightSettingsStore} from '../domain/fixture-light-settings.js';
import {beamSettingsStore, LIGHT_BEAM_TYPES, isDirectionalFixture, lightBeamType, resolveBeamAngle} from '../domain/light-beam-settings.js';
import {homeSceneBackground,homeAmbientState} from '../domain/home-ambient.js';
import {resolveSolarDirection} from '../../../../packages/schema/src/solar-direction.js';
import {resolveMoonlight} from '../../../../packages/schema/src/moonlight.js';
import './ambient-studio.css';

const tabs=[
  ['视角旋转',['orbit']],
  ['环境照明',['ambientLight','furnitureColorFill']],
  ['场景外观',['furnitureColor','celestialSettings.wallOpacity','celestialSettings.starfield','backgroundImage']],
  ['日月与阴影',['celestialSettings.showTracks','celestialSettings.enabled','celestialSettings.sunIntensity','celestialSettings.moonIntensity','celestialSettings.roofOcclusion','shadowIntensity','northAngle']],
  ['灯具效果',['fixture','beam']],
];
const previewInsets={top:0,right:0,bottom:0,left:0,fitScale:.76};
const beams=LIGHT_BEAM_TYPES.filter(([id])=>isDirectionalFixture(id));
const periods=['当前','白天','黄昏','夜间'];
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function read(obj,path){return path.split('.').reduce((value,key)=>value[key],obj)}
function put(obj,path,value){const [key,sub]=path.split('.');return {...obj,[key]:sub?{...obj[key],[sub]:value}:value}}
function Slider({label,value,onChange,min=0,max=100,step=1,unit='%',disabled=false}){
  return <label className="amb-field"><span>{label}<output>{value}{unit}</output></span><input type="range" {...{min,max,step,value,disabled}} onChange={e=>onChange(+e.target.value)}/></label>;
}
function Switch({label,checked,onChange}){
  return <label className="amb-switch">{label}<input type="checkbox" role="switch" checked={checked} onChange={e=>onChange(e.target.checked)}/></label>;
}
export default function AmbientStudio({sceneHost,setStudioScene,simulateAction,project,floorId,entities,solarEntities,solarClock,initialPreviewTime=null,initialNorthAngle,onPreviewTime,onResetTime,showAllFloors,sceneProps,values,commit,close}){
  const [saved,setSaved]=React.useState(()=>structuredClone({...values,celestialSettings:{enabled:true,...values.celestialSettings},fixture:fixtureLightSettingsStore.getSnapshot(),beam:beamSettingsStore.getSnapshot()}));
  const [draft,setDraft]=React.useState(()=>({...saved,northAngle:initialNorthAngle??saved.northAngle})),[tab,select]=React.useState(0),[time,setTime]=React.useState(0),[compare,hold]=React.useState(false);
  const [lamp,setLamp]=React.useState(beams[0][0]),[busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState('');
  const canvasSlot=React.useRef(null);
  const [baseline]=React.useState(()=>({project,style:sceneProps.styleOverrides}));
  React.useLayoutEffect(()=>{
    const home=sceneHost.parentNode;
    canvasSlot.current.appendChild(sceneHost);
    return ()=>{home?.appendChild(sceneHost);setStudioScene(null)};
  },[sceneHost,setStudioScene]);
  const {rootRef:dialog,autoRotate}=useIdleRotation(tab!==0 || !draft.orbit.enabled || compare, draft.orbit.idleSeconds);
  const uploading=React.useRef(0);
  const previewEntities=entities;
  const devices=React.useMemo(()=>project.floors.filter(f=>showAllFloors||f.id===floorId).flatMap(f=>f.devices??[]).filter(d=>d.entityId),[project,floorId,showAllFloors]);
  const [trackTime,setTrackTime]=React.useState(initialPreviewTime);
  const previewTrack=value=>{setTrackTime(value);onPreviewTime?.(value)};
  const resetTrack=()=>{setTrackTime(null);setTime(0);onResetTime?.()};
  const [deviceId,selectDevice]=React.useState('');
  const [shadowBytes,setShadowBytes]=React.useState(null);
  const [enabledBytes,setEnabledBytes]=React.useState(null);
  const enabled= (compare?saved:draft).celestialSettings.enabled;
  const reportMemory=React.useCallback(bytes=>{
    setShadowBytes(bytes);
    if(enabled)setEnabledBytes(bytes);
  },[enabled]);
  const formatMemory=bytes=>(bytes/1048576).toFixed(2)+' MiB';
  React.useEffect(()=>{const modal=dialog.current;modal.showModal();const release=()=>hold(false);window.addEventListener('blur',release);return()=>{window.removeEventListener('blur',release);modal.close();uploading.current++}},[]);
  const change=(path,value)=>setDraft(old=>put(old,path,value));
  const selected=compare?saved:draft;
  const location=React.useMemo(()=>skyLocation(entities),[entities]);
  const day=skyDay(solarClock);
  const previewClock=trackTime ?? (time ? day+[0,12,17,21][time]*3600000 : solarClock);
  const predicted=React.useMemo(()=>skyPositions(previewClock,location),[previewClock,location]);
  const tracks=React.useMemo(()=>skyTracks(day,location),[day,location]);
  const sky=React.useMemo(()=>time || trackTime !== null ? {
    'sun.sun':{domain:'sun',attributes:predicted[0]},
    moon:{state:'active',attributes:{moon_azimuth_deg:predicted[1].azimuth,moon_altitude_deg:predicted[1].elevation,illumination_fraction:predicted[1].lit*100}}
  } : solarEntities,[time,trackTime,predicted,solarEntities]);
  const bodies=React.useMemo(()=>{
    const sun=resolveSolarDirection(sky,selected.northAngle);
    const moon=resolveMoonlight(sky,selected.northAngle,previewClock);
    return [sun.available?sun:predicted[0],moon.available?{...predicted[1],azimuth:moon.azimuth,elevation:moon.elevation,lit:moon.illumination/100}:predicted[1]];
  },[sky,selected.northAngle,previewClock,predicted]);
  const moonStatus=resolveMoonlight(sky,selected.northAngle,previewClock);
  const moonReason=selected.celestialSettings.enabled===false?'日月照明已关闭':({active:'月光照明已启用',daytime:'太阳尚未落下，月光照明未启用',below_horizon:'月亮在地平线下',unlit:'当前月相无有效亮面',sun_unavailable:'太阳位置数据不可用',missing:'缺少月亮数据',incomplete:'月亮数据不完整',stale:'月亮数据已过期',invalid:'月亮数据无效',unavailable:'月亮数据不可用'})[moonStatus.reason]??'月光未启用';
  const {daylight:level,theme}=homeAmbientState(selected.ambientLight,sky,previewClock);
  const fixtures=React.useMemo(()=>devices.flatMap(device=>{
    const result=[];
    if(device.kind==='light'||device.entityId.startsWith('light.')||/^(switch\.)?light\./.test(device.modelId)){
      const model=lightBeamType(device.modelId);
      result.push({id:device.id,entityId:device.entityId,type:LIGHT_BEAM_TYPES.some(([id])=>id===model)?model:'light.ceiling'});
    }
    for(const item of device.controlledLightFixtures??[]){
      result.push({id:item.id,entityId:device.entityId,type:lightBeamType(item.modelId??'light.downlight')});
    }
    return result;
  }),[devices]);
  const sameType=fixtures.filter(item=>item.type===lamp);
  const isOn=item=>previewEntities[item.entityId]?.state==='on';
  const groupControls=(items,label)=>{
    const active=items.filter(isOn).length;
    const apply=on=>{for(const id of new Set(items.map(item=>item.entityId)))simulateAction({type:on?'turn_on':'turn_off',entityId:id})};
    return <div className="amb-field"><span>{label}<output>{active} / {items.length} 盏开启</output></span>
      <div className="amb-buttons"><button disabled={active===items.length} onClick={()=>apply(true)}>{label}全开</button>
      <button disabled={!active} onClick={()=>apply(false)}>{label}全关</button></div></div>;
  };
  const lighting=React.useMemo(()=>({fixture:selected.fixture,beam:selected.beam}),[selected.fixture,selected.beam]);
  React.useLayoutEffect(()=>{
    setStudioScene({
      project:baseline.project, entities:previewEntities, showDevices:true, showRoomBadges:false,
      theme, daylight:level, shadowIntensity:selected.shadowIntensity, celestialSettings:selected.celestialSettings,
      solarDirection:resolveSolarDirection(sky,selected.northAngle), moonDirection:resolveMoonlight(sky,selected.northAngle,previewClock),
      homeSky:selected.celestialSettings.showTracks !== false ? {day,tracks,bodies,north:selected.northAngle,onPreview:previewTrack,onResetTime:resetTrack,onNorthChange:value=>change('northAngle',value),onResetNorth:()=>change('northAngle',saved.northAngle)} : undefined,
      onCelestialMemory:reportMemory, fixtureOverrides:lighting, styleOverrides:{...baseline.style,wallOpacity:selected.celestialSettings.wallOpacity,
        ambientFurnitureColor:selected.furnitureColor,furnitureColorFill:selected.furnitureColorFill[fillPeriod(level)]/100},
      autoRotate, orbitRpm:selected.orbit.rpm, viewportInsets:previewInsets, focusedRoom:undefined,
      onEntitySelect:selectDevice,onRoomFocus:undefined,onRoomLightingAction:undefined,onRoomShadeAction:undefined,onRoomSecuritySelect:undefined,
    });
  },[baseline,previewEntities,theme,level,selected,sky,solarClock,lighting,autoRotate,setStudioScene,reportMemory,day,tracks,bodies,previewClock,saved.northAngle]);
  const changed=tabs.flatMap(t=>t[1]).filter(k=>!equal(read(draft,k),read(saved,k)));
  const group=tabs[tab][1], reset=()=>{uploading.current++;setDraft(old=>group.reduce((s,k)=>put(s,k,read(saved,k)),old));setNotice('')};
  const dismiss=()=>{if(!busy&&(!changed.length||window.confirm('放弃尚未保存的修改？')))close()};
  const save=async()=>{setBusy(true);setNotice('');try{await commit(draft,saved);
    if(changed.includes('fixture'))fixtureLightSettingsStore.update(draft.fixture);
    if(changed.includes('beam'))beamSettingsStore.update(draft.beam);
    setSaved(draft);setNotice('修改已保存');
  }catch(e){setNotice(e.message||'保存失败，请重试')}finally{setBusy(false)}};
  const slider=(key,label,max=100,factor=100,unit='%',step=1,disabled=false)=><Slider label={label} max={max} unit={unit} step={step} disabled={disabled}
    value={Math.round(read(draft,key)*factor)} onChange={n=>change(key,n/factor)}/>;
  const toggle=(key,label)=><Switch label={label} checked={read(draft,key)} onChange={v=>change(key,v)}/>;
  const image=async file=>{const token=++uploading.current;if(!file)return;
    if(file.size>2097152||!['image/png','image/jpeg','image/webp'].includes(file.type)){setNotice('请选择 2 MB 以内的 JPG、PNG 或 WebP 图片');return}
    const reader=new FileReader();reader.onload=()=>{if(uploading.current===token){change('backgroundImage',reader.result);setNotice('')}};reader.onerror=()=>setNotice('图片读取失败');reader.readAsDataURL(file)};
  return getReactDom().createPortal(<dialog ref={dialog} className="amb-studio" aria-labelledby="amb-title" onCancel={e=>{e.preventDefault();dismiss()}}>
    <header><div><h1 id="amb-title">环境与视角</h1><small>{project.name} · 场景设置</small></div><button aria-label="关闭环境与视角" onClick={dismiss}>×</button></header>
    <div className="amb-body"><nav>{tabs.map(([name,paths],i)=><button key={name} className={tab===i?'active':''} aria-current={tab===i?'page':undefined} onClick={()=>{select(i);setNotice('')}}>{name}{paths.some(k=>changed.includes(k))&&' ·'}</button>)}</nav>
    <section className="amb-edit"><h2>{tabs[tab][0]}</h2><fieldset disabled={busy}>
    {tab===1&&<>{toggle('ambientLight.automatic','自动环境光')}{slider('ambientLight.manual','手动环境亮度',100,100,'%',1,draft.ambientLight.automatic)}<div className="amb-buttons">{['夜间','黄昏','白天'].map((label,i)=><button key={label} onClick={()=>change('ambientLight',{automatic:false,manual:[0,.35,1][i]})}>{label}</button>)}</div>{slider('furnitureColorFill.'+fillPeriod(level),({night:'夜间',dusk:'黄昏',day:'白天'})[fillPeriod(level)]+'家具颜色补偿',45,1)}</>}
    {tab===3&&<>{toggle('celestialSettings.showTracks','显示日月轨道')}<p className="amb-memory">轨道操作：单击不调整；双击日月轨道跳到该位置，拖动日月图标或轨道后保持手动位置；双击太阳或月亮图标恢复实时。<br/>北向：双击地平圆环或拖动“北”调整角度；双击“北”恢复户型已保存的角度。主页拖动结束后自动保存北向与日月位置；此设置窗口的北向修改仍需点击“保存修改”。<br/>日月位置：{trackTime!==null||time?'手动预览':'跟随当前时间'} <button onClick={resetTrack}>恢复当前时间</button></p>{toggle('celestialSettings.enabled','启用日月照明')}<p className="amb-memory">预览时间：{new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(previewClock)}（北京时间）<br/>{moonReason}<br/>太阳高度 {bodies[0].elevation.toFixed(1)}° · 月亮高度 {bodies[1].elevation.toFixed(1)}°<br/>屋顶开启遮光时，光线需从窗户或门洞进入；月亮显示在轨道上不代表一定启用月光。</p><p className="amb-memory">日月阴影颜色纹理占用估算：{shadowBytes===null?'等待读数':formatMemory(shadowBytes)}<br/>关闭前后差值：{enabledBytes===null?'等待启用后采样':formatMemory(enabledBytes)}<br/><small>按实际分配的阴影纹理尺寸计算，仅计颜色附件。</small></p><fieldset disabled={!draft.celestialSettings.enabled}>{slider('celestialSettings.sunIntensity','日光强度',300,100,'%',10)}{slider('celestialSettings.moonIntensity','月光强度',2000,100,'%',10)}{toggle('celestialSettings.roofOcclusion','屋顶遮光')}{slider('shadowIntensity','阴影强度')}{slider('northAngle','户型北向',359,1,'°')}<small>北向保存在当前户型，所有楼层共用。</small></fieldset></>}
    {tab===4&&<>{groupControls(fixtures,'全部灯具')}{slider('fixture.emitter','灯体亮度',200)}{slider('fixture.illumination','周围照明亮度',300)}<label className="amb-switch">灯具类型<select value={lamp} onChange={e=>setLamp(e.target.value)}>{LIGHT_BEAM_TYPES.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>{groupControls(sameType,'该类型')}{isDirectionalFixture(lamp)&&<Slider label="默认散射角" min={1} max={160} unit="°" value={Math.round(resolveBeamAngle(draft.beam,lamp))} onChange={v=>change('beam',{...draft.beam,types:{...draft.beam.types,[lamp]:v}})}/>}<small>散射角作用于使用此默认值且已点亮的同类灯具。</small></>}
    {tab===2&&<><div className="amb-color-row"><label>家具基色<input type="color" value={draft.furnitureColor||'#ffffff'} onChange={e=>change('furnitureColor',e.target.value)}/></label><button onClick={()=>change('furnitureColor','')}>沿用风格颜色</button></div><Slider label="墙体透明度" value={Math.round((1-draft.celestialSettings.wallOpacity)*100)} onChange={v=>change('celestialSettings.wallOpacity',1-v/100)}/>{toggle('celestialSettings.starfield','背景星光')}<label className="amb-field">背景图片<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>image(e.target.files[0])}/></label><button onClick={()=>{uploading.current++;change('backgroundImage','')}}>恢复默认背景</button></>}
    {tab===0&&<>{toggle('orbit.enabled','自动旋转视角')}<div className="amb-switch">转速（圈/分钟）<div className="amb-buttons"><button disabled={draft.orbit.rpm<=.1} onClick={()=>change('orbit.rpm',+(draft.orbit.rpm-.1).toFixed(1))}>−</button>{draft.orbit.rpm.toFixed(1)}<button disabled={draft.orbit.rpm>=6} onClick={()=>change('orbit.rpm',+(draft.orbit.rpm+.1).toFixed(1))}>＋</button></div></div><Slider label="交互后等待" min={1} max={120} unit=" 秒" value={draft.orbit.idleSeconds} onChange={v=>change('orbit.idleSeconds',v)}/><small>拖动、滚动或操作控件时暂停，空闲 {draft.orbit.idleSeconds} 秒后恢复旋转。</small></>}
    </fieldset></section>
    <aside><div className="amb-preview"><div className="amb-row"><strong>户型预览</strong><small>{project.floors.find(f=>f.id===floorId)?.name} · 模拟设备在线 · {compare?'原效果':'当前调整'}</small></div>
    <div ref={canvasSlot} className="amb-canvas" style={{background:homeSceneBackground(level)}}>
      {selected.backgroundImage&&<img className="home-background-image" src={selected.backgroundImage} alt=""/>}
      {baseline.style.background&&<div className="home-style-background" style={{backgroundColor:baseline.style.background}}/>}
</div>
    <div className="amb-row"><div className="amb-buttons">{periods.map((label,i)=><button key={label} className={i===time?'active':''} aria-pressed={i===time} onClick={()=>{setTrackTime(null);setTime(i)}}>{label}</button>)}</div>
    <button className="amb-compare" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);hold(true)}} onPointerUp={()=>hold(false)} onLostPointerCapture={()=>hold(false)} onPointerCancel={()=>hold(false)} onBlur={()=>hold(false)} onKeyDown={e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();hold(true)}}} onKeyUp={()=>hold(false)}>按住看原效果</button></div>
    <label className="amb-switch">设备控制<select value={deviceId} onChange={e=>selectDevice(e.target.value)}><option value="">选择预览中的设备</option>{Array.from(new Set(devices.map(d=>d.entityId))).map(id=><option key={id} value={id}>{devices.find(d=>d.entityId===id)?.name||previewEntities[id]?.name||id}</option>)}</select></label>
    {previewEntities[deviceId]&&<DeviceControls compact entity={previewEntities[deviceId]} simulate={simulateAction}/>}</div></aside></div>
    <footer><small aria-live="polite">{notice||(changed.length?changed.length+' 项修改待保存':'设置已保存')}</small><div className="amb-buttons"><button disabled={busy||!group.some(k=>changed.includes(k))} onClick={reset}>撤销本组修改</button><button className="primary" disabled={busy||!changed.length} onClick={save}>{busy?'保存中…':'保存修改'}</button></div></footer>
  </dialog>,document.body);
}
