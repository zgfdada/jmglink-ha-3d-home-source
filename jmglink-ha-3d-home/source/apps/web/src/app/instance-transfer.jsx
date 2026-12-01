import { a as React } from "../vendor/react.js";
export default function InstanceTransfer({ onBusy }) {
  const [busy, setBusy] = React.useState(false),
    [message, setMessage] = React.useState(""),
    [incoming, setIncoming] = React.useState(null);
  const file = React.useRef(null);
  React.useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  async function request(method, body) {
    const response = await fetch("api/instance-backup", {
      method,
      signal: AbortSignal.timeout(120_000),
      headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const value = await response.json().catch(() => ({}));
      throw Error(value.message || value.error || `导入导出失败（HTTP ${response.status}）`);
    }
    return method === 'GET' ? response.blob() : response.json();
  }
  async function download() {
    setBusy(true);
    try {
      const value = await request("GET");
      const url = URL.createObjectURL(
        value,
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `3dhome-instance-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("全局备份已导出");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    setBusy(true);
    try {
      await request("POST", { backup: incoming, confirm: true });
      setMessage("导入成功，正在重新载入实例");
      window.location.reload();
    } catch (e) {
      setMessage(e.message);
      setBusy(false);
    }
  }
  return (
    <section><h2>实例备份与恢复</h2>
      <div className="sys-split"><div className="sys-card"><h3>导出实例</h3><p>打包全部户型、设备、模型素材、控件库与侧栏布局。</p><button disabled={busy} onClick={download}>导出备份</button></div>
      <div className="sys-card"><h3>导入实例</h3><p>选择备份文件，核对恢复范围后再确认替换。</p><button disabled={busy} onClick={()=>file.current.click()}>选择备份文件</button></div></div>
      <p>备份保留实体绑定。HA 和 Hermes 的地址、密钥与登录状态需在恢复后重新配置。</p>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            setIncoming(null);
            try {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 128 * 1024 * 1024) throw Error("备份超过 128MB");
              const value = JSON.parse(await f.text());
              if (
                value.format !== "ha3d-instance-backup" ||
                value.version !== 1 ||
                !Array.isArray(value.projects)
              )
                throw Error("请选择完整实例备份文件");
              setIncoming(value);
              setMessage("已读取，请核对恢复范围");
            } catch (err) {
              setMessage(err.message);
            }
            e.target.value = "";
          }}
        />
        {incoming && (
          <div className="instance-import-confirm">
            <p>
              将恢复 {incoming.projects.length}{" "}
              个户型及配套资源，替换当前全部业务设计。当前内容会保留恢复前备份。
            </p>
            <button disabled={busy} onClick={restore}>
              确认替换并恢复完整实例
            </button>
          </div>
        )}

        <p role="status">{busy ? "处理中，请勿关闭页面。" : message}</p>
      </section>
  );
}
