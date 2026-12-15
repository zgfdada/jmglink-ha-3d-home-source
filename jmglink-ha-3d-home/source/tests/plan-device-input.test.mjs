import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { draw, legend } from "../apps/web/src/app/plan2d/device-map.js";
import { planMarkerLayout } from "../apps/web/src/app/plan2d/marker-layout.js";

const root = new URL("../apps/web/src/app/plan2d/", import.meta.url);
// 仅替换模块边界。事件处理、消息序列化和列表筛选沿用实际子页代码。
async function script(file) {
  const source = await readFile(new URL(file, root), "utf8");
  return source.replace(/^import .*;$/gm, "").replace(/^export /gm, "");
}
const ui = await script("plan-ui.js");
const panels = await script("scope-panels.js");
test("旋转手机时房间菜单以切换布局后的按钮位置对齐", () => {
  const menu = { style: {}, offsetWidth: 148, offsetHeight: 220 };
  const events = {};
  let nextFrame;
  const button = {
    bounds: { left: 211, top: 74, bottom: 108 },
    getBoundingClientRect() { return this.bounds; },
  };
  runInNewContext(ui + "\nmenuTrigger = button;", {
    button,
    document: { documentElement: { clientWidth: 844 }, addEventListener() {} },
    window: { addEventListener(type, cb) { events[type] = cb; } },
    map: { addEventListener() {} },
    $: selector => selector === "#scopeChoices" ? menu : { addEventListener() {} },
    ResizeObserver: class { observe() {} },
    bindMapNavigation() {},
    innerHeight: 390,
    requestAnimationFrame(cb) { nextFrame = cb; },
  });
  events.resize();
  button.bounds = { left: 420, top: 8, bottom: 43 };
  nextFrame();
  assert.equal(menu.style.top, "49px");
  assert.equal(menu.style.left, "420px");
});

const lamp = {
  id: "strip", entityId: "light.strip", name: "灯带", floorIndex: 0, roomId: "r",
  kind: "light", controlType: "light", fixture: true, x: 1, y: 1,
};
const cover = {
  id: "shade", entityId: "cover.shade", name: "纱帘", floorIndex: 0, roomId: "r",
  kind: "cover", controlType: "cover", x: 1, y: 1,
};
const room = { id: "r", name: "客厅" };
const project = {
  id: "test", version: 7,
  floors: [{ name: "一层", rooms: [room], roomsById: new Map([["r", room]]), namesByLamp: new Map() }],
};

function fixture(items = [lamp], scope = "floor", elementFromPoint = () => event({ room: "r" }).target) {
  const sent = [], events = {}, entered = [];
  const groups = planMarkerLayout({ items, px: 40 });
  let navigation;
  const context = {
    map: {
      contains: (node) => !!node,
      addEventListener(type, listener) {
        const previous = events[type];
        events[type] = (e) => { previous?.(e); listener(e); };
      },
    },
    document: { addEventListener() {}, elementFromPoint },
    window: { addEventListener() {}, scrollY: 40 },
    location: { origin: "https://plan.invalid" },
    parent: { postMessage(message) { sent.push(structuredClone(message)); } },
    $: () => ({ addEventListener() {} }),
    ResizeObserver: class { observe() {} },
    bindMapNavigation(options) { navigation = options; },
    performance: { now: () => 100 },
    sample: { project, groups, lamp, scope, entered },
  };
  const inspectDevices = runInNewContext(ui + `
    project = sample.project;
    scope = sample.scope;
    goRoom = id => sample.entered.push(id);
    groups = sample.groups;
    visibleLamps = [sample.lamp];
    inspectDevices;
  `, context);
  return { sent, events, navigation, groups, inspectDevices, entered };
}

function event(dataset, key, repeat = false) {
  const target = {
    dataset,
    closest(selector) {
      return selector.startsWith("button") || Object.keys(dataset).some(k => selector.includes("[data-" + k + "]"))
        ? this : null;
    },
    hasAttribute(name) { return Object.hasOwn(dataset, name.slice(5)); },
    getBoundingClientRect() { return { top: 24, height: 20 }; },
  };
  return { target, key, repeat, preventDefault() { this.prevented = true; } };
}

