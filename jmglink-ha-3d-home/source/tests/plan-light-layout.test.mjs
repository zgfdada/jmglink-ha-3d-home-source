import test from "node:test";
import assert from "node:assert/strict";
import { planMarkerLayout } from "../apps/web/src/app/plan2d/marker-layout.js";
import { draw } from "../apps/web/src/app/plan2d/device-map.js";

const rooms = [{ id: "lounge", polygon: [[0,0],[4,0],[4,5],[0,5]] }];
const lamp = (x, y) => ({ kind: "light", roomId: "lounge", x, y });
const ac = { kind: "climate", roomId: "lounge", x: 0.4, y: 1 };
const labels = [{roomId: "lounge", x: 2, y: 2.5, width: 32, height: 16}];

test("楼层图先固定整列灯，紧邻灯的空调局部避让，调换设备顺序也不移灯", () => {
  const lamps = [0.6, 1.65, 2.22, 2.78, 3.35, 4.2].map(y => lamp(2.05, y));
  const nearbyAC = { ...ac, x: 2.03, y: 1.65 };
  for (const items of [[nearbyAC, ...lamps], [...lamps, nearbyAC]]) {
    const groups = planMarkerLayout({ rooms, items, labels, px: 56 });
    assert.equal(groups.length, items.length);
    assert.ok(!groups.labelOffsets[0].hidden);
    const climate = groups.find(g => g.hasClimate);
    assert.deepEqual([climate.x, climate.y], [nearbyAC.x, nearbyAC.y]);
    assert.ok(climate.dx || climate.dy);
    for (const item of lamps) {
      const pin = groups.find(g => g.items.includes(item));
      assert.deepEqual([pin.x, pin.y, pin.dx, pin.dy], [item.x, item.y, 0, 0]);
      const distance = Math.hypot((pin.x - climate.x) * 56 - climate.dx,
        (pin.y - climate.y) * 56 - climate.dy);
      assert.ok(distance >= pin.radius + climate.radius + 1);
    }
  }
});

test("旋转房间和窄屏保持灯位及可见图标尺寸", () => {
  for (const angle of [0, 45, 90]) {
    for (const narrow of [false, true]) {
      const items = [lamp(2, 1), lamp(2, 2), lamp(2, 3)];
      const groups = planMarkerLayout({ rooms, roomId: "lounge", items, px: 30, narrow, angle });
      assert.equal(groups.length, 3);
      for (const g of groups) {
        assert.equal(g.dx, 0);
        assert.equal(g.dy, 0);
        assert.ok(Math.abs(g.radius - (narrow ? 13.05 : 12)) < 1e-6);
      }
    }
  }
});

test("过密灯位合并可选，放大后恢复原坐标，重合灯具和窗帘不会漏掉", () => {
  const a = lamp(2, 1), b = lamp(2, 1.4);
  const items = [a, b, { ...a, kind: "cover" }];
  const compact = planMarkerLayout({ rooms, items, px: 30, narrow: true });
  assert.equal(compact.length, 1);
  assert.deepEqual(new Set(compact[0].items), new Set(items));
  const large = planMarkerLayout({ rooms, items, px: 100, narrow: true });
  assert.equal(large.length, 2);
  assert.equal(large[0].items.length, 2);
  assert.deepEqual(large.map(g => [g.x, g.y, g.dx, g.dy]), [[2,1,0,0],[2,1.4,0,0]]);
});

test("手机保留较大图标，桌面和手机均仅绘制可见图标，不增加透明点击区", () => {
  for (const [roomId, desktop, mobile] of [
    [undefined, 9, 11],
    ["lounge", 12, 14],
  ]) {
    for (const narrow of [false, true]) {
      const groups = planMarkerLayout({ rooms, roomId, items: [lamp(1, 1), ac], narrow, px: 60 });
      assert.equal(groups.length, 2);
      for (const g of groups) {
        assert.equal(g.radius, narrow ? mobile : desktop);
        assert.equal("hitRadius" in g, false);
        assert.equal("clearance" in g, false);
      }
      const node = {};
      draw(node, groups, 60, 0);
      assert.match(node.innerHTML, /<circle class="marker-face"/);
      assert.match(node.innerHTML, /<rect class="marker-face"/);
      assert.doesNotMatch(node.innerHTML, /hit-area|fill="transparent"/);
    }
  }
});

test("手机密排灯只按间距压缩，不移动或多合并，旋转后图标互不覆盖", () => {
  for (const [roomId, px, radius] of [[undefined, 18, 7.65], ["lounge", 23, 10]]) {
    for (const angle of [0, 35, 90]) {
      const items = [1, 2, 3, 4].map(y => lamp(2, y));
      const groups = planMarkerLayout({ rooms, roomId, items, narrow: true, px, angle });
      assert.equal(groups.length, items.length);
      for (const [i, g] of groups.entries()) {
        assert.deepEqual([g.x, g.y, g.dx, g.dy], [items[i].x, items[i].y, 0, 0]);
        assert.ok(Math.abs(g.radius - radius) < 1e-6);
        assert.ok(g.radius * 2 + 1 <= px);
      }
    }
  }
});

