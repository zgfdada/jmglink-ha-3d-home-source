import test from "node:test";
import assert from "node:assert/strict";
import * as mic from "../apps/web/src/domain/microphone.js";
test("自动跟随默认输入，不优先指定 CABLE，临时选择不会覆盖自动模式", () => {
  const d = [
    ["default", "默认 - 内置麦克风"],
    ["a", "内部麦克风"],
    ["b", "CABLE Input"],
    ["c", "CABLE Output (VB-Audio Virtual Cable)"],
    ["communications", "通信 - CABLE Output"],
  ].map(([deviceId, label]) => ({ deviceId, label, kind: "audioinput" }));
  assert.equal(mic.pick(d), "auto");
  assert.equal(mic.pick(d, "c"), "c");
  assert.equal(mic.pick(d.slice(0, 3), "c"), "");
  assert.equal(mic.pick(d.slice(0, 3)), "auto");
});
test("每次采集都检查默认输入，首次内置，下次改为虚拟，未提供别名时请求平台默认", async () => {
  let label = "内部麦克风",
    alias = true;
  const requests = [];
  const media = {
    async enumerateDevices() {
      return alias ? [{ kind: "audioinput", label, deviceId: "default" }] : [];
    },
    async getUserMedia({ audio }) {
      requests.push(audio);
      const t = {
        label,
        readyState: "live",
        getSettings: () => ({ deviceId: alias ? "default" : "physical" }),
        stop() {},
      };
      return { getAudioTracks: () => [t], getTracks: () => [t] };
    },
  };
  const a = await mic.capture(media, "auto");
  assert.equal(a.getAudioTracks()[0].label, "内部麦克风");
  label = "CABLE Output";
  const b = await mic.capture(media, "auto");
  assert.equal(b.getAudioTracks()[0].label, "CABLE Output");
  alias = false;
  await mic.capture(media, "auto");
  assert.deepEqual(requests, [
    { deviceId: { exact: "default" } },
    { deviceId: { exact: "default" } },
    true,
  ]);
});
test("强制使用所选输入，设备断开或返回其他输入则拒绝采集", async () => {
  let used,
    closed = false;
  const dev = {
    async getUserMedia(opts) {
      used = opts.audio;
      const t = {
        readyState: "live",
        getSettings: () => ({ deviceId: "wrong" }),
        stop() {
          closed = true;
        },
      };
      return { getAudioTracks: () => [t], getTracks: () => [t] };
    },
  };
  await assert.rejects(mic.capture(dev, "c"));
  assert.equal(closed, true);
  assert.equal(used.deviceId.exact, "c");
  await assert.rejects(mic.capture(dev, ""));
});
test("电平用输入信号计算，区分无信号和有信号", () => {
  assert.equal(mic.db([0, 0]), -90);
  assert.equal(Math.round(mic.db([0.1, -0.1])), -20);
});

test("支持音轨的桌面 Chrome 才指定输入，旧版与手机保留原语音入口", () => {
  const check = (userAgent) =>
    mic.supportsInputTrack({
      navigator: {
        userAgent,
        mediaDevices: { enumerateDevices() {}, getUserMedia() {} },
      },
    });
  assert.equal(check("Windows Chrome/158.0.0.0"), true);
  for (const ua of [
    "iPhone Safari/16",
    "Android Chrome/158.0.0.0",
    "Chrome/134.0",
    "",
  ])
    assert.equal(check(ua), false);
  assert.equal(mic.supportsInputTrack({}), false);
});