test("图标、灯带和键盘每次只请求一次设备面板，拖动和按键重复不切灯", () => {
  const { sent, events, navigation, groups } = fixture();
  const points = {};
  draw(points, groups, 40, 0);
  assert.match(points.innerHTML, /aria-controls="plan-light-dock"/);
  navigation.suppress(true);
  events.click(event({ group: "0" }));
  assert.equal(sent.length, 0);
  events.click(event({ group: "0" }));
  assert.equal(sent.length, 1);
  events.click(event({ path: "0" }));
  assert.equal(sent.length, 2);
  for (const key of ["Enter", " "]) {
    const before = sent.length;
    events.keydown(event({ group: "0" }, key));
    assert.equal(sent.length, before + 1);
    events.keydown(event({ group: "0" }, key, true));
    assert.equal(sent.length, before + 1);
  }
  for (const message of sent) {
    assert.deepEqual(message, {
      channel: "home3d:plan", type: "inspect",
      payload: {
        projectId: "test", version: 7, anchorY: 74,
        items: [{ id: "strip", entityId: "light.strip", floorIndex: 0, name: "灯带", roomName: "一层 / 客厅" }],
      },
    });
  }
});

test("956×440 过廊灯上方落点被浏览器吸附到筒灯，仍按地面处理", () => {
  const ground = event({ room: "r" }).target, bulb = event({ group: "0" }).target;
  const { sent, events } = fixture([lamp], "floor", (x, y) =>
    Math.hypot(x - 416.42, y - 260.69) <= 11.74 ? bulb : ground);
  const center = { clientX: 416, clientY: 261 };
  const click = { target: bulb, pointerType: "touch", detail: 1, ...center };
  for (const [clientX, clientY] of [[427, 242], [416, 246], [426, 251], [416, 261]]) {
    const point = { clientX, clientY };
    events.pointerdown({ ...click, isPrimary: true });
    events.touchstart({ touches: [point] });
    events.pointerup(click);
    events.touchend({ changedTouches: [point] });
    events.click(click);
  }
  assert.deepEqual(sent.map(m => m.type), ["dismiss-device", "dismiss-device", "dismiss-device", "inspect"]);
});

test("按下与抬起不同点位、手势取消和多指操作都不能切灯，下一次点按仍正常", () => {
  const bulb = event({ group: "0" }).target, other = event({ group: "1" }).target;
  const { sent, events } = fixture([lamp], "floor", x => x === 20 ? bulb : other);
  const tap = { target: bulb, isPrimary: true, clientX: 20, clientY: 30, pointerType: "touch", detail: 1 };
  events.pointerdown(tap);
  events.pointerup({ ...tap, clientX: 35 });
  events.click(tap);
  events.pointerdown(tap);
  events.pointercancel(tap);
  events.click(tap);
  events.touchstart({ touches: [tap, tap] });
  events.touchend({ changedTouches: [tap] });
  events.click(tap);
  assert.deepEqual(sent, []);
  events.pointerdown(tap);
  events.pointerup(tap);
  events.click(tap);
  assert.deepEqual(sent.map(m => m.type), ["inspect"]);
});

test("点在另一个设备上时按实际落点打开，不响应合成点击指定的灯", () => {
  const shade = event({ group: "1" }).target;
  const { sent, events } = fixture([lamp, { ...cover, x: 4 }], "floor", () => shade);
  const tap = { ...event({ group: "0" }), pointerType: "touch", clientX: 71, clientY: 29 };
  events.touchstart({ touches: [tap] });
  events.touchend({ changedTouches: [tap] });
  events.click(tap);
  assert.deepEqual(sent.map(m => m.payload.items[0].entityId), ["cover.shade"]);
});

