import { a as React } from "../vendor/react.js";
import { r as getReactDom } from "../vendor/three.js";
import { planDeviceCommands } from "../domain/plan-device-commands.js";

import { placementIdentity } from "../../../../packages/schema/src/plan-device-identity.js";

// A placed switch can represent a light fixture or a household appliance.
// Recheck the underlying registry owner before sending a direct toggle.
function isLamp(row, rows, current) {
  if (row.kind !== "light" || rows.some(r => r.entityId === row.entityId && (r.displayKind || r.kind !== "light"))) return false;
  const entity = current.entities[row.entityId];
  if (!row.entityId.startsWith("switch.")) return row.entityId.startsWith("light.");
  return !placementIdentity({ ...row, kind: "switch", deviceId: entity?.deviceId }, current.devices, Object.values(current.entities));
}

const offline = (e) => !e || e.available === false || ["unknown", "unavailable"].includes(e.state);
function pickOutside(current, id, area) {
  if (area.scope==="home") return false;
  return current.project.floors.some(floor=>floor.devices.some(d=>d.entityId===id &&
    (floor.id!==area.floorId || (area.scope==="room" && d.roomId && d.roomId!==area.roomId))));
}
function selection(current, area, payload, rows) {
  if (!area || current.project.version !== payload.version || !Array.isArray(payload.items)) return [];
  const matches = new Map();
  for (const data of payload.items) {
    if (!data || typeof data.entityId !== "string" || !Number.isInteger(data.floorIndex)) return [];
    const row = rows.find((r) => r.entityId === data.entityId && r.floorIndex === data.floorIndex);
    if (!row) return [];
    if (matches.has(row.entityId)) continue;
    const floor = current.project.floors[row.floorIndex];
    const room = floor?.rooms.find((r) => r.id === row.roomId);
    const spot = [floor?.name, room?.name].filter(Boolean).join(" / ") || "未放置";
    const name = typeof data.name === "string" && data.name !== row.entityId ? data.name : row.name;
    const id = typeof data.id === "string" ? data.id : "";
    const device = floor?.devices.find((d) => d.entityId === row.entityId);
    const fixture = device?.controlledLightFixtures?.find(f => device.id + "/" + f.id === id);
    matches.set(row.entityId, {
      entityId:row.entityId, floorIndex:row.floorIndex, name, spot, id:fixture?.id || id,
      light:isLamp(row,rows,current),
    });
  }
  return [...matches.values()];
}
const operationalState = entity => entity?.deviceOperationalState?.state || entity?.state;
function describe(entity) {
  if (offline(entity)) return "设备离线";
  if (entity.domain === "cover" && Number.isFinite(entity.attributes?.current_position))
    return "开度 " + entity.attributes.current_position + "%";
  const value = operationalState(entity);
  const labels = {on:"已开启", off:"已关闭", open:"已打开", closed:"已合上", opening:"打开中",
    closing:"合上中", washing:"洗涤中", running:"运行中", idle:"待机", paused:"已暂停", cool:"制冷",heat:"制热",dry:"除湿",auto:"自动",fan_only:"送风",heat_cool:"自动",finished:"已完成",standby:"待机",drying:"烘干中",playing:"播放中",stopped:"已停止"};
  return Object.hasOwn(labels,value) ? labels[value] : String(value??"");
}

