// Hermes uses the captured stream. No recognition service is contacted here.
export const TAIL_MS = 420;
export const MAX_MS = 30000;
export const MAX_BYTES = 2 * 1024 * 1024;
const formats = new Map([
  ["audio/webm", "webm"], ["audio/ogg", "ogg"],
  ["audio/mp4", "mp4"], ["audio/wav", "wav"], ["audio/x-wav", "wav"],
]);
function formatOf(mime) {
  return formats.get(mime?.split(";", 1)[0].trim().toLowerCase());
}
function encoding(Recorder) {
  if (typeof Recorder !== "function") return null;
  if (typeof Recorder.isTypeSupported !== "function") return {};
  const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus",
    "audio/ogg", "audio/mp4", "audio/wav"].find((type) => Recorder.isTypeSupported(type));
  return mimeType ? { mimeType } : null;
}
async function encode(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (typeof bytes.toBase64 === "function") return bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x4000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(binary);
}
export function createGatewayRecording({
  openMicrophone, onSubmit, onAudio = () => {}, onListening = () => {}, onStatus = () => {},
  Recorder = globalThis.MediaRecorder, now = () => performance.now(),
  setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let current = null;
  function releaseInput(s) {
    if (!s.stream) return;
    const stream = s.stream;
    s.stream = null;
    const track = stream.getAudioTracks()[0];
    if (track) track.onended = null;
    try { s.stopMeter?.(); } catch {}
    s.stopMeter = null;
    stream.getTracks().forEach((t) => t.stop());
    onListening(false);
  }
  function close(s) {
    if (current !== s) return;
    current = null;
    s.abort.abort();
    clearTimer(s.limit);
    clearTimer(s.tail);
    clearTimer(s.timeout);
    const r = s.recorder;
    if (r) {
      r.ondataavailable = r.onerror = r.onstop = null;
      if (r.state !== "inactive") try { r.stop(); } catch {}
    }
    releaseInput(s);
    s.parts.length = 0;
  }
  function fail(s, message) {
    if (current !== s) return;
    close(s);
    onStatus(message);
  }
  async function complete(s) {
    if (current !== s || s.converting) return;
    if (!s.finishing || !s.released) return fail(s, "录音意外中断，请重新按住");
    s.converting = true;
    releaseInput(s);
    if (!s.size) return fail(s, "未录到音频，请重新按住");
    const mime = s.parts[0].type || s.recorder.mimeType || s.mimeType;
    const format = formatOf(mime);
    if (!format) return fail(s, "浏览器录音格式不支持，请改用文字");
    const blob = new Blob(s.parts, { type:mime });
    let data;
    try { data = await encode(blob); }
    catch { return fail(s, "录音读取失败，请重试"); }
    if (current !== s) return;
    close(s); // release the lock before the form's synchronous busy check
    onSubmit({ data, format }, { blob, durationMs:s.durationMs });
  }
  const tooLong = "录音超过 30 秒，已取消，请分段说";
  function stop(s) {
    if (current !== s || s.finishing) return;
    s.durationMs = Math.max(0, now() - s.started);
    if (s.durationMs > MAX_MS) return fail(s, tooLong);
    s.finishing = true;
    clearTimer(s.limit);
    onStatus("正在整理录音…");
    s.timeout = setTimer(() => fail(s, "录音处理超时，请重试"), 5000);
    try { s.recorder.stop(); }
    catch { return fail(s, "录音已中断，请重试"); }
    releaseInput(s);
  }
  async function begin(s, options) {
    try {
      const stream = await openMicrophone(s.abort.signal);
      if (current !== s) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      s.stream = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== "live") throw new Error("unavailable");
      track.onended = () => fail(s, "麦克风已断开，请重新选择设备");
      s.stopMeter = onAudio(stream);
      const recorder = new Recorder(stream, { ...options, audioBitsPerSecond:64000 });
      s.recorder = recorder;
      s.mimeType = options.mimeType;
      recorder.ondataavailable = ({ data }) => {
        if (current !== s || s.converting || !data?.size) return;
        s.size += data.size;
        if (s.size > MAX_BYTES) return fail(s, "录音超过 2 MiB，已取消，请缩短语音");
        s.parts.push(data);
      };
      recorder.onstop = () => complete(s);
      recorder.onerror = () => fail(s, "录音失败，请重试或改用文字");
      recorder.start(1000);
      if (current !== s) return;
      s.started = now();
      clearTimer(s.limit);
      s.limit = setTimer(() => fail(s, tooLong), MAX_MS);
      onListening(true);
      onStatus("正在录音，松开结束…");
    } catch (error) {
      const messages = {
        NotAllowedError:"麦克风访问被拒绝，请检查浏览器权限",
        NotFoundError:"找不到麦克风，请检查输入设备",
        OverconstrainedError:"选中的设备不可用，请重新选择麦克风",
        NotSupportedError:"浏览器录音格式不支持，请改用文字",
      };
      fail(s, messages[error?.name] || "无法开始录音，请检查麦克风或使用安全连接");
    }
  }
  return {
    get busy() { return current !== null; },
    start() {
      if (current) return false;
      const options = encoding(Recorder);
      if (!options) {
        onStatus("此浏览器不支持录制所需音频，请改用文字");
        return false;
      }
      const s = { parts:[], size:0, abort:new AbortController() };
      current = s;
      onStatus("正在打开麦克风…");
      s.limit = setTimer(() => fail(s, "麦克风授权超时，请重新按住"), MAX_MS);
      begin(s, options);
      return true;
    },
    release() {
      const s = current;
      if (!s || s.released) return;
      s.released = true;
      if (s.started === undefined) return fail(s, "麦克风还没就绪，请重新按住，看到录音提示再说话");
      const remaining = MAX_MS - (now() - s.started);
      if (remaining <= 0) return fail(s, tooLong);
      onStatus("正在收录尾音…");
      // Reserve a little headroom for scheduling jitter near the 30 second limit.
      if (remaining <= 80) stop(s);
      else s.tail = setTimer(() => stop(s), Math.min(TAIL_MS, remaining - 80));
    },
    cancel() {
      if (current) fail(current, "已取消录音");
    },
  };
}
