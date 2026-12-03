const fallbackState = {
  light:'off', switch:'off', input_boolean:'off', fan:'off', cover:'closed', climate:'off',
  sensor:'0', binary_sensor:'off', camera:'idle', media_player:'off', lock:'locked',
  vacuum:'docked', alarm_control_panel:'disarmed', person:'home', device_tracker:'home',
};

export function previewDeviceEntities(project, entities = {}, overrides = {}) {
  const preview = {...entities};
  for (const floor of project.floors) {
    for (const device of floor.devices ?? []) {
      const id = device.entityId;
      if (!id) continue;
      const existing = entities[id];
      const domain = existing?.domain || id.split('.')[0];
      const attributes = {...existing?.attributes};
      const illuminated = domain === 'light' || device.kind === 'light' || device.modelId?.startsWith('light.');
      const missing = !existing?.state || ['offline','unavailable','unknown'].includes(existing.state);
      const state = fallbackState[domain] && !['sensor','binary_sensor','person','device_tracker'].includes(domain) ? fallbackState[domain] : missing ? fallbackState[domain] ?? 'idle' : existing.state;
      if(domain==='cover')attributes.current_position=0;
      if(domain==='fan')attributes.percentage=0;
      if (illuminated && !(attributes.brightness > 0)) attributes.brightness = 200;
      preview[id] = {...existing,entityId:id,domain,name:existing?.name || device.name || id,
        state,attributes,available:true,deviceMotionAvailable:true,...(domain === 'cover' ? {previewCurtainCommand:null} : {}),...overrides[id]};
    }
  }
  for(const entity of Object.values(preview)){
    if(!entity.deviceEntities?.length)continue;
    const nested=entity.deviceEntities.map(item=>overrides[item.entityId]??preview[item.entityId]??item);
    preview[entity.entityId]={...entity,deviceEntities:nested,deviceOperationalState:nested.find(item=>item.entityId===entity.deviceOperationalState?.entityId)};
  }
  return {...preview,...Object.fromEntries(Object.entries(overrides).filter(([id])=>!preview[id]))};
}
