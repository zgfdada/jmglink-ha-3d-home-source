import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { applyRoomFloorFinish, FLOOR_MATERIALS } from "../packages/schema/src/room-flooring.js";
import { observeTextureImage, textureImageUrl } from "../apps/web/src/domain/editor-textures.js";
import {builtinTextureKey, tintedCabinetPart} from "../packages/schema/src/texture-preferences.js";

async function component(name) {
  const panelFile = new URL(`../apps/web/src/components/${name}.jsx`, import.meta.url);
  const {outputFiles} = await build({
    entryPoints: [fileURLToPath(panelFile)], bundle: true, write: false,
    platform: "node", format: "esm", loader: {".css": "empty"},
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
}
const [{default: RoomFlooringPanel, RoomFloorPattern}, {default: CabinetFinishesEditor}] = await Promise.all([
  component("room-flooring-panel"), component("cabinet-finishes-editor"),
]);

function nodes(element) {
  if (Array.isArray(element)) return element.flatMap(nodes);
  if (!element || typeof element !== "object") return [];
  if (typeof element.type === "function") return nodes(element.type(element.props));
  return [element, ...nodes(element.props.children)];
}

test("the plan rotates the actual-size image around the shared plan origin", () => {
  const tile = {widthM: 1.2, heightM: 0.2, url: "sample.png"};
  for (const angle of [0, 37, 90, 270]) {
    const pattern = RoomFloorPattern({id: "living", tile: {...tile, rotationDeg: angle}});
    assert.equal(pattern.props.patternUnits, "userSpaceOnUse");
    assert.equal(pattern.props.patternTransform, angle ? `rotate(${angle})` : undefined);
    assert.deepEqual([pattern.props.width, pattern.props.height], [1.2, 0.2]);
    assert.equal(pattern.props.children.props.href, tile.url);
  }
  assert.equal(RoomFloorPattern({id: "empty", tile: null}), null);
});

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

test("editor texture loading keeps HA ingress paths, shares images and recovers after reinstallation", t => {
  const id = "tex-" + "d".repeat(64);
  assert.equal(textureImageUrl("../bad"), undefined);
  assert.equal(new URL(textureImageUrl(id), "https://ha.test/api/hassio_ingress/session/").pathname,
    "/api/hassio_ingress/session/api/texture-library/" + id + "/image");
  const created = [], events = new EventTarget(), notifications = [];
  const globals = {window: globalThis.window, Image: globalThis.Image};
  t.after(() => {
    for (const [name, original] of Object.entries(globals)) {
      if (original === undefined) delete globalThis[name];
      else globalThis[name] = original;
    }
  });
  globalThis.window = events;
  globalThis.Image = class { constructor() { created.push(this); } };
  const offA = observeTextureImage(id, image => notifications.push(["a", image]));
  const offB = observeTextureImage(id, image => notifications.push(["b", image]));
  assert.equal(created.length, 1);
  assert.equal(created[0].src, textureImageUrl(id));
  created[0].onerror();
  events.dispatchEvent(new Event("ha3d-texture-library-changed"));
  assert.equal(created.length, 2);
  offA();
  created[1].onload();
  assert.deepEqual(notifications, [["b", created[1]]]);
  const offC = observeTextureImage(id, image => notifications.push(["c", image]));
  assert.deepEqual(notifications.at(-1), ["c", created[1]]);
  offB();
  offC();
  events.dispatchEvent(new Event("focus"));
  assert.equal(created.length, 2);
  const offD = observeTextureImage(id, () => assert.fail("replaced room updated after unmount"));
  assert.equal(created.length, 3);
  offD();
  assert.equal(created[2].onload, null);
});

test("library installs appear in matching floor and cabinet style pickers and survive material switches", () => {
  const wood = {id: "tex-" + "a".repeat(64), kind: "floor_texture", material: "wood", name: "橡木地板样本"};
  const tile = {id: "tex-" + "b".repeat(64), kind: "floor_texture", material: "ceramic", name: "青釉样本"};
  const cabinet = {id: "tex-" + "c".repeat(64), kind: "cabinet_texture", material: "wood", name: "胡桃柜面样本"};
  const library = {status: "ready", textures: [tile, wood, cabinet]};
  const room = {id: "hall", name: "门厅", floorFinish: {material: "wood"}};
  const render = () => panel(room, value => {room.floorFinish = value;}, [room], () => {}, {library});
  assert.equal(render().button(cabinet.name), undefined);
  assert.equal(render().button(tile.name), undefined);
  render().button(wood.name).props.onClick();
  assert.equal(render().button(wood.name).props["aria-pressed"], true);
  assert.equal(render().button("原木").props["aria-pressed"], false);
  render().button("鱼骨拼").props.onClick();
  render().button("90°").props.onClick();
  const copied = applyRoomFloorFinish({}, room.floorFinish);
  assert.equal(copied.textureId, wood.id);
  assert.equal(copied.rotationDeg, 90);
  render().button("陶瓷").props.onClick();
  render().button(tile.name).props.onClick();
  assert.equal(room.floorFinish.materialSettings.wood.textureId, wood.id);
  render().button("木质").props.onClick();
  assert.equal(render().button(wood.name).props["aria-pressed"], true);
  render().button("原木").props.onClick();
  assert.equal(room.floorFinish.textureId, undefined);
  assert.equal(room.floorFinish.materialSettings.wood.textureId, undefined);
  assert.equal(room.floorFinish.materialSettings.ceramic.textureId, tile.id);
  assert.equal(copied.textureId, wood.id);

  let value = {body: {style: "nordic"}, doors: {color: "#887766"}};
  const controls = () => nodes(CabinetFinishesEditor({value, library, onChange: next => {value = next;}}));
  const control = label => controls().find(el => el.props["aria-label"] === label);
  assert.equal(control("柜门纹理：" + wood.name), undefined);
  control("柜门纹理：" + cabinet.name).props.onClick();
  assert.deepEqual(value, {body: {style: "nordic"}, doors: {textureId: cabinet.id, material: "wood", color: "#887766"}});
  assert.equal(control("柜门纹理：" + cabinet.name).props["aria-pressed"], true);
  control("柜体纹理：" + cabinet.name).props.onClick();
  control("柜门风格：跟随场景").props.onClick();
  assert.deepEqual(value, {body: {textureId: cabinet.id, material: "wood"}, doors: {color: "#887766"}});
});

test("edited finishes reach floor and cabinet selectors; hidden presets cannot return as material defaults", () => {
  const oak = {id: "tex-" + "1".repeat(64), kind: "floor_texture", material:"wood", name:"之前的橡木"};
  const key = (kind, material, style) => builtinTextureKey(kind, material, style);
  const preferences = {
    [key("floor_texture", "wood", "natural")]: {hidden:true},
    [key("floor_texture", "wood", "warm")]: {name:"金色橡木",tint:"#ffd880"},
    [key("cabinet_texture", "wood", "nordic")]: {name:"橄榄浅橡",tint:"#80ff80"},
    [key("cabinet_texture", "wood", "fluted")]: {hidden:true},
    [oak.id]: {name:"我的橡木",tint:"#e0c5af"},
  };
  const library={textures:[oak],preferences,status:"ready"};
  const room={id:"hall",name:"门厅"};
  const render=()=>panel(room,finish=>{room.floorFinish=finish;},[room],()=>{},{library});
  render().button("木质").props.onClick();
  assert.equal(room.floorFinish.style, "warm");
  assert.equal(render().button("金色橡木").props["aria-pressed"],true);
  assert.equal(render().button("原木"),undefined);
  render().button("我的橡木").props.onClick();
  assert.equal(room.floorFinish.textureId,oak.id);
  const chooser=nodes(CabinetFinishesEditor({value:{doors:{style:"nordic"}},library}));
  assert.ok(chooser.some(el=>el.props["aria-label"]==="柜门饰面风格：橄榄浅橡"));
  assert.ok(!chooser.some(el=>el.props["aria-label"]==="柜门风格：竖纹格栅"));
  const localColor={style:"nordic",color:"#784c20"};
  assert.deepEqual(tintedCabinetPart(localColor, preferences), {style:"nordic",color:"#3c4c10"});
  assert.equal(localColor.color,"#784c20");
  for(const style of FLOOR_MATERIALS[0].styles)preferences[key("floor_texture","wood",style.id)]={hidden:true};
  delete room.floorFinish;
  render().button("木质").props.onClick();
  assert.equal(room.floorFinish.textureId,oak.id);
  delete room.floorFinish;
  library.textures=[];
  assert.equal(render().button("木质").props.disabled,true);
});

test("an untouched room shows both selectors, retains its original floor, and works without a canvas", () => {
  const changes = [];
  const original = { id: "office", name: "书房" };
  const view = panel(original, next => changes.push(next));
  assert.deepEqual(changes, []);
  assert.deepEqual(view.all.filter(el => el.type === "legend").map(textContent), ["质地", "风格", "铺法", "铺装方向", "单块尺寸"]);
  assert.deepEqual(view.all.filter(el => el.type === "fieldset").map(el => el.props.disabled), [false, true, true, true, true]);
  assert.equal(view.button("木质").props["aria-pressed"], false);
  view.button("木质").props.onClick();
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].materialSettings.wood, { style: "natural", pattern: "staggered", lengthCm: 120, widthCm: 20, rotationDeg: 0 });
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
  render().button("180°").props.onClick();
  render().button("陶瓷").props.onClick();
  assert.equal(render().button("水泥灰").props["aria-pressed"], true);
  assert.equal(render().button("0°").props["aria-pressed"], true);
  assert.equal(rooms[0].floorFinish.widthCm, 70);
  render().button("木质").props.onClick();
  assert.equal(render().button("蜂蜜橡木").props["aria-pressed"], true);
  assert.equal(render().button("人字拼").props["aria-pressed"], true);
  assert.equal(render().button("90 × 15").props["aria-pressed"], true);
  assert.equal(render().button("180°").props["aria-pressed"], true);
  const livingFinish = rooms[0].floorFinish;
  render().all.find(el => el.type === "select").props.onChange({ target: { value: "kitchen" } });
  assert.equal(render().button("天然石材").props["aria-pressed"], true);
  assert.equal(render().button("深墨石纹").props["aria-pressed"], true);
  render().button("陶瓷").props.onClick();
  assert.deepEqual(rooms[1].floorFinish.materialSettings.ceramic, { style: "natural", pattern: "straight", lengthCm: 60, widthCm: 60, rotationDeg: 0 });
  const field = render().input("单块宽度（厘米）");
  const invalid = { value: "", valueAsNumber: NaN };
  field.props.onBlur({ currentTarget: invalid });
  assert.equal(invalid.value, 60);
  field.props.onBlur({ currentTarget: { valueAsNumber: 800 } });
  assert.equal(rooms[1].floorFinish.widthCm, 300);
  render().button("30 × 30").props.onClick();
  assert.deepEqual(rooms[1].floorFinish.materialSettings.ceramic, { style: "natural", pattern: "straight", lengthCm: 30, widthCm: 30, rotationDeg: 0 });
  render().button("恢复原地面").props.onClick();
  assert.equal(rooms[1].floorFinish, undefined);
  assert.strictEqual(rooms[0].floorFinish, livingFinish);
});

