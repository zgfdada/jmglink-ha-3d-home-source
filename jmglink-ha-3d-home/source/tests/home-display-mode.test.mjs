import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { ProjectStore } from "../apps/server/src/projects/ProjectStore.js";
import { registerDisplayMode } from "../apps/server/src/routes/displayMode.js";
import { DEFAULT_PLAN_THEME, isPlanTheme } from "../packages/schema/src/plan-theme.js";
import {
  createModeGesture, fetchDisplayMode, newerDisplayMode, saveDisplayMode,
} from "../apps/web/src/domain/display-mode.js";

const endpoint = "/api/home/display-mode";
const initial = { defaultDisplayMode: "3d", planTheme: "green", version: 0 };
const saved = { defaultDisplayMode: "2d", planTheme: "green", version: 1 };

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "home-display-mode-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const events = [];
  function start() {
    const app = Fastify();
    const projectStore = new ProjectStore(join(dataDir, "projects"));
    registerDisplayMode(app, {
      dataDir, projectStore, gateway: { broadcast: event => events.push(event) },
    });
    t.after(() => app.close());
    return {
      get: () => app.inject({ url: endpoint }),
      put: (payload, tag) => app.inject({
        method: "PUT", url: endpoint, headers: tag ? { "if-match": tag } : {},
        payload,
      }),
    };
  }
  return { dataDir, file: join(dataDir, "home-display-mode.json"), events, start, ...start() };
}

test("没有显示配置时默认 3D 和绿色，读取和无效写入不生成文件", async t => {
  const { get, put, dataDir, events } = await fixture(t);
  const first = await get();
  assert.deepEqual(first.json(), initial);
  assert.equal(first.headers.etag, '"0"');
  assert.equal(first.headers["cache-control"], "no-store");
  assert.equal((await put({ defaultDisplayMode: "2d" })).statusCode, 428);
  assert.equal((await put({ planTheme: "blue" })).statusCode, 428);
  assert.equal((await put({ defaultDisplayMode: "2d" }, "0")).statusCode, 400);
  for (const payload of [
    {}, { defaultDisplayMode: "vr" }, { defaultDisplayMode: "2d", projectId: "test" },
    { planTheme: "green", defaultDisplayMode: "2d" }, { planTheme: "blue", version: 0 }, { color: "blue" },
  ]) assert.equal((await put(payload, '"0"')).statusCode, 400);
  assert.deepEqual((await put({ defaultDisplayMode: "3d" }, '"0"')).json(), initial);
  assert.deepEqual((await put({ planTheme: "green" }, '"0"')).json(), initial);
  assert.deepEqual(await readdir(dataDir), []);
  assert.deepEqual(events, []);
});

test("主题只接受四种预设和六位十六进制颜色，不转换非字符串值", async t => {
  const { put, dataDir, events } = await fixture(t);
  assert.equal(DEFAULT_PLAN_THEME, "green");
  for (const theme of ["green", "blue", "violet", "orange", "#000000", "#aB12Cd"])
    assert.ok(isPlanTheme(theme));
  for (const planTheme of [
    "Blue", "red", " green", "#fff", "#00000000", "#12345g", "aabbcc", "#aabbcc\n",
    "", null, true, 123456, ["#aabbcc"], { color: "green" },
  ]) {
    assert.equal(isPlanTheme(planTheme), false);
    assert.equal((await put({ planTheme }, '"0"')).statusCode, 400);
  }
  assert.deepEqual(await readdir(dataDir), []);
  assert.deepEqual(events, []);
});

test("旧文件缺少主题时按绿色读取且不改写，修改主题和模式相互保留，重启后仍可读", async t => {
  const { put, get, start, file, events } = await fixture(t);
  const legacy = JSON.stringify({ defaultDisplayMode: "2d", version: 7 });
  await writeFile(file, legacy);
  assert.deepEqual((await get()).json(), { ...saved, version: 7 });
  assert.equal((await put({ planTheme: "green" }, '"7"')).headers.etag, '"7"');
  assert.equal(await readFile(file, "utf8"), legacy);
  const custom = { ...saved, planTheme: "#a1b2c3", version: 8 };
  const result = await put({ planTheme: "#A1b2C3" }, '"7"');
  assert.deepEqual(result.json(), custom);
  assert.equal(result.headers.etag, '"8"');
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), custom);
  const other = start();
  assert.deepEqual((await other.get()).json(), custom);
  assert.deepEqual((await other.put({ planTheme: "#A1B2C3" }, '"8"')).json(), custom);
  const stale = await other.put({ defaultDisplayMode: "3d" }, '"7"');
  assert.equal(stale.statusCode, 409);
  assert.deepEqual(stale.json().current, custom);
  const next = { ...custom, defaultDisplayMode: "3d", version: 9 };
  assert.deepEqual((await other.put({ defaultDisplayMode: "3d" }, '"8"')).json(), next);
  const final = { ...next, planTheme: "violet", version: 10 };
  assert.deepEqual((await put({ planTheme: "violet" }, '"9"')).json(), final);
  assert.deepEqual((await start().get()).json(), final);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), final);
  assert.deepEqual(events, [custom, next, final].map(payload => ({ type: "home.display_mode_updated", payload })));
});

