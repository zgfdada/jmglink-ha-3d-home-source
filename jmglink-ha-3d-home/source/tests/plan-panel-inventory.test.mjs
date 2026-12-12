import test from "node:test";
import assert from "node:assert/strict";
import { projectPanelRows } from "../apps/server/src/mcp/plan-panels.js";

const client = { scopes: ["ha.state.read"], resources: { entities: ["*"] } };
const rooms = [
  {
    id: "study",
    name: "书房",
    polygon: [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ],
  },
  {
    id: "bed",
    name: "卧室",
    polygon: [
      [4, 0],
      [8, 0],
      [8, 4],
      [4, 4],
    ],
  },
];
const project = (devices) => ({ floors: [{ id: "f", rooms, devices }] });

test("电机在房间外时使用轨道，跨房间的轨道不自动归属", () => {
  const curtain = (entityId, x) => ({
    entityId,
    kind: "cover",
    position: [2, 1, -1],
    curtainTrack: {
      points: [
        [-1, 1.3],
        [x, 1.3],
      ],
    },
  });
  const rows = projectPanelRows(project([curtain("cover.study", 1), curtain("cover.both", 4)]), {}, client);
  assert.equal(rows[0].roomId, "study");
  assert.ok(!rows[1].roomId);
});

test("保留家电、开关控制的投影仪，排除独立传感器，保留开关的不可调光能力", () => {
  const rows = projectPanelRows(
    project([
      { entityId: "sensor.power", kind: "sensor", customModel: { name: "洗衣机" } },
      { entityId: "sensor.temp", kind: "sensor", name: "温度" },
      { entityId: "input_boolean.projector", kind: "switch", name: "投影仪" },
      {
        entityId: "switch.spots",
        kind: "switch",
        controlledLightFixtures: [{ roomId: "study" }, { roomId: "bed" }],
      },
    ]),
    {},
    client,
  );
  assert.deepEqual(
    rows.map((row) => [row.displayKind, row.controlType]),
    [
      ["washer", "readonly"],
      ["projector", "toggle"],
      [undefined, "light"],
      [undefined, "light"],
    ],
  );
  assert.equal(rows[2].dimmable, false);
  assert.equal(rows[3].roomId, "bed");
});

test("未放置设备只向有全实体读取权限的用户提供，登记设备不与摆位重复", () => {
  const ha = {
    getEntities: () =>
      ["light.a", "light.b"].map((entityId) => ({ entityId, state: "on", deviceId: entityId })),
    getDevices: () => ["light.a", "light.b"].map((id) => ({ id, entityIds: [id], name: id })),
  };
  const p = project([{ entityId: "light.a", kind: "light", roomId: "study" }]);
  const rows = projectPanelRows(p, ha, client);
  assert.deepEqual(
    rows.map((it) => [it.entityId, it.floorIndex]),
    [
      ["light.a", 0],
      ["light.b", -1],
    ],
  );
  assert.equal(projectPanelRows(p, ha, { ...client, resources: { entities: ["light.a"] } }).length, 1);
});
