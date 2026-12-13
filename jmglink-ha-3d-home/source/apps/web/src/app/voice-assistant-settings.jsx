import { a as React } from "../vendor/react.js";
import "../styles/voice-assistant-settings.css";

import { callVoiceAssistant as call } from "../domain/voice-assistant-api.js";

import { capture, inputs, pick, stop, supportsInputTrack, watchLevel } from "../domain/microphone.js";

function MicrophoneCheck({ inputDevice }) {
  const [options, setOptions] = React.useState([]);
  const [selected, setSelected] = React.useState(inputDevice.current);
  const [message, setMessage] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const active = React.useRef(null);
  const meter = React.useRef(null);

  function finish(note) {
    const run = active.current;
    if (!run) return;
    active.current = null;
    run.abort.abort();
    clearTimeout(run.timer);
    run.closeMeter?.();
    stop(run.stream);
    if (meter.current) meter.current.value = 0;
    setTesting(false);
    setMessage(note || (run.peak == null
      ? "检测结束，未获取到音量"
      : run.peak < -60 ? "信号很弱，请检查当前输入设备"
      : "检测结束，最高音量 " + Math.round(run.peak) + " dBFS"));
  }
  React.useEffect(() => {
    let mounted = true;
    const media = navigator.mediaDevices;
    function refresh() {
      media.enumerateDevices().then((items) => {
        if (mounted) setOptions(inputs(items));
      }).catch(() => {});
    }
    function onVisibility() {
      if (document.hidden) finish("已停止检测");
    }
    refresh();
    media.addEventListener("devicechange", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted = false;
      media.removeEventListener("devicechange", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      finish();
    };
  }, []);

  async function check() {
    if (active.current) return finish();
    const run = { abort: new AbortController() };
    active.current = run;
    setTesting(true);
    setMessage("正在打开麦克风，请允许使用…");
    run.timer = setTimeout(() => finish("麦克风未就绪，请授权后再试"), 20000);
    try {
      const media = navigator.mediaDevices;
      const stream = await capture(media, selected, run.abort.signal);
      if (active.current !== run) return stop(stream);
      run.stream = stream;
      clearTimeout(run.timer);
      run.timer = setTimeout(() => finish(), 10000);
      const track = stream.getAudioTracks()[0];
      track.onended = () => {
        if (active.current === run) finish("麦克风已断开，请重新选择");
      };
      setMessage("实际输入 · " + (track.label || "默认麦克风"));
      run.closeMeter = watchLevel(stream, (db) => {
        run.peak = Math.max(run.peak ?? -90, db);
        if (meter.current) meter.current.value = Math.max(0, 60 + db);
      });
      const devices = await media.enumerateDevices();
      if (active.current === run) setOptions(inputs(devices));
    } catch (error) {
      if (active.current === run) finish(error.name === "NotAllowedError"
        ? "麦克风访问被拒绝，请检查浏览器权限"
        : "无法访问此设备，请检查麦克风或切回自动");
    }
  }

  return (
    <section className="va-input-check" aria-label="麦克风检测">
      <label>
        麦克风
        <select disabled={testing} value={selected} onChange={(event) => {
          inputDevice.current = event.target.value;
          setSelected(event.target.value);
          setMessage("");
        }}>
          <option value="auto">自动 · 跟随默认麦克风</option>
          {!pick(options, selected) && <option value={selected} disabled>当前设备不可用</option>}
          {options.map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || "麦克风 " + (index + 1)}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button type="button" onClick={check}>{testing ? "停止检测" : "检测音量 · 10 秒"}</button>
        <meter ref={meter} min="0" max="60" aria-label="麦克风实时音量" />
      </div>
      {message && <p role="status">{message}</p>}
      <small>检测只显示音量。手动选择仅本页生效，刷新后恢复自动。</small>
    </section>
  );
}

export function VoiceAssistantSettings({
  inputDevice,
  menuOpen,
  closeMenu,
  onConfigChange,
}) {
  const [open, setOpen] = React.useState(false);
  const [config, setConfig] = React.useState(null);
  const [pipelines, setPipelines] = React.useState([]);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const dialog = React.useRef(null);
  const load = async () => {
    try {
      const data = await call("config");
      setConfig({ ...data, hermes: { ...data.hermes, apiKey: "" } });
      setDirty(false);
      onConfigChange(data);
    } catch (error) {
      setMessage(error.message);
    }
  };
  React.useEffect(() => {
    load();
  }, []);
  React.useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [open]);
  const edit = (name, value) => {
    setDirty(true);
    setMessage("");
    setConfig((c) => ({ ...c, [name]: value }));
  };
  const editHermes = (name, value) => {
    setDirty(true);
    setMessage("");
    setConfig((c) => ({ ...c, hermes: { ...c.hermes, [name]: value } }));
  };
  const start = async () => {
    closeMenu();
    setOpen(true);
    setMessage("");
    await load();
    try {
      const r = await fetch("./api/ha/assist-pipelines");
      if (r.ok) setPipelines((await r.json()).pipelines ?? []);
    } catch {}
  };
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage("正在保存…");
    try {
      const { apiKeyConfigured, ...hermes } = config.hermes;
      const payload = {
        provider: config.provider,
        pipelineId: config.pipelineId,
        playback: config.playback,
        hermes,
        clearApiKey: Boolean(config.clearApiKey),
      };
      const result = await call("config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setConfig({ ...result, hermes: { ...result.hermes, apiKey: "" } });
      setDirty(false);
      onConfigChange(result);
      setMessage("配置已保存");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setBusy(true);
    setMessage("正在测试连接…");
    try {
      const result = await call("test", { method: "POST" });
      setMessage(
        result.message +
          (result.target
            ? ` · @${result.target.botUsername} · 会话 ${result.target.chatId}${result.target.threadId ? " / 话题 " + result.target.threadId : ""}`
            : ""),
      );
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {menuOpen && (
        <div className="va-context" role="menu" aria-label="语音助手菜单">
          <button role="menuitem" onClick={start}>
            语音助手配置
          </button>
        </div>
      )}
      {open && (
        <dialog
          ref={dialog}
          className="va-dialog"
          aria-labelledby="va-title"
          onCancel={() => setOpen(false)}
        >
          <header>
            <h2 id="va-title">语音助手配置</h2>
            <button
              type="button"
              aria-label="关闭语音助手配置"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </header>
          <p>
            长按说话或输入文字，由所选助手理解并执行。右键麦克风图标可再次打开配置。
          </p>
          {inputDevice && supportsInputTrack(window) && <MicrophoneCheck inputDevice={inputDevice} />}
          {!config ? (
            <p>配置加载失败，请关闭后重试。</p>
          ) : (
            <form onSubmit={save}>
              <fieldset disabled={busy}>
                <label>
                  执行助手
                  <select
                    value={config.provider}
                    onChange={(e) => edit("provider", e.target.value)}
                  >
                    <option value="ha">Home Assistant 语音助手</option>
                    <option value="hermes">
                      Hermes · 复用 Telegram Bot 会话
                    </option>
                  </select>
                </label>
                {config.provider === "ha" ? (
                  <section>
                    <label>
                      HA 助手
                      <select
                        value={config.pipelineId}
                        onChange={(e) => edit("pipelineId", e.target.value)}
                      >
                        <option value="">HA 默认助手</option>
                        {config.pipelineId &&
                          !pipelines.some(
                            (p) => p.id === config.pipelineId,
                          ) && (
                            <option value={config.pipelineId}>
                              {config.pipelineId}
                            </option>
                          )}
                        {pipelines.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name || p.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>使用现有 HA 连接，无需另填 HA Token。</p>
                    <p><a href="./agent-skills/ha3d-ha-assistant.zip" download>下载 HA 语音助手连接 skill 包</a> · <a href="./agent-skills/ha3d-ha-assistant/SKILL.md" target="_blank" rel="noreferrer">查看 skill 文档</a></p>
                  </section>
                ) : (
                  <section>
                    <p>
                      指令进入网关绑定的现有 TG
                      会话，共用上下文与控制工具，回复同时显示在 TG
                      和本页面。这里连接的是会话共享网关，不是 Telegram Bot
                      API。
                    </p>
                    <p><a href="./agent-skills/ha3d-hermes-telegram.zip" download>下载 Hermes 通道连接 skill 包</a> · <a href="./agent-skills/ha3d-hermes-telegram/SKILL.md" target="_blank" rel="noreferrer">查看 skill 文档</a></p>
                    <label>
                      共享网关地址
                      <input
                        type="url"
                        required
                        value={config.hermes.baseUrl}
                        placeholder="http://hermes.example.com:8645"
                        onChange={(e) => editHermes("baseUrl", e.target.value)}
                      />
                    </label>
                    <label>
                      网关访问密钥
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={config.hermes.apiKey}
                        placeholder={
                          config.hermes.apiKeyConfigured
                            ? "已保存；留空保持原密钥"
                            : "填写网关密钥（不是 TG Bot Token）"
                        }
                        onChange={(e) => editHermes("apiKey", e.target.value)}
                      />
                    </label>
                    <label className="va-check">
                      <input
                        type="checkbox"
                        checked={Boolean(config.clearApiKey)}
                        onChange={(e) => edit("clearApiKey", e.target.checked)}
                      />
                      清除已保存密钥（需切回 HA 后保存）
                    </label>
                    <label>
                      网关配置标识
                      <input
                        required
                        maxLength={128}
                        value={config.hermes.model}
                        onChange={(e) => editHermes("model", e.target.value)}
                      />
                    </label>
                    <label>
                      等待回复（秒）
                      <input
                        type="number"
                        min="10"
                        max="300"
                        required
                        value={config.hermes.timeoutSeconds}
                        onChange={(e) =>
                          editHermes("timeoutSeconds", Number(e.target.value))
                        }
                      />
                    </label>
                  </section>
                )}
                <section className="va-playback">
                  <label className="va-check"><input type="checkbox"
                    checked={Boolean(config.playback?.enabled)}
                    onChange={(e) => edit("playback", { ...config.playback, enabled: e.target.checked })} />
                    自动语音播报回复与选择问题
                  </label>
                  <label>播报音量 · {Math.round((config.playback?.volume ?? 0.6) * 100)}%
                    <input type="range" min="0" max="100" step="5"
                      value={Math.round((config.playback?.volume ?? 0.6) * 100)}
                      onChange={(e) => edit("playback", { ...config.playback, volume: Number(e.target.value) / 100 })} />
                  </label>
                  <small>使用浏览器／系统中文语音，音量还受系统音量影响。开始录音时停止播报。</small>
                </section>
                <footer>
                  <button type="submit">保存配置</button>
                  <button type="button" disabled={dirty} onClick={test}>
                    测试已保存连接
                  </button>
                  <button type="button" onClick={() => setOpen(false)}>
                    关闭
                  </button>
                </footer>
                {dirty && <small>配置有修改，请先保存，再测试连接。</small>}
              </fieldset>
            </form>
          )}
          {message && (
            <p className="va-result" role="status">
              {message}
            </p>
          )}
        </dialog>
      )}
    </>
  );
}
