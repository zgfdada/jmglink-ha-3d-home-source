import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const panelFile = new URL("../apps/web/src/components/room-flooring-panel.jsx", import.meta.url);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(panelFile)], bundle: true, write: false,
  platform: "node", format: "esm", loader: { ".css": "empty" },
});
const { default: RoomFlooringPanel } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`
);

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

function panel(room, onChange, rooms = [room], onRoom = () => {}) {
  const all = nodes(RoomFlooringPanel({ room, rooms, onRoom, onChange, readOnly: false }));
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
  assert.deepEqual(view.all.filter(el => el.type === "legend").map(textContent), ["质地", "风格", "单块尺寸"]);
  assert.deepEqual(view.all.filter(el => el.type === "fieldset").map(el => el.props.disabled), [false, true, true]);
  assert.equal(view.button("木质").props["aria-pressed"], false);
  view.button("木质").props.onClick();
  assert.deepEqual(changes, [{ material: "wood", style: "natural", lengthCm: 120, widthCm: 20 }]);
});

test("style, size, and restore operate on the selected room, retaining custom dimensions on material changes", () => {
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
  assert.deepEqual(rooms[0].floorFinish, { material: "wood", style: "cool", lengthCm: 80, widthCm: 70 });
  render().button("奶油暖色").props.onClick();
  assert.equal(rooms[0].floorFinish.style, "warm");
  render().all.find(el => el.type === "select").props.onChange({ target: { value: "kitchen" } });
  assert.equal(render().button("天然石材").props["aria-pressed"], true);
  assert.equal(render().button("沉稳深色").props["aria-pressed"], true);
  render().button("陶瓷").props.onClick();
  assert.deepEqual(rooms[1].floorFinish, { material: "ceramic", style: "dark", lengthCm: 60, widthCm: 60 });
  const field = render().input("单块宽度（厘米）");
  const invalid = { value: "", valueAsNumber: NaN };
  field.props.onBlur({ currentTarget: invalid });
  assert.equal(invalid.value, 60);
  field.props.onBlur({ currentTarget: { valueAsNumber: 800 } });
  assert.equal(rooms[1].floorFinish.widthCm, 300);
  render().button("30 × 30").props.onClick();
  assert.deepEqual(rooms[1].floorFinish, { material: "ceramic", style: "dark", lengthCm: 30, widthCm: 30 });
  render().button("恢复原地面").props.onClick();
  assert.equal(rooms[1].floorFinish, undefined);
  assert.deepEqual(rooms[0].floorFinish, { material: "wood", style: "warm", lengthCm: 80, widthCm: 70 });
});
