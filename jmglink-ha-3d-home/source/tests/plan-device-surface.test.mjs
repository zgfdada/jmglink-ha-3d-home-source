import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

// 只在内存中导出父页面的区域过滤函数，沿用实际设备识别与指令校验逻辑。
const app = new URL("../apps/web/src/app/", import.meta.url);
const mode = await readFile(new URL("plan-mode.jsx", app), "utf8");
const bundle = await build({
  stdin: {
    contents: mode + "\nexport { availableRows, usePlanDevices };",
    resolveDir: fileURLToPath(app),
    loader: "jsx",
  },
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  loader: { ".css": "empty" },
  external: ["../vendor/react.js", "../vendor/three.js"],
});

const floor = { scope: "floor", floorId: "f" };
const room = { ...floor, scope: "room", roomId: "living" };
function fixture() {
  let picked = null;
  const hooks = {
    useState: () => [picked, (value) => { picked = value; }],
    useRef: (current) => ({ current }),
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect() {},
  };
  const module = {};
  runInNewContext(bundle.outputFiles[0].text, {
    module, window: { location: { origin: "https://plan.test" } },
    require: () => ({ a: hooks }),
  });
  const { availableRows, usePlanDevices } = module.exports;
  const items = ["light.main", "switch.spots", "switch.power", "cover.shade", "light.other"];
  const devices = items.map((entityId) => ({
    entityId,
    kind: entityId === "cover.shade" ? "cover" : "light",
    roomId: entityId === "light.other" ? "study" : "living",
  }));
  const rooms = [{ id: "living" }, { id: "study" }];
  const project = { version: 1, floors: [{ id: "f", rooms, devices }] };
  const commands = [];
  const notices = [];
  const state = {
    project,
    entities: Object.fromEntries(items.map((entityId) =>
      [entityId, { entityId, domain: entityId.split(".")[0], state: "off" }])),
    devices: [{ id: "washer", name: "洗衣机", entityIds: ["switch.power"] }],
    connection: { connected: true },
    gatewayConnected: true,
    act: async (command) => { commands.push({ ...command }); },
  };
  const panel = usePlanDevices({
    store: { getState: () => state }, frame: { current: null }, project,
    rowsFor: availableRows, notify: (message) => notices.push(message),
  });
  panel.areaChanged(room);
  const inspect = (...ids) => panel.inspect(state, room, {
    version: 1, items: ids.map((entityId) => ({ entityId, floorIndex: 0 })),
  });
  return { panel, state, inspect, commands, notices, get picked() { return picked; } };
}

test("当前平面图发来的地面点击收起灯栏，不再次切灯，过期或其他窗口的消息无效", async () => {
  const { state, commands } = fixture();
  state.project.id = "test";
  const origin = "https://plan.test", child = {}, effects = [];
  let picked = null, receive;
  const hooks = {
    useState: initial => [initial, value => { if (initial === null) picked = value; }],
    useRef: current => ({ current }),
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useEffect: fn => effects.push(fn),
    createElement(tag, props) {
      if (tag === "iframe") props.ref.current = { contentWindow: child };
    },
  };
  const module = {};
  runInNewContext(bundle.outputFiles[0].text, {
    module, AbortController, fetch: async () => ({ ok: false }),
    window: {
      location: { origin },
      addEventListener(type, handler) { if (type === "message") receive = handler; },
      removeEventListener() {},
    },
    require: () => ({ a: hooks }),
  });
  const store = Object.assign(select => select(state), { getState: () => state });
  module.exports.PlanHome({ store, project: state.project, onArea() {} });
  const cleanup = effects.map(fn => fn());
  const send = (type, payload, source = child) => receive({
    origin, source,
    data: { channel: "home3d:plan", type, payload: { projectId: "test", version: 1, ...payload } },
  });
  await send("area", room);
  await send("inspect", { items: [{ entityId: "light.main", floorIndex: 0 }] });
  await flush();
  assert.equal(picked.target.light, true);
  await send("dismiss-device", { version: 0 });
  await send("dismiss-device", {}, {});
  assert.equal(picked.target.light, true);
  await send("dismiss-device", {});
  assert.equal(picked, null);
  await flush();
  assert.deepEqual(commands, [{ type: "toggle", entityId: "light.main" }]);
  for (const dispose of cleanup) dispose?.();
});

test("单击灯具只切换一次，普通墙壁开关带的灯也可直接切换", async () => {
  const f = fixture();
  for (const id of ["light.main", "switch.spots"]) {
    f.inspect(id);
    assert.equal(f.picked.target.light, true);
    await flush();
  }
  assert.deepEqual(f.commands, [
    { type: "toggle", entityId: "light.main" },
    { type: "toggle", entityId: "switch.spots" },
  ]);
});

test("重叠设备等待选择，窗帘和误放成灯的洗衣机开关仅打开面板", async () => {
  const f = fixture();
  f.inspect("light.main", "switch.spots");
  assert.equal(f.picked.target, null);
  assert.equal(f.picked.items.length, 2);
  for (const id of ["cover.shade", "switch.power"]) {
    f.inspect(id);
    assert.equal(f.picked.target.entityId, id);
    assert.equal(f.picked.target.light, false);
  }
  await flush();
  assert.deepEqual(f.commands, []);
});

test("离线、网关断开或设备不属于当前区域时不发送指令", async () => {
  const f = fixture();
  f.inspect("light.other");
  assert.equal(f.picked, null);
  f.state.project.floors[0].devices.push({ entityId: "light.other", kind: "light", roomId: "living" });
  f.inspect("light.other");
  assert.equal(f.picked, null);
  f.state.entities["light.main"].available = false;
  f.inspect("light.main");
  await flush();
  f.state.gatewayConnected = false;
  f.inspect("switch.spots");
  await flush();
  assert.deepEqual(f.commands, []);
  assert.ok(f.notices.some((text) => text.includes("未连接")));
});

test("灯具排队期间若登记为家电，发送前重新核对并取消切换", async () => {
  const f = fixture();
  f.inspect("switch.spots");
  assert.equal(f.picked.target.light, true);
  f.state.devices = [{ id: "dishwasher", name: "洗碗机", entityIds: ["switch.spots"] }];
  await flush();
  assert.deepEqual(f.commands, []);
  assert.equal(f.notices.length, 1);
});

test("同一盏灯的连续点击串行执行，切换区域后取消还未发送的操作", async () => {
  const f = fixture();
  let release;
  const blocked = new Promise((resolve) => { release = resolve; });
  const act = f.state.act;
  f.state.act = async (command) => { await act(command); await blocked; };
  for (let i = 0; i < 8; i++) f.inspect("light.main");
  await flush();
  assert.equal(f.commands.length, 1);
  release();
  await flush();
  assert.equal(f.commands.length, 8);
  assert.ok(f.commands.every((c) => c.type === "toggle" && c.entityId === "light.main"));
  f.inspect("light.main");
  f.panel.areaChanged(floor);
  await flush();
  assert.equal(f.picked, null);
  assert.equal(f.commands.length, 8);
});
