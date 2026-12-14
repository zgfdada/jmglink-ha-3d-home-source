import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { VoiceAssistant, registerVoiceAssistantRoutes } from "../apps/server/src/voice-assistant/VoiceAssistant.js";

const identity = {
  requestId: "test_audio_request_12345",
  clientSessionId: "test_audio_session_12345",
};
const audio = { format: "webm", data: Buffer.from("synthetic microphone fixture").toString("base64") };
const Max = 2 * 1024 * 1024;
const input = (clip = audio) => ({ ...identity, audio: clip });
const answer = (transcript = "把音量调整到百分之五") =>
  Response.json({ choices: [{ message: { content: "模拟回复" } }], transcript });

async function fixture(t, fetchImpl, provider = "hermes") {
  const assistant = new VoiceAssistant(null, {
    provider,
    hermes: { baseUrl: "https://gateway.invalid", apiKey: "fixture", model: "test", timeoutSeconds: 30 },
  }, { processConversation: assert.fail, runAssistPipeline: assert.fail }, fetchImpl);
  const app = Fastify();
  await registerVoiceAssistantRoutes(app, assistant);
  t.after(() => app.close());
  const post = (action, payload, headers) =>
    app.inject({ method: "POST", url: "/api/voice-assistant/" + action, payload, headers });
  return { assistant, post };
}

test("Hermes 仅转发录音，网关鉴权、语音格式、转写回显和指令编号不丢失", async (t) => {
  const calls = [];
  const { post, assistant } = await fixture(t, async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return answer();
  });
  for (const format of ["webm", "ogg", "mp4", "wav"]) {
    const clip = { ...audio, format };
    const requestId = identity.requestId + format;
    const r = await post("message", { ...input(clip), requestId });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), { provider: "hermes", text: "模拟回复", transcript: "把音量调整到百分之五" });
    const { url, opts, body } = calls.at(-1);
    assert.equal(url, "https://gateway.invalid/v1/chat/completions");
    assert.equal(opts.headers.Authorization, "Bearer fixture");
    assert.equal(opts.redirect, "error");
    assert.equal(body.request_id, requestId);
    assert.deepEqual(body.messages, [{ role: "user", content: [{ type: "input_audio", input_audio: clip }] }]);
  }
  assert.equal(calls.length, 4);
  for (const entry of assistant.requests.values()) {
    assert.match(entry.fingerprint, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(entry).includes(audio.data));
  }
  assert.ok(!JSON.stringify([...assistant.sessions]).includes(audio.data));
});

test("文字和音频二选一，拒绝无效格式、非规范 Base64 和伪造字段", async (t) => {
  let calls = 0;
  const { post, assistant } = await fixture(t, async () => { calls++; return answer(); });
  for (const payload of [
    identity, input(null), input([audio]), { ...input(), text: "开灯" }, { ...identity, text: "  " },
    input({ ...audio, format: "txt" }), input({ ...audio, url: "https://invalid.invalid" }),
    ...["", "====", "a", "AAA", "AB==", "AA==\n", "_-==", "data:audio/webm;base64,IA==", 1234, ["AAAA"]]
      .map((data) => input({ ...audio, data })),
  ]) {
    const r = await post("start", payload);
    assert.ok([400, 422].includes(r.statusCode), r.body);
    assert.ok(!r.body.includes(audio.data));
  }
  assert.equal(calls, 0);
  assert.equal(assistant.requests.size, 0);
});

test("音频路由限制 2 MiB 原音，边界、同长 Base64 超限和超大请求体均正确处理", async (t) => {
  let calls = 0;
  const { post } = await fixture(t, async () => { calls++; return answer(); });
  for (const bytes of [Max + 1, Max + 2, Max + 30000]) {
    const r = await post("message", input({ format: "wav", data: Buffer.alloc(bytes).toString("base64") }));
    assert.equal(r.statusCode, 413);
    assert.match(r.json().error, /2 MiB/);
  }
  const ok = await post("message", input({ format: "wav", data: Buffer.alloc(Max).toString("base64") }));
  assert.equal(ok.statusCode, 200);
  assert.equal(calls, 1);
});

test("外站音频请求与 HA 模式录音不会转给网关", async (t) => {
  let calls = 0;
  const { post } = await fixture(t, async () => { calls++; return answer(); });
  const plain = await fixture(t, async () => { calls++; return answer(); }, "ha");
  for (const route of ["start", "message"]) {
    const cross = await post(route, input(), { origin: "https://other.invalid", "sec-fetch-site": "cross-site" });
    assert.equal(cross.statusCode, 403);
    const rejected = await plain.post(route, input());
    assert.equal(rejected.statusCode, 422);
    assert.match(rejected.json().error, /Hermes/);
  }
  assert.equal(calls, 0);
});

test("同编号原音不重发，内容或格式变化返回 409，转写期间任务登记滞后能正常恢复", async (t) => {
  const pending = Promise.withResolvers();
  let starts = 0;
  const { post } = await fixture(t, async (url) => {
    if (url.endsWith("/chat/completions")) { starts++; return pending.promise; }
    return new Response(null, { status: 404 });
  });
  const start = () => post("start", input());
  assert.equal((await start()).json().state, "accepted");
  assert.equal((await start()).json().state, "accepted");
  for (const changed of [input({ ...audio, format: "ogg" }), input({ ...audio, data: "QQ==" }), { ...identity, text: "其他内容" }]) {
    assert.equal((await post("start", changed)).statusCode, 409);
  }
  assert.equal((await post("interaction", identity)).json().state, "running");
  pending.resolve(answer("音量 5%"));
  await new Promise(setImmediate);
  const result = (await post("interaction", identity)).json();
  assert.equal(result.state, "completed");
  assert.deepEqual(result.result, { provider: "hermes", text: "模拟回复", transcript: "音量 5%" });
  await start();
  assert.equal(starts, 1);
});

test("网关 413 与 422 的错误中文可辨，无原音、上游错误或重复发送", async (t) => {
  for (const status of [413, 422]) {
    let calls = 0;
    const { post } = await fixture(t, async () => {
      calls++;
      return Response.json({ error: "private " + audio.data }, { status });
    });
    const r = await post("message", input());
    assert.equal(r.statusCode, status);
    assert.match(r.json().error, status === 413 ? /录音.*(超|过)/ : /转写/);
    const result = (await post("interaction", identity)).json();
    assert.equal(result.state, "failed");
    assert.equal(result.error, r.json().error);
    assert.ok(!result.error.includes("private") && !result.error.includes(audio.data));
    assert.equal((await post("message", input())).statusCode, status);
    assert.equal(calls, 1);
  }
});

test("旧式文字请求保留原协议，不混入音频转写", async (t) => {
  const seen = [];
  const { post } = await fixture(t, async (_url, opts) => { seen.push(JSON.parse(opts.body)); return answer(); });
  const r = await post("message", { ...identity, text: "  测试  " });
  assert.deepEqual(r.json(), { provider: "hermes", text: "模拟回复" });
  assert.deepEqual(seen[0].messages, [{ role: "user", content: "测试" }]);
});
