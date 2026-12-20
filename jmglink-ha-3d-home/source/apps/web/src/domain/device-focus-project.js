import {findDeviceFocusTarget,normalizeDeviceFocusView} from '../../../../packages/schema/src/device-focus-view.js';
export {findDeviceFocusTarget};
export function createDeviceFocusProjectSaver(getProject,saveProject) {
 let queue=Promise.resolve();
 return (projectId,selection,settings,{onlyIfMissing=false}={})=>{
  const task=queue.catch(()=>{}).then(async()=>{
   const current=getProject();if(current?.id!==projectId)throw Error('户型已切换，请重新选择设备');
   const target=findDeviceFocusTarget(current,selection);if(!target)throw Error('设备已移除');
   if(onlyIfMissing && target.focusView)return current;
   const focusView=normalizeDeviceFocusView(settings);if(!focusView)throw Error('视角数据无效');
   const next=structuredClone(current);findDeviceFocusTarget(next,selection).focusView=focusView;
   const saved=await saveProject(next);
   if(JSON.stringify(findDeviceFocusTarget(saved,selection)?.focusView)!==JSON.stringify(focusView))throw Error('服务端未保留视角，请更新服务后重试');
   return saved;
  });queue=task;return task;
 };
}