test("手机上设备固定在原坐标，仅移动房名或缩小图标", () => {
  const items = [lamp(2, 1), lamp(2, 1.8), ac, { kind: "cover", roomId: "lounge", x: 2.5, y: 1.8 }];
  for (const angle of [0, 45, 90]) {
    const px = 40, rad = (angle * Math.PI) / 180;
    const screen = ({ x, y, dx, dy }) => [
      (x * Math.cos(rad) - y * Math.sin(rad)) * px + dx,
      (x * Math.sin(rad) + y * Math.cos(rad)) * px + dy,
    ];
    const groups = planMarkerLayout({ rooms, items, labels, narrow: true, px, angle });
    assert.equal(groups.length, items.length);
    for (const g of groups)
      assert.deepEqual([g.x, g.y, g.dx, g.dy], [g.items[0].x, g.items[0].y, 0, 0]);
    assert.equal(groups.labelOffsets[0].hidden, false);
    const [lx, ly] = screen({ ...labels[0], ...groups.labelOffsets[0] });
    for (const [i, g] of groups.entries()) {
      const [x, y] = screen(g);
      const labelGap = Math.hypot(Math.max(0, Math.abs(lx - x) - labels[0].width / 2),
        Math.max(0, Math.abs(ly - y) - labels[0].height / 2));
      assert.ok(labelGap >= g.radius + 1 - 1e-6);
      for (const h of groups.slice(i + 1)) {
        const [hx, hy] = screen(h);
        assert.ok(Math.hypot(hx - x, hy - y) >= g.radius + h.radius + 1 - 1e-6);
      }
    }
  }
});

test("手机横竖屏和房间旋转均按摆放坐标投影空调、洗衣机及音箱，过近时仅分组", () => {
  const items = [
    lamp(0.65, 1), ac,
    { kind: "switch", displayKind: "washer", x: 3.7, y: 0.6, roomId: "lounge" },
    { kind: "sensor", displayKind: "speaker", x: 0.17, y: 1.04, roomId: "lounge" },
    { kind: "climate", x: 3.75, y: 4.7, roomId: "lounge" },
  ];
  for (const roomId of [undefined, "lounge"]) {
    for (const angle of [0, 90, 137]) {
      for (const px of [22, 29.3, 37, 120]) {
        const groups = planMarkerLayout({ rooms, roomId, angle, labels, items, px, narrow: true });
        assert.deepEqual(new Set(groups.flatMap(g => g.items)), new Set(items));
        assert.equal(groups.flatMap(g => g.items).length, items.length);
        for (const g of groups) {
          assert.deepEqual([g.x, g.y, g.dx, g.dy], [g.items[0].x, g.items[0].y, 0, 0]);
          if (g.hasClimate) assert.equal(g.items[0].kind, "climate");
        }
        if (px === 120) assert.equal(groups.length, items.length);
        if (px === 29.3) assert.equal(groups.find(g => g.items.includes(ac)).items.length, 3);
      }
    }
  }
});

test("手机跨房间的极近灯位先选设备，放大后可分别操作，桌面分组不变", () => {
  const items = [lamp(3.75, 2), { ...lamp(4.25, 2), roomId: "hall" }];
  const compact = planMarkerLayout({ rooms, items, px: 20, narrow: true });
  assert.equal(compact.length, 1);
  assert.deepEqual(compact[0].items, items);
  const node = {};
  draw(node, compact, 20, 0);
  assert.match(node.innerHTML, /data-count="2" tabindex="0" role="button" aria-controls="plan-device-popup"/);
  assert.doesNotMatch(node.innerHTML, /hit-area|fill="transparent"/);
  const zoomed = planMarkerLayout({ rooms, items, px: 80, narrow: true });
  draw(node, zoomed, 80, 0);
  assert.equal(node.innerHTML.match(/aria-controls="plan-light-dock"/g)?.length, 2);
  assert.equal(planMarkerLayout({ rooms, items, px: 20, narrow: false }).length, 2);
});
test("2D switches from a narrow portrait to a wide landscape without moving physical AC anchors", () => {
  const cornerA = { ...ac, id: "ac-a", x: 0.3, y: 0.35 };
  const cornerB = { ...ac, id: "ac-b", x: 3.65, y: 4.65 };
  const ceiling = lamp(2, 1.4);
  const items = [cornerA, ceiling, cornerB];
  for (const [narrow, px, angle] of [[true, 48, 0], [false, 67, 0], [false, 43, 90], [true, 48, 0]]) {
    for (const roomId of [undefined, "lounge"]) {
      const layout = planMarkerLayout({ rooms, roomId, labels, items, narrow, px, angle });
      assert.equal(layout.length, items.length);
      for (const item of items) {
        const marker = layout.find(g => g.items.includes(item));
        assert.deepEqual([marker.x, marker.y, marker.dx, marker.dy], [item.x, item.y, 0, 0]);
      }
    }
  }
});
