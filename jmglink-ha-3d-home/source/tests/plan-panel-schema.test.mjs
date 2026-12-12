import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeFloorplanProject,
  normalizePlanPanels,
  panelGroupOps,
  panelIcons,
  panelMetrics,
  panelOps,
  sampleProject,
  validateFloorplanProject,
} from "../packages/schema/src/index.js";
import {
  panelCommands,
  panelDefaultInfo,
  panelPresets,
  panelMetricLabels,
  panelOperationLabels,
} from "../packages/schema/src/plan-panel-choices.js";

const floors = [
  { id: "lower", rooms: [{ id: "living" }, { id: "study" }] },
  { id: "upper", rooms: [{ id: "living" }] },
];
const home = { scope: "home" };
const floor = { scope: "floor", floorId: "lower" };
const room = { scope: "room", floorId: "lower", roomId: "living" };
const info = [{ label: "已亮灯光", source: "lit" }, { label: "空调", source: "device:climate.ac_1" }];
const closeLights = { target: "group:light", op: "off" };
const movie = {
  label: "观影",
  icon: "film",
  steps: [closeLights, { target: "device:input_boolean.projector", op: "on" }],
};

test("项目字段允许的来源和指令与编辑器提供的选项一致", () => {
  assert.deepEqual(panelMetrics, Object.keys(panelMetricLabels));
  assert.deepEqual(new Set(panelOps), new Set(Object.keys(panelOperationLabels)));
  for (const kind of ["light", "cover", "climate"]) {
    const available = panelCommands({ controlType: kind }).filter(op => op !== "toggle");
    assert.deepEqual(new Set(panelGroupOps["group:" + kind]), new Set(available));
  }
});

test("原项目与未设置的两栏不产生额外字段，显式留空和各层配置可往返保存", () => {
  const legacy = normalizeFloorplanProject(sampleProject);
  assert.equal(Object.hasOwn(legacy, "planPanels"), false);
  for (const value of [null, {}, [], [home], [{ ...floor, info: null }]]) {
    assert.equal(Object.hasOwn(normalizeFloorplanProject({ floors, planPanels: value }), "planPanels"), false);
  }
  const planPanels = [
    { ...home, info: [], actions: [movie] },
    { ...floor, info },
    { ...room, actions: [] },
    { ...room, floorId: "upper", info, actions: [movie] },
  ];
  const result = validateFloorplanProject({ floors, planPanels });
  assert.equal(result.valid, true);
  assert.deepEqual(result.project.planPanels, planPanels);
  const reloaded = normalizeFloorplanProject(JSON.parse(JSON.stringify(result.project)));
  assert.deepEqual(reloaded.planPanels, planPanels);
  assert.notEqual(result.project.planPanels[0].actions[0].steps[0], closeLights);
});

test("保留首个有效配置并拒绝缺失、歧义或层级不符的区域", () => {
  const panels = [
    null, [], {}, { scope: "building", info },
    { ...home, floorId: "lower", info },
    { ...floor, roomId: "study", info },
    { ...room, floorId: "upper", roomId: "study", info },
    { ...room, floorId: "missing", info },
    { ...room, roomId: 3, info },
    { ...room, roomId: "constructor", info },
    room, { ...room, actions: [movie] }, { ...room, info },
  ];
  assert.deepEqual(normalizePlanPanels(panels, floors), [{ ...room, actions: [movie] }]);
  assert.deepEqual(normalizePlanPanels(panels, [floors[0], floors[0]]), []);
  assert.deepEqual(normalizePlanPanels(panels, [
    { id: "lower", rooms: [{ id: "living" }, { id: "living" }] },
  ]), []);
});

test("按字符校验纯文本名称、信息源和实体标识，只保留约定字段", () => {
  const label = "灯".repeat(39) + "💡";
  const entries = [
    ...panelMetrics.map(source => ({ label: " " + source + " ", source, extra: true })),
    { label, source: "device:light.kitchen" },
    ...["", " ", label + "灯", "<img>", "a\nb", null].map(label => ({ label, source: "lit" })),
    ...["unknown", "group:light", "device:", "device:light.", "device:x/y.z",
      "device:light.a b", "device:a.b.c", "device:x." + "a".repeat(254), null]
      .map(source => ({ label: "测试", source })),
  ];
  assert.deepEqual(normalizePlanPanels([{ ...home, info: entries, unknown: true }], floors), [{
    ...home,
    info: [
      ...panelMetrics.map(source => ({ label: source, source })),
      { label, source: "device:light.kitchen" },
    ],
  }]);
});

test("快捷操作按图标和指令白名单恢复，任一步无效时整条丢弃", () => {
  const actions = [
    ...panelIcons.map(icon => ({ ...movie, icon })),
    { ...movie, steps: panelOps.map(op => ({ op, target: "device:switch.relay" })) },
    ...Object.entries(panelGroupOps).map(([target, ops]) => ({
      ...movie, steps: ops.map(op => ({ target, op })),
    })),
  ];
  const invalid = [
    { ...movie, icon: "constructor" }, { ...movie, label: " " }, { ...movie, steps: [] },
    { ...movie, steps: Array(25).fill(closeLights) },
    ...[null, { target: "group:light", op: "cool" }, { target: "group:cover", op: "on" },
      { target: "group:climate", op: "toggle" }, { target: "group:all", op: "on" },
      { target: "device:switch.foo", op: "delete" }, { target: "prototype", op: "on" }]
      .map(step => ({ ...movie, steps: [closeLights, step] })),
  ];
  const cleaned = normalizePlanPanels([{ ...room, actions: [...invalid, ...actions] }], floors);
  assert.deepEqual(cleaned, [{ ...room, actions }]);
});

test("限制每个区域两栏的条目数、每个动作的步骤数和区域总数", () => {
  const areas = Array.from({ length: 513 }, (_, i) => ({ id: "floor-" + i }));
  const action = { ...movie, steps: Array(24).fill(closeLights) };
  const panels = areas.map(({ id }) => ({ scope: "floor", floorId: id, info: [] }));
  panels[0].info = Array(25).fill(info[0]);
  panels[0].actions = Array(25).fill(action);
  const result = normalizePlanPanels(panels, areas);
  assert.equal(result.length, 512);
  assert.equal(result[0].info.length, 24);
  assert.equal(result[0].actions.length, 24);
  assert.equal(result[0].actions[0].steps.length, 24);
});

test("全屋、楼层和房间默认统一为三项统计，快捷操作留空但预设仍可选", () => {
  const targets = ["light", "cover", "climate"].map((kind) => ({
    id: "group:" + kind,
    items: [{}],
    ops: panelCommands({ controlType: kind }).map((id) => ({ id })),
  }));
  for (const scope of ["home", "floor", "room"]) {
    for (const kinds of [new Set(), new Set(["light", "cover", "climate"])]) {
      assert.deepEqual(panelDefaultInfo(scope, kinds), [
        { source: "lit", label: "已亮灯光" },
        { source: "active", label: "已开启设备" },
        { source: "air", label: "运行中空调" },
      ]);
    }
    const { initial, all } = panelPresets(scope, "客厅", targets);
    assert.deepEqual(initial, []);
    assert.deepEqual(all.find((it) => it.label === "观影模式").steps, [
      closeLights, { target: "group:cover", op: "close" },
    ]);
    assert.ok(all.some((it) => it.label === "休息模式"));
    assert.equal(all.some((it) => it.label === "晨间模式"), scope === "floor");
  }
  assert.equal(panelMetricLabels.open, "已打开窗帘");
});