test("direction presets and custom degrees commit once and retain their clockwise orientation", () => {
  const room = {id: "office", name: "书房", floorFinish: {material: "wood"}};
  const changes = [];
  const render = () => panel(room, next => { changes.push(next); room.floorFinish = next; });
  const angles = [0, 90, 180, 270];
  const initial = render();
  for (const angle of angles) {
    const preset = initial.button(angle + "°");
    assert.equal(preset.props["aria-pressed"], angle === 0);
    assert.equal(nodes(preset).find(el => el.type === "path").props.transform, `rotate(${angle} 8 8)`);
  }
  initial.button("90°").props.onClick();
  assert.equal(render().button("90°").props["aria-pressed"], true);
  const input = () => render().input("自定义铺装角度");
  const draft = {value: "45", valueAsNumber: 45};
  draft.blur = () => input().props.onBlur({currentTarget: draft});
  input().props.onKeyDown({key: "4", currentTarget: draft});
  assert.equal(room.floorFinish.rotationDeg, 90);
  input().props.onKeyDown({key: "Enter", preventDefault() {}, currentTarget: draft});
  assert.equal(room.floorFinish.rotationDeg, 45);
  assert.equal(input().props.defaultValue, 45);
  assert.ok(angles.every(angle => render().button(angle + "°").props["aria-pressed"] === false));
  input().props.onBlur({currentTarget: {valueAsNumber: -315}});
  const empty = {value: "", valueAsNumber: NaN};
  input().props.onBlur({currentTarget: empty});
  assert.equal(Number(empty.value), 45);
  assert.equal(changes.length, 2);
});

