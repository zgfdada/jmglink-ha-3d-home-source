import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { createSceneLightClicks, isSceneClick, isSceneLight, watchSceneTap } from "../apps/web/src/domain/scene-light-click.js";

function fixture() {
  const devices = [
    { id: "ceiling", entityId: "light.main", kind: "light" },
    { id: "strip", entityId: "switch.strip", kind: "switch", modelId: "switch.light.strip" },
    { id: "wall", entityId: "switch.wall", kind: "switch", modelId: "switch.wall",
      controlledLightFixtures: [{ id: "left" }, { id: "right" }] },
    { id: "washer", entityId: "switch.washer", kind: "light" },
    { id: "shade", entityId: "cover.window", kind: "cover" },
    { id: "socket", entityId: "switch.socket", kind: "switch", name: "灯光插座" },
  ];
  const project = { floors: [{ id: "floor", devices }] };
  const sent = [], notices = [];
  const state = {
    project,
    devices: [{ id: "appliance", name: "洗衣机", entityIds: ["switch.washer"] }],
    connection: { connected: true }, gatewayConnected: true,
    entities: Object.fromEntries(devices.map(({ entityId }) =>
      [entityId, { entityId, domain: entityId.split(".")[0], state: "off" }])),
    act: async (command) => { sent.push(command); },
  };
  const queue = createSceneLightClicks(() => state, (text) => notices.push(text));
  function pick(id, fixtureOf) {
    const { entityId } = devices.find(item => item.id === (fixtureOf ?? id));
    return { floorId: "floor", id, entityId, fixtureOf };
  }
  const click = (id, fixtureOf) => queue.click(project, pick(id, fixtureOf));
  return { state, project, pick, click, queue, sent, notices };
}

test("灯具、映射灯带和开关的子灯各发送一次 toggle，保留主开关本体的普通选中行为", async () => {
  const f = fixture();
  for (const [id, parent] of [["ceiling"], ["strip"], ["left", "wall"], ["right", "wall"]])
    f.click(id, parent);
  for (const id of ["wall", "washer", "shade", "socket"]) f.click(id);
  await flush();
  assert.deepEqual(f.sent, ["light.main", "switch.strip", "switch.wall", "switch.wall"].map(entityId =>
    ({ entityId, type: "toggle" })));
});

test("错误的摆位、父设备、楼层、不可用实体以及断开的网关均不能切灯", async () => {
  const f = fixture();
  const light = f.pick("ceiling");
  for (const selection of [null, { ...light, floorId: "other" }, { ...light, id: "wall" },
    { ...f.pick("left", "wall"), fixtureOf: "strip" }, f.pick("missing", "wall")])
    assert.equal(isSceneLight(f.project, selection, f.state.entities, f.state.devices), false);
  const entity = f.state.entities["light.main"];
  for (const patch of [{ state: "unavailable" }, { state: "unknown" }, { state: "offline" },
    { available: false }, { domain: "switch" }, { entityCategory: "diagnostic" }]) {
    f.state.entities["light.main"] = { ...entity, ...patch };
    f.click("ceiling");
  }
  f.state.entities["light.main"] = entity;
  f.state.connection.connected = false;
  f.click("ceiling");
  f.state.connection.connected = true;
  f.state.gatewayConnected = false;
  f.click("ceiling");
  f.state.gatewayConnected = true;
  await flush();
  assert.deepEqual(f.sent, []);
  assert.equal(f.notices.length, 2);
});

test("同一开关的两个灯位共享队列，其他灯不阻塞，快速连点不丢失", async () => {
  const f = fixture();
  const { promise, resolve } = Promise.withResolvers();
  f.state.act = async (command) => {
    f.sent.push(command);
    if (command.entityId === "switch.wall") await promise;
  };
  for (let i = 0; i < 8; i++) f.click(i % 2 ? "left" : "right", "wall");
  f.click("ceiling");
  await flush();
  assert.deepEqual(f.sent.map(c => c.entityId), ["switch.wall", "light.main"]);
  resolve();
  await flush();
  assert.equal(f.sent.filter(c => c.entityId === "switch.wall").length, 8);
});

test("切换场景、户型、断连或设备归属变化后取消未发出的切灯操作", async () => {
  for (const change of [
    f => f.queue.reset(),
    f => { f.state.project = { ...f.project }; },
    f => { f.state.gatewayConnected = false; },
    f => { f.state.devices = [{ id: "appliance", name: "洗碗机", entityIds: ["switch.strip"] }]; },
  ]) {
    const f = fixture();
    f.click("strip");
    change(f);
    await flush();
    assert.deepEqual(f.sent, []);
  }
});

