import test from "node:test";
import assert from "node:assert/strict";
import {
  editPanelSections,
  panelOperations,
} from "../apps/server/src/mcp/panel-operations.js";

const light = { target: "group:light", op: "on" };
const curtain = { target: "group:cover", op: "open" };
const home = { label: "回家", icon: "home", steps: [light, curtain] };
const defaults = {
  info: [{ label: "已亮灯光", source: "lit" }, { label: "运行设备", source: "active" }],
  actions: [home],
};

test("从默认栏增删、编辑和排序，返回值与输入独立且不固化另一栏", () => {
  const item = { label: "  台灯  ", source: "device:light.desk" };
  const ops = [
    { op: "add", section: "info", index: 1, item },
    { op: "update", section: "info", index: 0, patch: { label: "灯光总数", source: "lights" } },
    { op: "remove", section: "info", index: 2 },
    { op: "move", section: "info", index: 0, to: 1 },
  ];
  const result = editPanelSections({}, defaults, ops);
  assert.deepEqual(result, { info: [
    { label: "台灯", source: "device:light.desk" },
    { label: "灯光总数", source: "lights" },
  ] });
  assert.equal(item.label, "  台灯  ");
  assert.equal(defaults.info[0].source, "lit");
});

test("快捷按钮支持局部更新及独立步骤的增删、排序和替换", () => {
  const overrides = { info: [] };
  const result = editPanelSections(overrides, defaults, [
    { op: "update", section: "actions", index: 0, patch: { label: "起床", icon: "sun" } },
    { op: "step.add", index: 0, step: { target: "group:climate", op: "cool" } },
    { op: "step.remove", index: 0, stepIndex: 1 },
    { op: "step.move", index: 0, stepIndex: 1, to: 0 },
    { op: "step.add", index: 0, stepIndex: 1, step: curtain },
    { op: "step.update", index: 0, stepIndex: 2, patch: { target: "device:light.desk", op: "dim" } },
    { op: "add", section: "actions", item: home },
    { op: "move", section: "actions", index: 1, to: 0 },
    { op: "remove", section: "actions", index: 0 },
  ]);
  assert.deepEqual(result.actions, [{
    label: "起床", icon: "sun", steps: [
      { target: "group:climate", op: "cool" },
      curtain, { target: "device:light.desk", op: "dim" },
    ],
  }]);
  assert.deepEqual(result.info, []);
  assert.notEqual(overrides.info, result.info);
  assert.equal(home.steps.length, 2);
  assert.equal(home.label, "回家");
  assert.notEqual(curtain, result.actions[0].steps[1]);
});

test("清空保留空数组，恢复默认删除覆盖，后续操作基于新的默认值", () => {
  const result = editPanelSections({ actions: [], info: [] }, defaults, [
    { op: "reset", section: "actions" },
    { op: "clear", section: "info" },
  ]);
  assert.deepEqual(result, { info: [] });
  assert.deepEqual(editPanelSections(result, defaults, [
    { op: "reset", section: "info" },
    { op: "remove", section: "info", index: 0 },
  ]), { info: [defaults.info[1]] });
});

test("操作列表、局部补丁、指令与字段采用严格白名单", () => {
  const update = { op: "update", section: "info", index: 0 };
  const step = { op: "step.add", index: 0 };
  for (const bad of [
    [], Array(101).fill({ op: "reset", section: "actions" }),
    [{ ...update, patch: {} }],
    [{ ...update, patch: { icon: "home" } }],
    [{ ...update, patch: { source: "device:other" } }],
    [{ ...update, patch: { label: " " } }],
    [{ ...update, patch: { label: "灯".repeat(41) } }],
    [{ ...update, patch: { label: "<script>" } }],
    [{ ...update, index: -1, patch: { label: "灯" } }],
    [{ ...update, index: 0.1, patch: { label: "灯" } }],
    [{ ...step, step: { ...light, extra: true } }],
    [{ ...step, step: { ...light, op: "open" } }],
    [{ ...step, step: { ...light, op: "execute" } }],
    [{ ...step, step: { target: "group:lock", op: "on" } }],
    [{ op: "step.update", index: 0, stepIndex: 0, patch: {} }],
    [{ op: "clear", section: "actions", index: 0 }],
    [{ op: "add", section: "actions", item: { ...home, icon: "unknown" } }],
    [{ op: "add", section: "actions", item: { ...home, steps: [] } }],
  ]) assert.equal(panelOperations.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(panelOperations.safeParse(Array(100).fill({ op: "reset", section: "actions" })).success, true);
});

test("拒绝越界、超限、无效步骤及部分成功，原配置保持不变", () => {
  const source = { actions: [{ ...home, steps: [light] }] };
  const before = structuredClone(source);
  const rejected = (ops, initial = source) => assert.throws(
    () => editPanelSections(initial, defaults, ops),
    { code: "VALIDATION_FAILED" },
  );
  rejected([{ op: "unknown" }]);
  rejected([{ op: "step.remove", index: 0, stepIndex: 0 }]);
  rejected([{ op: "step.update", index: 0, stepIndex: 0, patch: { op: "open" } }]);
  rejected([{ op: "step.move", index: 0, stepIndex: 0, to: 1 }]);
  rejected([{ op: "step.add", index: 0, stepIndex: 2, step: light }]);
  rejected([{ op: "move", section: "info", index: 0, to: 2 }]);
  rejected([{ op: "add", section: "info", index: 3, item: defaults.info[0] }]);
  rejected([{ op: "add", section: "actions", item: home }], { actions: Array(24).fill(home) });
  rejected([{ op: "step.add", index: 0, step: light }], {
    actions: [{ ...home, steps: Array(24).fill(light) }],
  });
  rejected([
    { op: "update", section: "actions", index: 0, patch: { label: "新名称" } },
    { op: "step.remove", index: 2, stepIndex: 0 },
  ]);
  assert.deepEqual(source, before);
});
