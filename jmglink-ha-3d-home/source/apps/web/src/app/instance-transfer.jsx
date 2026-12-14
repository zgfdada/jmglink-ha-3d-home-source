import { a as React } from "../vendor/react.js";
import { isBackupPreference, portablePreferences } from "../../../../packages/schema/src/instance-preferences.js";

const fullLabel = "含敏感信息";
const safeLabel = "脱敏";
function browserSnapshot() {
  const values = {};
  for (let i=0; i<localStorage.length; i++) {
    const key = localStorage.key(i);
    if (isBackupPreference(key)) values[key] = localStorage.getItem(key);
  }
  return portablePreferences(values);
}
async function request(url, body, key) {
  const response = await fetch(url, {
    method:"POST", cache:"no-store", signal:AbortSignal.timeout(120_000),
    headers:{"Content-Type":"application/json", ...(key && {"X-HA3D-Backup-Key":key})},
    body,
  });
  if (!response.ok) {
    const value = await response.json().catch(() => ({}));
    throw Error((response.status === 403 && key) ? "备份管理密钥不正确，或此实例未启用完整备份。" :
      value.message || value.error || `导入导出失败（HTTP ${response.status}）`);
  }
  return response;
}
export default function InstanceTransfer({ onBusy, onRestoreBusy }) {
  const [busy, setBusy] = React.useState(false),
    [message, setMessage] = React.useState(""),
    [incoming, setIncoming] = React.useState(null),
    [chooser, setChooser] = React.useState(false),
    [mode, setMode] = React.useState("redacted"),
    [key, setKey] = React.useState("");
  const file = React.useRef(null);
  React.useEffect(() => { onBusy(busy); }, [busy, onBusy]);

  async function download() {
    setBusy(true);
    try {
      if (mode === "full" && !window.isSecureContext)
        throw Error("完整备份需要通过 HTTPS 或 localhost 打开。");
      const response = await request("api/instance-backup/export", JSON.stringify({mode,browserPreferences:browserSnapshot()}), mode === "full" ? key : "");
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `3dhome-instance-${mode === "full" ? fullLabel : safeLabel}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`${mode === "full" ? fullLabel : safeLabel}备份已导出。`);
      setChooser(false);
    } catch (e) { setMessage(e.message); }
    finally { setKey(""); setBusy(false); }
  }
  async function restore() {
    setBusy(true);
    onRestoreBusy?.(true);
    try {
      if (incoming.full && !window.isSecureContext)
        throw Error("完整备份需要通过 HTTPS 或 localhost 恢复。");
      const body = new Blob(['{"confirm":true,"backup":', incoming.file, '}'], {type:"application/json"});
      const result = await (await request("api/instance-backup", body, incoming.full ? key : "")).json();
      try {
        for (const [k,v] of Object.entries(portablePreferences(result.browserPreferences))) localStorage.setItem(k,v);
      } catch {
        setIncoming(null);
        setMessage("实例已恢复，但部分显示偏好未能写入当前浏览器。请检查浏览器存储空间。");
        return;
      }
      window.location.reload();
    } catch (e) { setMessage(e.message); }
    finally { setKey(""); onRestoreBusy?.(false); setBusy(false); }
  }
  const keyInput = <label>备份管理密钥 <input type="password" autoComplete="off" disabled={busy} value={key} onChange={event=>setKey(event.target.value)} /></label>;
  return <section><h2>实例备份与恢复</h2>
    <div className="sys-split">
      <div className="sys-card"><h3>导出实例</h3><p>打包户型、设备、模型、控件、侧栏和当前浏览器的显示偏好。</p>
        <button disabled={busy} onClick={()=>{setIncoming(null);setMode("redacted");setKey("");setChooser(true);}}>导出备份</button></div>
      <div className="sys-card"><h3>导入实例</h3><p>选择备份、核对范围，再确认替换。</p>
        <button disabled={busy} onClick={()=>{setChooser(false);setKey("");file.current.click();}}>选择备份文件</button></div>
    </div>
    {chooser && <div className="instance-import-confirm" role="group" aria-label="选择备份版本">
      <h3>选择备份版本</h3>
      <label><input type="radio" name="instance-export-mode" checked={mode==="redacted"} onChange={()=>{setMode("redacted");setKey("");}} disabled={busy}/> 脱敏（推荐，不含 HA 和 Hermes 凭据）</label><br/>
      <label><input type="radio" name="instance-export-mode" checked={mode==="full"} onChange={()=>setMode("full")} disabled={busy}/> 含敏感信息（含应用保存的连接地址、Token 和 API Key）</label>
      {mode==="full" ? <p>文件不加密。请仅保存在可信设备，不要分享或上传。{keyInput}</p> :
        <p>含真实户型、绑定和自定义内容；请检查有没有手填在脚本、文本或素材里的隐私。</p>}
      <button disabled={busy || (mode==="full" && !key)} onClick={download}>确认导出</button>
      <button disabled={busy} onClick={()=>{setChooser(false);setKey("");}}>取消</button>
    </div>}
    <input ref={file} type="file" accept=".json,application/json" hidden onChange={async event=>{
      setIncoming(null);
      try {
        const f=event.target.files?.[0];
        if (!f) return;
        if (f.size > 128*1024*1024-26) throw Error("备份超过 128 MiB");
        const value=JSON.parse(await f.text());
        if (value.format!=="ha3d-instance-backup" || ![1,2].includes(value.version) || !Array.isArray(value.projects))
          throw Error("请选择实例备份文件");
        setIncoming({file:f,projectCount:value.projects.length,full:value.version===2 && value.mode==="full"});
        setMessage("已读取备份，请核对恢复范围。");
      } catch (error) { setMessage(error.message); }
      finally { event.target.value=""; }
    }} />
    {incoming && <div className="instance-import-confirm">
      <p>将恢复 {incoming.projectCount} 个户型及其配套资源，并替换当前业务设计。系统会先保留恢复前备份。</p>
      {incoming.full && <p>这份备份包含敏感连接凭据。只恢复可信来源。{keyInput}</p>}
      <button disabled={busy || (incoming.full && !key)} onClick={restore}>确认替换并恢复实例</button>
    </div>}
    <p role="status">{busy ? "处理中，请勿关闭页面。" : message}</p>
  </section>;
}