export function usePlanDevices({store, frame, project, rowsFor, Control, panelEntities, notify}) {
  const [picked, setPicked] = React.useState(null);
  const scope = React.useRef(null);
  const active = React.useRef(null);
  const pending = React.useRef(new Map());
  const close = React.useCallback(() => {
    active.current = null;
    setPicked(null);
  }, []);
  const areaChanged = React.useCallback((next) => {
    const key = JSON.stringify(next);
    if (key !== scope.current) close();
    scope.current = key;
  }, [close]);
  React.useEffect(() => {
    close();
    return () => {active.current=null; scope.current=null};
  }, [project,close]);
  function check(pick, target) {
    const cur = store.getState();
    if (cur.project !== pick.project || scope.current !== pick.key)
      throw Error("位置或户型已变化，请重新选择设备");
    if (!cur.connection?.connected || !cur.gatewayConnected) throw Error("当前未连接");
    const rows = rowsFor(cur.project, cur.entities, cur.devices, pick.area);
    const row = rows.find(r => r.entityId === target.entityId && r.floorIndex === target.floorIndex);
    if (!row || row.unavailable || offline(cur.entities[row.entityId])) throw Error("设备已离线或不可用");
    return {cur,row,rows};
  }
  function show(pick, target) {
    const next = {...pick,target};
    active.current=next;
    setPicked(next);
    if (!target?.light || offline(store.getState().entities[target.entityId])) return;
    const id=target.entityId;
    // 同一盏灯的快速点击按到达顺序执行，实际状态始终以设备回报为准。
    const queue = pending.current;
    const task = (queue.get(id) || Promise.resolve()).then(async () => {
      const {cur,row,rows} = check(next,target);
      if (row.controlType !== "light" || !isLamp(row,rows,cur)) throw Error("当前设备不支持直接切灯");
      planDeviceCommands([{item:row,change:{on:cur.entities[id].state!=="on"}}],cur.entities,[row]);
      await cur.act({entityId:id,type:"toggle"});
    }).catch(err=>notify(err.message)).finally(()=>{ if(queue.get(id)===task) queue.delete(id); });
    queue.set(id,task);
  }
  function inspect(current, area, payload) {
    if (!area || JSON.stringify(area)!==scope.current || current.project.version !== payload.version) return notify("请重新选择当前区域的设备");
    const rows = rowsFor(current.project,current.entities,current.devices,area);
    const items = selection(current, area, payload, rows);
    if (!items.length) return notify("当前区域没有此设备或设备由多个区域共用");
    const pick = {project:current.project, key:scope.current, area, items, anchorY:payload.anchorY};
    show(pick,items.length===1 ? items[0] : null);
  }
  const doc = frame.current?.contentDocument;
  const target=picked?.target;
  const docked=target?.light;
  const mount=doc?.getElementById(docked?"plan-light-dock":"plan-device-popup");
  const cur=store.getState();
  const source=target && (panelEntities?.[target.entityId] || cur.entities[target.entityId]);
  const entity=React.useMemo(()=>{
    if (source?.domain!=="climate") return source;
    const label={cooling:"制冷中",heating:"制热中",drying:"除湿中",idle:"待机",fan:"送风中"};
    const action=source.attributes?.hvac_action;
    return Object.hasOwn(label,action) ? {...source, attributes:{...source.attributes,hvac_action:label[action]}} : source;
  },[source]);
  const connected=cur.connection?.connected && cur.gatewayConnected;
  React.useEffect(()=>{
    const view=doc?.defaultView;
    if (!picked || !mount || !view) return;
    const dismiss=(e)=>{
      if (e.key==="Escape" && !doc.querySelector("dialog[open]")) { e.preventDefault(); close(); }
    };
    const away=(e)=>{
      if(!docked && !mount.contains(e.target) && !e.target.closest("[data-group],[data-path],.sp-inspect,.topbar,dialog")) close();
    };
    const map=doc.querySelector(".canvas-card");
    mount.removeAttribute("hidden");
    const place=()=>{
      if(docked || !map || doc.body.dataset.phone) return;
      const b=map.getBoundingClientRect();
      const top=Math.max(14,Math.min(16-b.top,b.height-184));
      mount.style.setProperty("--pd-space",Math.max(180,Math.min(b.height-top-16,doc.documentElement.clientHeight-Math.max(0,b.top+top)-18))+"px");
      mount.style.top=top+"px";
    };
    place();
    // 用 SVG 坐标记录点位。旋转后地图会缩放，不能再使用打开面板时的屏幕位置。
    const svg=doc.getElementById("map");
    const initial=doc.body.dataset.scope!=="home" && svg?.getScreenCTM();
    const anchor=initial?.d ? (picked.anchorY-view.scrollY-initial.f)/initial.d : null;
    const reveal=()=>{
      if(doc.body.dataset.phone!=="stack") return;
      const matrix=anchor!==null && svg.getScreenCTM();
      const y=matrix ? anchor*matrix.d+matrix.f : picked.anchorY-view.scrollY;
      const low=(doc.querySelector(".topbar")?.getBoundingClientRect().bottom || 0)+24;
      const high=mount.getBoundingClientRect().top-24;
      if(Number.isFinite(y) && (y>high || y<low))
        view.scrollBy({top:y-(low+high)/2,behavior:"instant"});
    };
    let pendingFrame;
    const resize=()=>{
      place();
      view.cancelAnimationFrame(pendingFrame);
      pendingFrame=view.requestAnimationFrame(reveal);
    };
    reveal();
    doc.addEventListener("keydown",dismiss);
    doc.addEventListener("pointerdown",away,true);
    doc.addEventListener("scroll",place,{passive:true});
    view.addEventListener("resize",resize);
    if(!docked) mount.querySelector("button")?.focus({preventScroll:true});
    return ()=>{
      doc.removeEventListener("keydown",dismiss);
      doc.removeEventListener("pointerdown",away,true);
      doc.removeEventListener("scroll",place);
      view.removeEventListener("resize",resize);
      view.cancelAnimationFrame(pendingFrame);
      mount.setAttribute("hidden","");
    };
  },[picked,doc,mount,docked,close]);
  async function act(command) {
    if (!target || active.current!==picked) throw Error("请重新选择设备");
    const {cur}=check(picked,target);
    const owner=cur.entities[target.entityId];
    if(command.entityId!==owner.entityId) {
      const device=cur.devices.find(d=>d.id===owner.deviceId);
      const children=[...(device?.entityIds||[]),...(device?.extraEntityIds||[])];
      const mappings=device?.capabilityMappings || {};
      const bindings=device?.capabilityBindings || {};
      const bound=[...new Set([...Object.keys(mappings),...Object.keys(bindings)])]
        .some(key=>(mappings[key]?.entityId || bindings[key]?.[0])===command.entityId);
      const outside=pickOutside(cur, command.entityId, picked.area);
      if(!owner.deviceControlPanelId || !bound || !children.includes(command.entityId) || outside || offline(cur.entities[command.entityId]))
        throw Error("当前面板没有绑定此控件或设备不可用");
    }
    await cur.act(command);
  }
  const title=target?.name || "选择设备";
  const available=connected && !offline(entity) && !offline(cur.entities[target?.entityId]);
  const pane=picked && mount && picked.project===cur.project && getReactDom().createPortal(
    <section key={target?.entityId || "choose"} className={"pd-shell"+(docked?" pd-light":" pd-float")} role={docked?"region":"dialog"} aria-label={docked?"设备栏":title+"控制面板"}>
      <header className="pd-head">
        <div className="pd-titles">
          <small>{docked ? "设备栏" : target ? "设备控制" : "重叠位置"}{target?.spot && " · "+target.spot}</small>
          <div className="pd-title"><h2>{title}</h2>
            {target && <span className={"pd-state"+(available&&!["off","closed","idle","standby","unavailable","unknown","finished"].includes(operationalState(entity))?" is-on":"")}>{connected?describe(entity):"未连接"}</span>}
          </div>
        </div>
        <button type="button" className="pd-x" aria-label={docked?"关闭设备栏":"关闭控制面板"} onClick={close}>
          <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" viewBox="0 0 20 20"><path d="M5 5l10 10M15 5 5 15"/></svg>
        </button>
      </header>
      <div className="pd-body">
        {!target ? <div className="pd-choose">{picked.items.map(item=>
          <button type="button" key={item.entityId} onClick={()=>show(picked,item)}>
            <span>{item.name}<small>{item.spot}</small></span><b>{item.light && !offline(cur.entities[item.entityId]) ? (cur.entities[item.entityId].state==="on"?"关灯":"开灯") : "查看"} ›</b>
          </button>)}</div>
          : !available ? <p className="pd-unavailable" role="status">{connected?"设备已离线或状态未知，暂时无法控制。":"连接已断开，恢复后可继续控制。"}</p>
          : <Control compact entity={entity} simulate={act} beamSelection={target.id ? {entityId:target.entityId,id:target.id}:undefined} />}
      </div>
    </section>,mount);
  return {inspect, areaChanged, pane, close};
}