test("whole-house paving requires opening its dedicated confirmation and permits cancellation", () => {
  const room = {id: "living", name: "客厅", floorFinish: {material: "wood", style: "dark", pattern: "chevron", rotationDeg: 45}};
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
  assert.equal(applied[0].rotationDeg, 45);
  const readOnly = panel(room, () => {}, [room], () => {}, {...props, readOnly: true});
  assert.equal(readOnly.button("全屋通铺").props.disabled, true);
  assert.equal(readOnly.button("确认通铺"), undefined);
});

test("style swatches retain original finishes and link the selected series reference", () => {
  const room = {id: "office", name: "书房", floorFinish: {material: "terrazzo", style: "dark"}};
  const render = () => panel(room, next => {room.floorFinish = next;});
  assert.equal(render().button("黑底碎石").props["aria-pressed"], true);
  render().button("天蓝彩砾").props.onClick();
  assert.equal(room.floorFinish.style, "sky-confetti");
  const active = render();
  assert.equal(active.button("天蓝彩砾").props["aria-pressed"], true);
  assert.deepEqual(active.all.filter(el => el.type === "a").map(el => el.props.href), [
    "https://agglotech.com/en_US/colors/colours/",
    "https://agglotech.com/en_US/reg-4390-blue-sky/",
  ]);
  active.button("陶瓷").props.onClick();
  render().button("鼠尾草绿").props.onClick();
  assert.equal(room.floorFinish.style, "clay-sage");
  assert.ok(render().all.some(el => el.type === "a" && el.props.href ===
    "https://www.marazzigroup.com/collections/terratech-collection/"));
});

