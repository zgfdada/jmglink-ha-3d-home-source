import test from "node:test";
import assert from "node:assert/strict";
import { planDeviceCommands } from "../apps/web/src/domain/plan-device-commands.js";

function fixture(entityId, controlType, state, attributes = {}) {
  const item = { entityId, controlType, floorIndex: 0 };
  const entity = { entityId, domain: entityId.split(".")[0], state, attributes };
  const rows = [{ ...item }];
  const entities = { [entityId]: entity };
  const request = (change, message = item) =>
    planDeviceCommands([{ item: message, change }], entities, rows);
  return { item, entity, rows, entities, request };
}

test("灯光按百分比换算亮度，不额外发开灯命令；只开关的灯不能调光", () => {
  const { item, rows, request, entity } = fixture("light.desk", "light", "off", {
    supported_color_modes: ["color_temp"],
  });
  const entityId = item.entityId;
  assert.deepEqual(request({ on: true }), [{ type: "turn_on", entityId }]);
  assert.deepEqual(request({ on: true, value: 50 }), [
    { type: "set_brightness", entityId, brightness: 128 },
  ]);
  assert.deepEqual(request({ value: 100 }), [{ type: "set_brightness", entityId, brightness: 255 }]);
  assert.equal(entity.state, "off");
  rows[0].dimmable = false;
  assert.throws(() => request({ value: 20 }, { ...item, dimmable: true }));
  rows[0].dimmable = true;
  entity.attributes = { supported_color_modes: ["onoff"] };
  assert.throws(() => request({ value: 20 }));
  entity.attributes = { brightness: 120 };
  assert.deepEqual(request({ value: 20 }), [{ type: "set_brightness", entityId, brightness: 51 }]);
  entity.attributes = {};
  assert.throws(() => request({ value: 20 }));
});

test("开关、风扇和由开关控制的灯只支持显式开关", () => {
  for (const [entityId, control] of [
    ["input_boolean.projector", "toggle"],
    ["switch.tv", "toggle"],
    ["fan.ac", "toggle"],
    ["switch.lamp", "light"],
  ]) {
    const { request } = fixture(entityId, control, "on");
    assert.deepEqual(request({ on: false }), [{ type: "turn_off", entityId }]);
    assert.throws(() => request({ on: true, value: 50 }));
  }
});

test("窗帘两端使用开关指令，中间位置要求支持开度", () => {
  const { request, entity } = fixture("cover.study", "cover", "closed");
  const entityId = entity.entityId;
  assert.deepEqual(request({ on: true, value: 100 }), [{ type: "turn_on", entityId }]);
  assert.deepEqual(request({ on: false, value: 0 }), [{ type: "turn_off", entityId }]);
  assert.throws(() => request({ value: 50 }));
  for (const attributes of [{ supported_features: 7 }, { current_position: 0 }]) {
    entity.attributes = attributes;
    assert.deepEqual(request({ on: true, value: 50 }), [
      { type: "set_cover_position", entityId, position: 50 },
    ]);
  }
  assert.throws(() => request({ on: true, value: 0 }));
  assert.throws(() => request({ on: false, value: 20 }));
});

test("空调按需开机再设置温度，保持运行模式，校验设备范围和步长", () => {
  const { request, entity } = fixture("climate.study", "climate", "off", {
    min_temp: 18,
    max_temp: 28,
    target_temp_step: 0.5,
  });
  const entityId = entity.entityId;
  const set = { type: "set_temperature", entityId, temperature: 24 };
  assert.deepEqual(request({ on: true, value: 24 }), [{ type: "turn_on", entityId }, set]);
  entity.state = "heat";
  assert.deepEqual(request({ on: true, value: 24 }), [set]);
  assert.deepEqual(request({ value: 24.5 }), [{ ...set, temperature: 24.5 }]);
  assert.deepEqual(request({ on: false }), [{ type: "turn_off", entityId }]);
  for (const value of [17, 29, 24.1, 100, NaN]) assert.throws(() => request({ on: true, value }));
});

test("父页库存、实时实体和控件类型必须一致，拒绝无关、伪造、失效及缺少参数的请求", () => {
  const { item, entity, rows, request } = fixture("light.study", "light", "on", { brightness: 128 });
  for (const change of [
    null,
    {},
    { on: undefined },
    { on: "false" },
    { value: "30" },
    { value: Infinity },
    { on: true, type: "turn_on" },
    { value: -1 },
    { value: 101 },
    { on: false, value: 42 },
  ]) {
    assert.throws(() => request(change));
  }
  for (const patch of [{ floorIndex: 1 }, { entityId: "light.other" }, { controlType: "toggle" }]) {
    assert.throws(() => request({ on: true }, { ...item, ...patch }));
  }
  for (const state of ["unavailable", "unknown", ""]) {
    entity.state = state;
    assert.throws(() => request({ on: true }));
  }
  entity.state = "on";
  rows[0].unavailable = true;
  assert.throws(() => request({ on: true }));
  rows[0].unavailable = false;
  entity.domain = "switch";
  assert.throws(() => request({ on: true }));
  for (const id of ["lock.door", "sensor.power", "script.foo", "scene.foo", "switch.invalid/id"]) {
    assert.throws(() => fixture(id, "toggle", "on").request({ on: true }));
  }
});

test("快捷操作先检查整批，任何目标缺失或同一实体重复出现则拒绝整批", () => {
  const lamp = fixture("light.study", "light", "off", { brightness: 20 });
  const fan = fixture("fan.study", "toggle", "on");
  fan.item.floorIndex = fan.rows[0].floorIndex = -1;
  const updates = [
    { item: lamp.item, change: { value: 20 } },
    { item: fan.item, change: { on: false } },
  ];
  const entities = { ...lamp.entities, ...fan.entities };
  const rows = [...lamp.rows, ...fan.rows];
  assert.deepEqual(planDeviceCommands(updates, entities, rows), [
    { type: "set_brightness", entityId: lamp.item.entityId, brightness: 51 },
    { type: "turn_off", entityId: fan.item.entityId },
  ]);
  assert.throws(() => planDeviceCommands(updates, lamp.entities, rows));
  assert.throws(() => planDeviceCommands(updates, entities, lamp.rows));
  assert.throws(() => planDeviceCommands([updates[0], updates[0]], entities, rows));
  assert.throws(() => planDeviceCommands([], entities, rows));
  assert.equal(lamp.entity.state, "off");
});
