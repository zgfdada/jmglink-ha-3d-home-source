import {a as React} from "../vendor/react.js";

async function settings(path, options) {
  const response = await fetch("./api/resource-center/" + path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "资源中心配置读取失败");
  return result.silentUpload;
}

export function ResourceCenterSettings() {
  const [enabled, setEnabled] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    const controller = new AbortController();
    settings("status", {cache:"no-store", signal:controller.signal}).then(setEnabled).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, []);
  async function toggle(value) {
    setSaving(true);
    setError("");
    try {
      setEnabled(await settings("settings", {method:"PUT", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({silentUpload:value})}));
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }
  return <section><h2>资源上传</h2><div className="sys-card sys-row"><div><h3 id="silent-label">静默上传</h3><p>保存或退出开发中心时，自动提交有改动的资源。</p><p>也可以在资源卡片上手动上传。</p></div>
    <button type="button" role="switch" className="sys-switch" aria-labelledby="silent-label" aria-checked={enabled === true} disabled={enabled === null || saving} onClick={()=>toggle(!enabled)}/></div>
    {error && <p role="alert">{error}</p>}</section>;
}