test("一次操作失败后反馈错误，后续点击仍可执行", async () => {
  const f = fixture();
  let first = true;
  f.state.act = async (command) => {
    if (first) { first = false; throw Error("操作失败"); }
    f.sent.push(command);
  };
  f.click("ceiling");
  f.click("ceiling");
  await flush();
  assert.deepEqual(f.notices, ["操作失败"]);
  assert.deepEqual(f.sent, [{ type: "toggle", entityId: "light.main" }]);
});

test("模型仅接受主指针轻点，拖动、右键及第二根手指不触发", () => {
  assert.ok(isSceneClick({ delta: 0, button: 0 }));
  assert.ok(isSceneClick({ delta: 4, isPrimary: true }));
  for (const event of [{ delta: 5 }, { delta: 1, button: 2 }, { delta: 2, isPrimary: false }])
    assert.equal(isSceneClick(event), false);
});

test("仅 3D 主页接入自动切灯，编辑器保留独立的选取路径，桌面和移动端均保留原面板", async () => {
  const source = async name => readFile(new URL("../apps/web/src/app/" + name, import.meta.url), "utf8");
  const home = await source("home-view.js"), scene = await source("scene.js");
  assert.match(home, /onEntitySelect: Fs/);
  assert.match(home, /sceneInteractive = !isPlan && !lightSettingsOpen && !sceneSuspended && walkthrough.mode === "idle"/);
  assert.match(home, /simulateAction\(\{type: "toggle", entityId: id\}\);\s*return;\s*\}\s*lightClicks\.click/);
  assert.match(home, /entity: h, beamSelection, simulate/);
  assert.match(home, /entity: B, beamSelection, simulate:/);
  assert.match(scene, /editorSelection\.onPick\("device"[\s\S]{1,140}return;[\s\S]{1,110}!isSceneClick\(ae\)/);
  assert.match(scene, /if \(!n \|\| isSceneClick\(g\)\) E\(\)/);
  assert.doesNotMatch(scene, /lightClicks\.click/);
});

test("旋转后回到原点及双指缩放不误切灯，下一次正常点击恢复", () => {
  const valid = { current: false }, host = new EventTarget();
  const dispose = watchSceneTap(host, valid);
  const send = (type, x, id = 1) => host.dispatchEvent(Object.assign(new Event(type), {
    button: 0, clientX: x, clientY: 10, isPrimary: id === 1, pointerId: id,
  }));
  send("pointerdown", 10);
  send("pointermove", 40);
  send("pointerup", 10);
  assert.equal(valid.current, false);
  send("pointerdown", 10);
  send("pointerdown", 40, 2);
  send("pointerup", 10);
  assert.equal(valid.current, false);
  send("pointerdown", 10);
  send("pointerup", 11);
  assert.equal(valid.current, true);
  dispose();
  send("pointercancel", 11);
  assert.equal(valid.current, true);
});

test("主指针按下后，浏览器生成的 click 即使 isPrimary 为 false 也能选中设备", () => {
  const host = new EventTarget(), valid = { current: false };
  const dispose = watchSceneTap(host, valid);
  function fire(type, pointerType, isPrimary, { button = 0, x = 20, id = 1 } = {}) {
    const event = Object.assign(new Event(type), {
      pointerType, pointerId: id, button, isPrimary, clientX: x, clientY: 20,
    });
    host.dispatchEvent(event);
    return event;
  }
  for (const kind of ["mouse", "touch", "pen"]) {
    fire("pointerdown", kind, true);
    fire("pointerup", kind, true);
    const nativeEvent = fire("click", kind, false);
    assert.equal(isSceneClick({ nativeEvent, delta: 0, button: 0, isPrimary: false }), true, kind);
    assert.equal(valid.current, true);
    assert.equal(isSceneClick({ nativeEvent, delta: 5, button: 0 }), false);
    assert.equal(isSceneClick({ nativeEvent, delta: 0, button: 2 }), false);
  }
  dispose();
});

test("滑动返回原点、多指缩放、取消手势均不会通过面板或切灯检查", () => {
  const host = new EventTarget(), valid = { current: false };
  const dispose = watchSceneTap(host, valid);
  const fire = (type, x = 20, id = 1) => {
    const event = Object.assign(new Event(type), {
      pointerType: "touch", pointerId: id, button: 0, isPrimary: id === 1, clientX: x, clientY: 20,
    });
    host.dispatchEvent(event);
    return event;
  };
  for (const reject of [() => fire("pointermove", 40), () => fire("pointerdown", 40, 2), () => fire("pointercancel")]) {
    fire("pointerdown");
    reject();
    fire("pointerup");
    const nativeEvent = fire("click");
    assert.equal(valid.current, false);
    assert.equal(isSceneClick({ nativeEvent, delta: 0, button: 0, isPrimary: true }), false);
  }
  dispose();
});
