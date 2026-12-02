import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function component(name) {
  const panelFile = new URL(`../apps/web/src/components/${name}.jsx`, import.meta.url);
  const {outputFiles} = await build({
    entryPoints: [fileURLToPath(panelFile)], bundle: true, write: false,
    platform: "node", format: "esm", loader: {".css": "empty"},
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`)).default;
}
const [RoomFlooringPanel, CabinetFinishesEditor] = await Promise.all([
  component("room-flooring-panel"), component("cabinet-finishes-editor"),
]);

function nodes(element) {
  if (Array.isArray(element)) return element.flatMap(nodes);
  if (!element || typeof element !== "object") return [];
  if (typeof element.type === "function") return nodes(element.type(element.props));
  return [element, ...nodes(element.props.children)];
}

function textContent(element) {
  if (Array.isArray(element)) return element.map(textContent).join("");
  if (typeof element === "string" || typeof element === "number") return String(element);
  return element?.props ? textContent(element.props.children) : "";
}

function panel(room, onChange, rooms = [room], onRoom = () => {}, extra = {}) {
  const all = nodes(RoomFlooringPanel({ room, rooms, onRoom, onChange, readOnly: false, ...extra }));
  return {
    all, button: label => all.find(el => el.type === "button" && textContent(el) === label),
    input: label => all.find(el => el.type === "input" && el.props["aria-label"] === label),
  };
}

test("an untouched room shows both selectors, retains its original floor, and works without a canvas", () => {
  const changes = [];
  const original = { id: "office", name: "书房" };
  const view = panel(original, next => changes.push(next));
  assert.deepEqual(changes, []);
  assert.deepEqual(view.all.filter(el => el.type === "legend").map(textContent), ["质地", "风格", "铺法", "单块尺寸"]);
  assert.deepEqual(view.all.filter(el => el.type === "fieldset").map(el => el.props.disabled), [false, true, true, true]);
  assert.equal(view.button("木质").props["aria-pressed"], false);
  view.button("木质").props.onClick();
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].materialSettings.wood, { style: "natural", pattern: "staggered", lengthCm: 120, widthCm: 20 });
});

test("each material restores its own style, pattern and dimensions within each room", () => {
  const rooms = [{ id: "living", name: "客厅", floorFinish: {
    material: "ceramic", style: "cool", lengthCm: 80, widthCm: 70,
  } }, { id: "kitchen", name: "厨房", floorFinish: {
    material: "stone", style: "dark", lengthCm: 90, widthCm: 60,
  } }];
  let current = rooms[0];
  const render = () => panel(current, finish => { current.floorFinish = finish; }, rooms,
    id => { current = rooms.find(room => room.id === id); });
  const first = render();
  first.button("木质").props.onClick();
  assert.equal(rooms[0].floorFinish.widthCm, 20);
  render().button("蜂蜜橡木").props.onClick();
  render().button("人字拼").props.onClick();
  render().button("90 × 15").props.onClick();
  render().button("陶瓷").props.onClick();
  assert.equal(render().button("水泥灰").props["aria-pressed"], true);
  assert.equal(rooms[0].floorFinish.widthCm, 70);
  render().button("木质").props.onClick();
  assert.equal(render().button("蜂蜜橡木").props["aria-pressed"], true);
  assert.equal(render().button("人字拼").props["aria-pressed"], true);
  assert.equal(render().button("90 × 15").props["aria-pressed"], true);
  const livingFinish = rooms[0].floorFinish;
  render().all.find(el => el.type === "select").props.onChange({ target: { value: "kitchen" } });
  assert.equal(render().button("天然石材").props["aria-pressed"], true);
  assert.equal(render().button("深墨石纹").props["aria-pressed"], true);
  render().button("陶瓷").props.onClick();
  assert.deepEqual(rooms[1].floorFinish.materialSettings.ceramic, { style: "natural", pattern: "straight", lengthCm: 60, widthCm: 60 });
  const field = render().input("单块宽度（厘米）");
  const invalid = { value: "", valueAsNumber: NaN };
  field.props.onBlur({ currentTarget: invalid });
  assert.equal(invalid.value, 60);
  field.props.onBlur({ currentTarget: { valueAsNumber: 800 } });
  assert.equal(rooms[1].floorFinish.widthCm, 300);
  render().button("30 × 30").props.onClick();
  assert.deepEqual(rooms[1].floorFinish.materialSettings.ceramic, { style: "natural", pattern: "straight", lengthCm: 30, widthCm: 30 });
  render().button("恢复原地面").props.onClick();
  assert.equal(rooms[1].floorFinish, undefined);
  assert.strictEqual(rooms[0].floorFinish, livingFinish);
});

test("whole-house paving requires opening its dedicated confirmation and permits cancellation", () => {
  const room = {id: "living", name: "客厅", floorFinish: {material: "wood", style: "dark", pattern: "chevron"}};
  const changes = [], applied = [];
  const props = {onApplyWholeHouse: finish => applied.push(finish)};
  const view = panel(room, change => changes.push(change), [room], () => {}, props);
  const notice = view.all.find(el => el.type === "details");
  assert.ok(notice && !notice.props.open);
  assert.equal(textContent(notice.props.children[0]), "全屋通铺");
  assert.match(textContent(notice), /所有楼层的每个房间/);
  view.button("陶瓷").props.onClick();
  assert.equal(changes.length, 1);
  const disclosure = {open: true};
  const event = {currentTarget: {closest: () => disclosure}};
  view.button("取消").props.onClick(event);
  assert.equal(disclosure.open, false);
  assert.equal(applied.length, 0);
  disclosure.open = true;
  view.button("确认通铺").props.onClick(event);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].pattern, "chevron");
  const readOnly = panel(room, () => {}, [room], () => {}, {...props, readOnly: true});
  assert.equal(readOnly.button("全屋通铺").props.disabled, true);
  assert.equal(readOnly.button("确认通铺"), undefined);
});

test("cabinet body and doors can independently set and inherit materials and colours", () => {
  let value;
  const render = (readOnly = false) => nodes(CabinetFinishesEditor({
    value, readOnly, onChange: next => { value = next; },
  }));
  const control = name => render().find(el => el.props["aria-label"] === name);
  const setMaterial = (part, material) => control(part + "材质").props.onChange({target: {value: material}});
  const setColor = (part, color) => {
    const picker = {};
    control(part + "颜色").ref(picker);
    picker.onchange({target: {value: color}});
  };
  setMaterial("柜体", "wood");
  setColor("柜体", "#AA8844");
  setMaterial("柜门", "lacquer");
  setColor("柜门", "#d1ead1");
  assert.deepEqual(value, {body: {material: "wood", color: "#aa8844"}, doors: {material: "lacquer", color: "#d1ead1"}});
  control("恢复柜体默认色").props.onClick();
  setMaterial("柜门", "");
  assert.deepEqual(value, {body: {material: "wood"}, doors: {color: "#d1ead1"}});
  assert.ok(render(true).filter(el => el.type === "fieldset").every(el => el.props.disabled));
  setMaterial("柜体", "");
  control("恢复柜门默认色").props.onClick();
  assert.equal(value, undefined);
});