test("self-leveling flooring hides tiling controls and retains room selection, style, and whole-house paving", () => {
  const resin = FLOOR_MATERIALS.find(entry => entry.id === "selfLeveling");
  const room = {id: "hall", name: "门厅", floorFinish: {material: "wood", style: "warm", pattern: "chevron", lengthCm: 100, widthCm: 14}};
  let applied;
  const render = () => panel(room, next => {room.floorFinish = next;}, [room], () => {}, {
    onApplyWholeHouse: finish => { applied = finish; },
  });
  render().button(resin.label).props.onClick();
  const initial = render();
  assert.deepEqual(initial.all.filter(el => el.type === "legend").map(textContent), ["质地", "风格"]);
  assert.equal(initial.input("单块长度（厘米）"), undefined);
  assert.equal(initial.input("自定义铺装角度"), undefined);
  assert.ok(initial.all.some(el => el.type === "select" && el.props.value === room.id));
  const alternative = resin.styles.find(style => style.id !== room.floorFinish.style);
  initial.button(alternative.label).props.onClick();
  assert.equal(render().button(alternative.label).props["aria-pressed"], true);
  const disclosure = {open: true};
  render().button("确认通铺").props.onClick({currentTarget: {closest: () => disclosure}});
  assert.equal(applied.material, "selfLeveling");
  assert.equal(applied.style, alternative.id);
  render().button("木质").props.onClick();
  assert.equal(render().button("鱼骨拼").props["aria-pressed"], true);
  assert.equal(render().input("单块长度（厘米）").props.defaultValue, 100);
});

test("cabinet finishes show the saved legacy material and keep custom colours when styles change", () => {
  let value = {doors: {material: "lacquer", color: "#d1ead1"}};
  const render = (readOnly = false) => nodes(CabinetFinishesEditor({
    value, readOnly, onChange: next => { value = next; },
  }));
  const control = name => render().find(el => el.props["aria-label"] === name);
  const setStyle = (part, label) => control(part + "风格：" + label).props.onClick();
  const setColor = (part, color) => {
    const picker = {};
    control(part + "颜色").ref(picker);
    picker.onchange({target: {value: color}});
  };
  const closed = render().filter(el => el.type === "details");
  assert.ok(closed.length === 2 && closed.every(el => !el.props.open));
  assert.ok(control("柜门饰面风格：原有烤漆"));
  assert.ok(control("柜体饰面风格：跟随场景"));
  const sampleMotif = label => nodes(control("柜体风格：" + label)).find(el => el.props["data-motif"]).props["data-motif"];
  assert.deepEqual(["现代极简", "北欧浅橡", "中古胡桃", "竖纹格栅", "经典框线"].map(sampleMotif),
    ["slab", "oak", "walnut", "fluted", "shaker"]);
  setStyle("柜体", "北欧浅橡");
  setColor("柜体", "#AA8844");
  assert.deepEqual(value.doors, {material: "lacquer", color: "#d1ead1"});
  setStyle("柜门", "经典框线");
  assert.deepEqual(value, {body: {style: "nordic", color: "#aa8844"}, doors: {style: "shaker", color: "#d1ead1"}});
  assert.ok(control("柜门饰面风格：经典框线"));
  assert.equal(control("柜门风格：经典框线").props["aria-pressed"], true);
  const doorSwatch = nodes(control("柜门饰面风格：经典框线")).find(el => el.props["data-motif"] === "shaker");
  assert.equal(doorSwatch.props.style["--cabinet-sample-color"], "#d1ead1");
  control("恢复柜体默认色").props.onClick();
  setStyle("柜门", "跟随场景");
  assert.deepEqual(value, {body: {style: "nordic"}, doors: {color: "#d1ead1"}});
  assert.ok(render(true).filter(el => el.type === "fieldset").every(el => el.props.disabled));
  setStyle("柜体", "跟随场景");
  control("恢复柜门默认色").props.onClick();
  assert.equal(value, undefined);
});
