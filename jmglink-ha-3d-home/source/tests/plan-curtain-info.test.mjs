import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";

// 与平面图使用相同的模块，Skill 的 Markdown 作为文本导入。
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../apps/web/src/app/plan2d/panel-bindings.js", import.meta.url))],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "bindings",
  loader: { ".md": "text" },
});
const context = {};
runInNewContext(bundle.outputFiles[0].text, context);
const { curtainReading, create } = context.bindings;
const entity = (current_position, state = "open") => ({ state, attributes: { current_position } });

test("窗帘开度按设备上报值显示，支持端点和运动状态", () => {
  for (const [value, state, status] of [
    [0, "closed", "全关"],
    [100, "open", "全开"],
    [50, "open", "开度"],
    ["23.5", "opening", "正在打开"],
    [63, "closing", "正在合上"],
  ]) {
    const reading = curtainReading(entity(value, state), true);
    assert.equal(reading.position, Number(value));
    assert.equal(reading.status, status);
  }
});

test("无有效开度、设备离线或连接中断时不展示推算值或旧值", () => {
  for (const value of [undefined, null, false, NaN, Infinity, " ", "12%", -1, 101, "0;display:none"]) {
    const reading = curtainReading(entity(value), true);
    assert.equal(reading.position, null);
    assert.equal(reading.status, "开度未知");
  }
  for (const [device, connected, expected] of [
    [entity(45), false, "连接中断"],
    [undefined, true, "离线"],
    [{ ...entity(45), available: false }, true, "离线"],
    [entity(45, "unknown"), true, "状态未知"],
    [entity(45, "unavailable"), true, "离线"],
  ]) {
    const reading = curtainReading(device, connected);
    assert.equal(reading.position, null);
    assert.equal(reading.status, expected);
  }
});

test("同一窗帘的多个摆位只产生一个数据源，另一扇的更新不影响它", () => {
  const room = { id: "room", name: "书房" };
  const floor = { id: "floor", name: "一层" };
  const entries = ["cover.a", "cover.b", "cover.a"].map((entityId) => ({
    entityId, floorIndex: 0, roomId: room.id, controlType: "cover", kind: "cover",
  }));
  const states = new Map([["cover.a", entity(68)], ["cover.b", entity(24)]]);
  const info = [{ label: "纱帘", source: "device:cover.a" }, { label: "遮光帘", source: "device:cover.b" }];
  const panel = { scope: "room", floorId: floor.id, roomId: room.id, info, actions: [] };
  const ctx = {
    project: { id: "fixture", floors: [floor], planPanels: [panel] },
    scope: "room", room, floor, inventory: entries, homeInventory: [], connected: true,
    getState: () => ({ on: true, value: 100 }),
    getEntity: (row) => states.get(row.entityId),
  };
  const tools = {
    keyOf: (row) => row.entityId,
    unavailable: () => false,
    displayType: (row) => row.kind,
    roomName: () => room.name,
    title: (row) => row.entityId,
  };
  function read() {
    const { metrics, sections } = create(ctx, entries, [], tools);
    assert.equal(sections.info, info);
    assert.equal(sections.actions, panel.actions);
    return Array.from(metrics.filter((m) => m.curtain), (m) => m.value);
  }
  assert.deepEqual(read(), ["68%", "24%"]);
  states.set("cover.b", entity(0, "closed"));
  assert.deepEqual(read(), ["68%", "0%"]);
  ctx.connected = false;
  assert.deepEqual(read(), ["连接中断", "连接中断"]);
});
