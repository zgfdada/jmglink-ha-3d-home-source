import test from "node:test";
import assert from "node:assert/strict";
import { createPushToTalk } from "../apps/web/src/domain/push-to-talk.js";
function setup() {
  const events = [],
    status = [],
    words = [],
    calls = [];
  let resolve, reject;
  const grant = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const track = {
    kind: "audio",
    readyState: "live",
    enabled: true,
    stop() {
      this.readyState = "ended";
      events.push("closed");
    },
  };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  const r = {
    start(...args) {
      calls.push(args);
    },
    stop() {
      events.push("stop");
    },
    abort() {
      events.push("abort");
    },
  };
  const controller = createPushToTalk({
    createRecognition: () => r,
    openMicrophone: () => grant,
    onSubmit: (t) => words.push(t),
    onStatus: (s) => status.push(s),
  });
  const allow = async () => {
    resolve(stream);
    await grant;
    await Promise.resolve();
  };
  return { r, controller, allow, reject, track, calls, events, status, words };
}
test("选择设备后只向识别器传入所选的音轨，松开且最终回调后只发送一次", async () => {
  const { controller: c, allow, r, track, words, calls } = setup();
  c.start();
  assert.equal(calls.length, 0);
  await allow();
  assert.equal(calls[0][0], track);
  r.onstart();
  r.onaudiostart?.();
  r.onresult({
    results: [Object.assign([{ transcript: "测试一二三" }], { isFinal: true })],
  });
  assert.deepEqual(words, []);
  c.release();
  assert.equal(track.enabled, false);
  const done = r.onend;
  done();
  done();
  assert.deepEqual(words, ["测试一二三"]);
  assert.equal(track.readyState, "ended");
  assert.equal(c.busy, false);
});
test("等待授权时松开不会启动迟来的识别或泄漏音轨", async () => {
  const { controller: c, allow, track, words, calls, status } = setup();
  c.start();
  c.release();
  await allow();
  assert.equal(calls.length, 0);
  assert.equal(c.busy, false);
  assert.equal(track.readyState, "ended");
  assert.deepEqual(words, []);
  assert.match(status.at(-1), /重新按住/);
});
test("切页、取消和识别故障都关闭音轨并清除聆听提示", async () => {
  for (const why of ["cancel", "network", "no-speech"]) {
    const { controller: c, allow, r, track, words, status } = setup();
    c.start();
    await allow();
    r.onstart();
    const end = r.onend;
    if (why === "cancel") c.cancel();
    else r.onerror({ error: why });
    end();
    assert.equal(c.busy, false);
    assert.equal(track.readyState, "ended");
    assert.deepEqual(words, []);
    assert.doesNotMatch(status.at(-1), /正在聆听/);
  }
});
test("语音尚未启动时松开不会把中间文本当作结果", async () => {
  const { controller: c, allow, r, track, words, status } = setup();
  c.start();
  await allow();
  c.release();
  assert.equal(c.busy, false);
  assert.equal(track.readyState, "ended");
  assert.deepEqual(words, []);
  assert.match(status.at(-1), /重新按住/);
});
test("选定设备无法使用时不回落到默认设备", async () => {
  const { controller: c, reject, calls, status } = setup();
  c.start();
  if (calls.length) assert.fail("silent default");
  reject(Object.assign(new Error("missing"), { name: "OverconstrainedError" }));
  await new Promise((r) => setImmediate(r));
  assert.equal(c.busy, false);
  assert.equal(calls.length, 0);
  assert.match(status.at(-1), /设备/);
});
test("浏览器只有临时文本时不当成指令，释放输入", async () => {
  const { controller: c, allow, r, track, words } = setup();
  c.start();
  await allow();
  r.onstart();
  r.onaudiostart?.();
  r.onresult({
    results: [Object.assign([{ transcript: "测试" }], { isFinal: false })],
  });
  c.release();
  r.onend();
  assert.equal(track.readyState, "ended");
  assert.deepEqual(words, []);
});
test("识别超时、设备断开时不发送，采集、音量监测和计时器全部释放", async () => {
  for (const action of ["end", "cancel", "disconnect", "timeout"]) {
    let stream,
      stopped = 0,
      cleanup = 0,
      sent = 0,
      timers = new Map();
    const r = {
      start() {
        this.onstart();
        this.onaudiostart?.();
      },
      abort() {},
      stop() {},
    };
    const track = {
      readyState: "live",
      stop() {
        stopped++;
      },
    };
    const c = createPushToTalk({
      createRecognition: () => r,
      openMicrophone: async () =>
        (stream = { getAudioTracks: () => [track], getTracks: () => [track] }),
      onAudio: () => () => cleanup++,
      onSubmit: () => sent++,
      setTimer: (fn, delay) => {
        timers.set(fn, delay);
        return fn;
      },
      clearTimer: (id) => timers.delete(id),
    });
    c.start();
    await new Promise((r) => setImmediate(r));
    if (action === "disconnect") track.onended?.();
    else if (action === "timeout") {
      for (const cb of [...timers.keys()]) cb();
    } else if (action === "cancel") c.cancel();
    else {
      r.onend();
      c.release();
    }
    assert.equal(stopped, 1);
    assert.equal(cleanup, 1);
    assert.equal(sent, 0);
    assert.equal(c.busy, false);
    assert.equal(timers.size, 0);
  }
});
test("收到最终结果即能证明已有音频，缺少 audiostart 事件也不会漏发", async () => {
  const { controller: c, allow, r, track, words } = setup();
  c.start();
  await allow();
  r.onstart();
  r.onresult({
    results: [
      Object.assign([{ transcript: "测试语音输入" }], { isFinal: true }),
    ],
  });
  c.release();
  r.onend?.();
  assert.equal(track.readyState, "ended");
  assert.deepEqual(words, ["测试语音输入"]);
});

test("识别器已启动，但浏览器在松开后才给最终文字，仍只发送一次", async () => {
  const { controller: c, allow, r, track, words } = setup();
  c.start();
  await allow();
  r.onstart();
  const lateEnd = r.onend;
  c.release();
  r.onresult?.({ results: [Object.assign([{ transcript: "晚到的文字" }], { isFinal: true })] });
  lateEnd();
  lateEnd();
  assert.deepEqual(words, ["晚到的文字"]);
  assert.equal(track.readyState, "ended");
});
