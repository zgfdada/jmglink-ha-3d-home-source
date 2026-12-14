import {a as React} from '../vendor/react.js';
import {ResourceCenterSettings} from './resource-center-settings.jsx';
import {McpConnectionGuide} from './mcp-connection-guide.jsx';
import InstanceTransfer from './instance-transfer.jsx';
import {ProjectAbout} from './project-about.jsx';
import './system-config.css';

const shapes = {
  about: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/></>,
  discussion:<path d="M21 14a4 4 0 0 1-4 4H9l-6 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3zM7 8h10M7 12h7"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
  settings: <><path d="m9 3 1-1h4l1 3 3 1 2-.5 2 3-2 2v3l2 2-2 3-3-.5-2 1-1 3h-4l-1-3-3-1-2 .5-2-3 2-2v-3l-2-2 2-3 3 .5 2-1z"/><circle cx="12" cy="12" r="3"/></>,
  walk: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/></>,
  quality: <><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/></>,
  style: <><path d="M14 3a9 9 0 1 0-2 18c2 0 3-1 2-3s0-3 2-3h2c5 0 4-10-4-12Z"/><circle cx="7" cy="11" r=".75"/><circle cx="10" cy="7" r=".75"/><circle cx="15" cy="8" r=".75"/></>,
  development: <><path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18"/></>,
  layout: <path d="M3 3h18v18H3zM12 3v9h9M3 15h9v6"/>,
  device: <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8m-8 5h4"/></>,
  sidebar: <><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M9 4v16"/></>,
};
export function MenuIcon({name}) {return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{shapes[name]}</svg>;}
const tabs = ['资源中心', 'MCP 连接与权限', '导入导出', '关于项目'];
export default function SystemConfig({onClose,onRestoreBusy,initialTab='资源中心'}) {
  const dialog=React.useRef(null), [active,select]=React.useState(initialTab), [busy,setBusy]=React.useState(false);
  React.useEffect(()=>{const el=dialog.current;el.showModal();return ()=>el.close();},[]);
  function moveTab(event, index) {
    if (busy) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = (index + step + tabs.length) % tabs.length;
    select(tabs[next]);
    event.currentTarget.parentElement.children[next].focus();
  }
  return <dialog className="sys-dialog" ref={dialog} aria-label="系统配置" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
    <header><i><MenuIcon name="settings"/></i><strong>系统配置</strong><button aria-label="关闭系统配置" disabled={busy} onClick={onClose}>×</button></header>
    <nav role="tablist" aria-label="配置类别">
      {tabs.map((label, i) => <button key={label} role="tab" id={'sys-tab-'+i}
        aria-controls="sys-panel" aria-selected={label === active} disabled={busy}
        tabIndex={active === label ? 0 : -1} onKeyDown={event => moveTab(event, i)}
        onClick={() => select(label)}>{label}</button>)}
    </nav>
    <div role="tabpanel" id="sys-panel" aria-labelledby={'sys-tab-'+tabs.indexOf(active)}>
      {active === '资源中心' && <ResourceCenterSettings/>}
      {active === 'MCP 连接与权限' && <McpConnectionGuide/>}
      {active === '导入导出' && <InstanceTransfer onBusy={setBusy} onRestoreBusy={onRestoreBusy}/>}
      {active === '关于项目' && <ProjectAbout/>}
    </div>
    <footer><button disabled={busy} onClick={onClose}>完成</button></footer></dialog>;
}