test("并发保存只有一次生效，重复保存不广播，重建服务后仍读取同一默认值", async t => {
  const { put, start, file, dataDir, events } = await fixture(t);
  const results = await Promise.all([put({ defaultDisplayMode: "2d" }, '"0"'), put({ defaultDisplayMode: "2d" }, '"0"')]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409]);
  assert.deepEqual(results.find(r => r.statusCode === 409).json().current, saved);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), saved);
  assert.deepEqual(await readdir(dataDir), ["home-display-mode.json"]);
  const other = start();
  assert.deepEqual((await other.get()).json(), saved);
  assert.equal((await other.put({ defaultDisplayMode: "2d" }, '"1"')).headers.etag, '"1"');
  assert.deepEqual(events, [{ type: "home.display_mode_updated", payload: saved }]);
  assert.deepEqual((await other.put({ defaultDisplayMode: "3d" }, '"1"')).json(), { ...initial, version: 2 });
  assert.equal(events.length, 2);
});

test("模式和主题同时写入同一版本时只接受一个请求，另一个收到完整的新配置", async t => {
  const { put, get, events } = await fixture(t);
  const results = await Promise.all([put({ planTheme: "blue" }, '"0"'), put({ defaultDisplayMode: "2d" }, '"0"')]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409]);
  const winner = results[0].statusCode === 200 ? { ...initial, planTheme: "blue", version: 1 } : saved;
  assert.deepEqual(results.find(r => r.statusCode === 200).json(), winner);
  assert.deepEqual(results.find(r => r.statusCode === 409).json().current, winner);
  assert.deepEqual((await get()).json(), winner);
  assert.deepEqual(events, [{ type: "home.display_mode_updated", payload: winner }]);
});

test("配置文件损坏时禁止覆盖，修复后写队列可以继续使用", async t => {
  const { put, get, file, events } = await fixture(t);
  for (const content of ["{}", "{", JSON.stringify({ ...initial, planTheme: null }),
    JSON.stringify({ ...initial, planTheme: "red" })]) {
    await writeFile(file, content);
    assert.equal((await get()).statusCode, 500);
    assert.equal((await put({ defaultDisplayMode: "2d" }, '"0"')).statusCode, 500);
    assert.equal((await put({ planTheme: "orange" }, '"0"')).statusCode, 500);
    assert.equal(await readFile(file, "utf8"), content);
  }
  assert.deepEqual(events, []);
  await writeFile(file, JSON.stringify(initial));
  assert.deepEqual((await put({ defaultDisplayMode: "2d" }, '"0"')).json(), saved);
});

test("单击仅预览，双击同一按钮才保存一次，关闭菜单后取消待处理操作", () => {
  let timer;
  const gesture = createModeGesture({
    schedule(fn, ms) { assert.ok(ms > 0); timer = fn; return fn; },
    cancel(id) { assert.equal(id, timer); timer = undefined; },
  });
  const calls = [];
  const click = (mode, x = 25) => gesture.click(mode, { clientX: x, clientY: 10, detail: 1 },
    (...args) => calls.push(args));
  click("2d");
  assert.deepEqual(calls, []);
  timer();
  click("2d");
  click("2d", 27);
  assert.equal(timer, undefined);
  click("3d");
  click("2d");
  timer();
  click("3d");
  click("3d", 60);
  timer();
  click("2d");
  gesture.reset();
  assert.equal(timer, undefined);
  assert.deepEqual(calls, [["2d", false], ["2d", true], ["2d", false], ["3d", false]]);
});

test("保存冲突时显示服务端新值，旧响应和无效通知不覆盖新值", async t => {
  const updates = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "./api/home/display-mode");
    assert.equal(options.headers["If-Match"], '"0"');
    assert.deepEqual(JSON.parse(options.body), { defaultDisplayMode: "2d" });
    return Response.json({ current: saved }, { status: 409 });
  });
  await assert.rejects(saveDisplayMode("2d", initial, next => updates.push(next)), /再次双击/);
  assert.deepEqual(updates, [saved]);
  assert.equal(newerDisplayMode(saved, initial), saved);
  assert.equal(newerDisplayMode(saved, { version: 2, defaultDisplayMode: "other" }), saved);
});

test("读取失败不盲写，写入失败时保留原来的默认标记", async t => {
  const methods = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    methods.push(options.method ?? "GET");
    return new Response(null, { status: 503 });
  });
  assert.equal(await fetchDisplayMode(), null);
  await assert.rejects(saveDisplayMode("2d", null, assert.fail), /无法读取/);
  await assert.rejects(saveDisplayMode("2d", initial, assert.fail), /未能保存/);
  assert.deepEqual(methods, ["GET", "GET", "PUT"]);
});