test("楼层和房间单击地面只收起设备栏，拖动和点地图外沿不触发", () => {
  for (const scope of ["floor", "room"]) {
    const { sent, events, navigation, entered } = fixture([lamp], scope);
    navigation.suppress(true);
    events.click(event({ room: "r" }));
    events.click(event({}));
    assert.equal(sent.length, 0);
    events.click(event({ room: "r" }));
    assert.deepEqual(sent, [{
      channel: "home3d:plan", type: "dismiss-device", payload: { projectId: "test", version: 7 },
    }]);
    assert.deepEqual(entered, []);
  }
});

test("单击地面收起设备栏后，鼠标双击和触屏双击依然进入房间", () => {
  const mouse = fixture();
  mouse.events.click(event({ room: "r" }));
  mouse.events.dblclick(event({ room: "r" }));
  assert.deepEqual(mouse.entered, ["r"]);
  const touch = fixture();
  const tap = () => touch.events.click({
    ...event({ room: "r" }), pointerType: "touch", clientX: 36, clientY: 28,
  });
  tap();
  assert.equal(touch.sent[0]?.type, "dismiss-device");
  assert.deepEqual(touch.entered, []);
  tap();
  assert.deepEqual(touch.entered, ["r"]);
});

test("灯和窗帘重叠时保留两个候选设备，不默认操作第一个", () => {
  const { sent, events, groups } = fixture([lamp, cover]);
  const points = {};
  draw(points, groups, 40, 0);
  assert.equal(groups.length, 1);
  assert.match(points.innerHTML, /aria-controls="plan-device-popup"/);
  events.click(event({ group: "0" }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "inspect");
  assert.deepEqual(sent[0].payload.items.map(i => i.entityId), ["light.strip", "cover.shade"]);
});

test("全屋卡片整行只有一个入口，翻页和筛选后仍选中正确设备", () => {
  const { sent, inspectDevices } = fixture();
  const result = {}, input = {};
  const host = { querySelector: s => ({ ".sp-results": result, input })[s] };
  const ctx = {
    scope: "home", inventory: [lamp, cover], project, inspectDevices,
    getState: item => ({ on: true, value: item === lamp ? 64 : 32 }),
  };
  const browser = runInNewContext(panels + "\nbrowser;", {});
  browser(host, "home", [0, 1], ctx, 1);
  function clickCard() {
    const buttons = result.innerHTML.match(/<button[^>]*data-act=[^>]+>/g);
    assert.equal(buttons.length, 1);
    assert.match(buttons[0], /data-act="inspect"/);
    const i = buttons[0].match(/data-i="(\d+)"/)[1];
    const repeated = event({ act: "inspect", i }, "Enter", true);
    result.onkeydown(repeated);
    assert.ok(repeated.prevented);
    result.onclick(event({ act: "inspect", i }));
  }
  clickCard();
  result.onclick(event({ page: "1" }));
  assert.equal(sent.length, 1);
  clickCard();
  input.value = "纱帘";
  input.oninput();
  clickCard();
  assert.deepEqual(sent.map(m => [m.type, m.payload.items[0].entityId]), [
    ["inspect", "light.strip"], ["inspect", "cover.shade"], ["inspect", "cover.shade"],
  ]);
});

function legendNode() {
  const name = {}, summary = {}, types = {};
  return {
    setAttribute() {},
    querySelector(selector) {
      return { ".key-scope strong": name, ".key-scope small": summary, ".key-types": types }[selector];
    },
    get summary() { return summary.textContent; },
    get html() { return types.innerHTML; },
  };
}

test("区域图例沿用点位计数，开关下的多灯分别统计，状态未知和离线不计作关灯", () => {
  const node = legendNode();
  const states = new Map([
    ["switch.spots", { state: "on" }],
    ["light.desk", { state: "off" }],
    ["light.missing", { state: "unknown" }],
    ["light.unavailable", { state: "off", available: false }],
  ]);
  const items = ["switch.spots", "switch.spots", "light.desk", "light.missing", "light.unavailable"]
    .map((entityId) => ({ ...lamp, entityId, positioned: true }));
  legend(node, [...items, { ...cover, positioned: true }], "客厅", false, states);
  assert.equal(node.summary, "6 个点位");
  assert.match(node.html, /dm-light marker-on".*?已开灯光<small>2</);
  assert.match(node.html, /dm-light".*?未开灯光<small>1</);
  assert.match(node.html, /灯光状态未知<small>2</);
  assert.match(node.html, /窗帘<small>1</);
  legend(node, [cover], "客厅", false, states);
  assert.doesNotMatch(node.html, /灯光/);
});

test("全屋图例按登记设备统计，收到实时状态和断连通知后立即刷新", () => {
  const node = legendNode();
  const context = {
    map: { addEventListener() {} },
    document: { addEventListener() {} },
    window: { addEventListener() {}, planDeviceMarkers: { legend }, renderScopePanels() {} },
    $: (selector) => selector === ".device-key" ? node : { addEventListener() {} },
    ResizeObserver: class { observe() {} },
    bindMapNavigation() {},
    lamp: { ...lamp },
  };
  const update = runInNewContext(ui + `
    project = { inventory: [lamp, lamp], homeInventory: [lamp] };
    visibleEntities = new Set([lamp.entityId]);
    entityMap = new Map([[lamp.entityId, { state: "off" }]]);
    connected = true;
    renderPanels();
    (state) => {
      if (!state) { connected = false; renderPanels(); }
      else refreshStates({ changed: [{ entityId: lamp.entityId, state }], removed: [] });
    };
  `, context);
  assert.equal(node.summary, "1 台登记设备");
  assert.match(node.html, /已开灯光<small>0<.*未开灯光<small>1</);
  update("on");
  assert.match(node.html, /已开灯光<small>1<.*未开灯光<small>0</);
  assert.doesNotMatch(node.html, /状态未知/);
  update(null);
  assert.match(node.html, /已开灯光<small>0<.*未开灯光<small>0<.*灯光状态未知<small>1</);
});

function legacyTouchTap(events, x, y = 30) {
  const point = { clientX: x, clientY: y };
  const click = { ...event({ room: "r" }), ...point, detail: 1 };
  const pointer = { ...click, pointerType: "touch", isPrimary: true };
  events.pointerdown(pointer);
  events.touchstart({ touches: [point] });
  events.pointerup(pointer);
  events.touchend({ changedTouches: [point] });
  events.click(click); // Legacy MouseEvent: no pointerType or sourceCapabilities
}

test("two verified touch contacts enter the room even if click is a MouseEvent", () => {
  const { events, entered } = fixture();
  legacyTouchTap(events, 30);
  assert.deepEqual(entered, []);
  legacyTouchTap(events, 34);
  assert.deepEqual(entered, ["r"]);
});

test("cancelled touch with no click breaks the ground tap sequence", () => {
  const { events, entered } = fixture();
  legacyTouchTap(events, 30);
  events.touchstart({ touches: [{ clientX: 30, clientY: 30 }] });
  events.touchcancel({});
  legacyTouchTap(events, 32);
  assert.deepEqual(entered, []);
  legacyTouchTap(events, 33);
  assert.deepEqual(entered, ["r"]);
});

test("two separate rooms or distant taps do not enter a room", () => {
  const first = event({ room: "r" }).target;
  const second = event({ room: "other" }).target;
  const { events, entered } = fixture([lamp], "floor", x => x >= 50 ? second : first);
  for (const x of [49, 51, 82, 10]) legacyTouchTap(events, x);
  assert.deepEqual(entered, []);
});

test("two plain mouse clicks without a touch contact are not synthesized as a double tap", () => {
  const { events, entered } = fixture();
  const click = { ...event({ room: "r" }), clientX: 30, clientY: 30, detail: 1 };
  events.click(click);
  events.click(click);
  assert.deepEqual(entered, []);
  events.dblclick(click);
  assert.deepEqual(entered, ["r"]);
});
