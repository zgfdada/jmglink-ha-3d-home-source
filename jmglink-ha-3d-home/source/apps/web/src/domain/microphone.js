export function inputs(list) {
  return list.filter(
    (d) =>
      d.kind === "audioinput" &&
      d.deviceId &&
      !["default", "communications"].includes(d.deviceId),
  );
}
export function pick(list, previous = "") {
  const available = inputs(list);
  if (!previous || previous === "auto") return "auto";
  return available.find((d) => d.deviceId === previous)?.deviceId || "";
}
export function stop(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}
// Resolve the default alias at press time. Never reuse the physical ID from a previous turn.
export async function capture(devices, id = "auto", signal) {
  if (!id) throw new DOMException("No input", "NotFoundError");
  let requested = id;
  if (id === "auto") {
    const list = await devices.enumerateDevices();
    requested = list.some(
      (d) => d.kind === "audioinput" && d.deviceId === "default",
    )
      ? "default"
      : null;
  }
  signal?.throwIfAborted();
  const stream = await devices.getUserMedia({
    video: false,
    audio: requested ? { deviceId: { exact: requested } } : true,
  });
  const track = stream.getAudioTracks()[0];
  if (
    signal?.aborted ||
    !track ||
    track.readyState !== "live" ||
    (id !== "auto" && track.getSettings().deviceId !== id)
  ) {
    stop(stream);
    throw new DOMException("Audio device mismatch", "NotFoundError");
  }
  return stream;
}
export function db(samples) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.max(-90, 10 * Math.log10(sum / samples.length));
}
export function supportsInputTrack(browser) {
  const { userAgent = "", mediaDevices } = browser.navigator ?? {};
  // Older engines silently ignore the track argument and open another device.
  const chromium = Number(/Chrome\/(\d+)/.exec(userAgent)?.[1]);
  return (
    !!mediaDevices?.getUserMedia &&
    !!mediaDevices?.enumerateDevices &&
    chromium >= 135 &&
    !/Android/i.test(userAgent)
  );
}
export function watchLevel(stream, report) {
  let context, frame;
  function close() {
    if (frame != null) cancelAnimationFrame(frame);
    context?.close().catch(() => {});
    context = null;
  }
  try {
    context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let last = -Infinity;
    function tick(time) {
      if (!context) return;
      if (time - last >= 65 && context.state === "running") {
        analyser.getFloatTimeDomainData(samples);
        report(db(samples));
        last = time;
      }
      frame = requestAnimationFrame(tick);
    }
    context.resume().then(() => {
      if (context) frame = requestAnimationFrame(tick);
    }, close);
  } catch {
    close();
  }
  return close;
}
