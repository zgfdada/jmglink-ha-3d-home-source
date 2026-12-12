import assert from "node:assert/strict";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

// Bundle the panel and its own copy of React together, without writing build output.
const {outputFiles} = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL("../apps/web/src/", import.meta.url)),
    contents: `
      export {default as Panel, useSurfaceEditor} from "./components/surface-finishes-panel.jsx";
      export {a as React} from "./vendor/react.js";
    `
  },
  bundle: true, format: "esm", platform: "node", outdir: "unused", write: false
});
const js = outputFiles.find(file => file.path.endsWith(".js")).contents;
const {Panel, useSurfaceEditor, React} = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const pattern = {material:"cloth", texture:"tex-" + "a".repeat(64)};
const plain = {material:"cloth", texture:"tex-" + "b".repeat(64)};
const library = {textures:[
  {id:pattern.texture, material:"cloth", name:"黑白花布"},
  {id:plain.texture, material:"cloth", name:"绿色布料"}
]};
const FACE = "取饰面并连涂", PART = "连续涂满部件", FILL = "涂满所选部件";

function find(node, condition) {
  if (!node?.props) return;
  if (condition(node)) return node;
  for (const child of React.Children.toArray(node.props.children)) {
    const match = find(child, condition);
    if (match) return match;
  }
}

function fixture(t, sample, previous, sourceProps = {}) {
  const faces = ["pillow/front", "pillow/back", "seat/top", "seat/back", "leg/front"].map(key => {
    const [partId, faceId] = key.split("/");
    return {key, partId, faceId, floorId:"floor", kind:"furniture", objectId:"sofa",
      material:"paint", color:partId === "pillow" ? "#191a18" : "#809080"};
  });
  const [pillow, reverse, seat, back, leg] = faces;
  Object.assign(pillow, sourceProps);
  let project = {surfaceFinishes:{
    ...(sample && {[pillow.key]:sample}),
    ...(previous && {[seat.key]:previous})
  }};
  let commits = 0, index = 0;
  const slots = [];
  // Keep hook state across button presses, without mounting a browser or running DOM effects.
  t.mock.method(React, "useState", initial => {
    const key = index++;
    if (!(key in slots)) slots[key] = initial;
    return [slots[key], value => {slots[key] = typeof value === "function" ? value(slots[key]) : value;}];
  });
  t.mock.method(React, "useRef", value => React.useState({current:value})[0]);
  t.mock.method(React, "useMemo", fn => fn());
  t.mock.method(React, "useEffect", () => {});
  t.mock.method(React, "useReducer", () => [0, () => {}]);
  function editor() {
    index = 0;
    return useSurfaceEditor({active:true, floorId:"floor", project, commit(fn) {
      commits++;
      project = fn(project);
    }});
  }
  editor().bridge.onFaces(faces);
  const panel = () => Panel({editor:editor(), values:project.surfaceFinishes, library});
  const button = label => find(panel(), node => node.type === "button" && node.props.children === label);
  return {
    pillow, reverse, seat, back, leg, panel, button,
    click(label) {
      const action = button(label);
      assert.ok(action && !action.props.disabled, label);
      action.props.onClick();
    },
    pick(face) { editor().bridge.onPick(face); },
    select(face) { editor().selectPart(face); },
    get(face) { return project.surfaceFinishes[face.key]; },
    get commits() { return commits; }
  };
}

test("从抱枕取饰面，点坐垫再涂满只复制原图，不附加黑色色块或目标旧染色", t => {
  const f = fixture(t, pattern, {...plain, color:"#123456"});
  f.click(FACE);
  f.pick(f.seat);
  assert.deepEqual(f.get(f.seat), pattern);
  assert.equal(f.get(f.back), undefined);
  f.click(FILL);
  assert.deepEqual(f.get(f.back), pattern);
  assert.deepEqual(f.get(f.pillow), pattern);
  assert.equal(f.get(f.leg), undefined);
  assert.equal(f.commits, 2);
});

test("切换为连续涂满时保留最初的纹理与手动染色，只改命中部件", t => {
  const tinted = {...pattern, color:"#c0ffee"};
  const f = fixture(t, tinted, plain);
  f.click(FACE);
  f.select(f.seat);
  f.click(PART);
  f.pick(f.back);
  assert.deepEqual(f.get(f.seat), tinted);
  assert.deepEqual(f.get(f.back), tinted);
  assert.equal(f.get(f.leg), undefined);
  assert.equal(f.commits, 1);
});

test("未开启画笔时，单次涂满沿用当前面的整套纹理", t => {
  const f = fixture(t, pattern);
  f.click(FILL);
  assert.deepEqual(f.get(f.reverse), pattern);
  assert.equal(f.get(f.seat), undefined);
  assert.equal(f.commits, 1);
});

test("同色不同图必须换图，连续重复点同一部件不重复提交", t => {
  const color = "#556677", sample = {...pattern, color};
  const f = fixture(t, sample, {...plain, color});
  f.click(PART);
  f.pick(f.seat);
  f.pick(f.back);
  assert.deepEqual(f.get(f.seat), sample);
  assert.deepEqual(f.get(f.back), sample);
  assert.equal(f.commits, 1);
});

test("纯色也是一套饰面，复制材质并移除目标旧纹理", t => {
  const solid = {color:"#334455", material:"metal", texture:"none"};
  const f = fixture(t, solid, plain);
  f.click(FACE);
  f.pick(f.seat);
  assert.deepEqual(f.get(f.seat), solid);
});

test("平时用饰面颜色调色，可恢复纹理原色", t => {
  const f = fixture(t, pattern);
  const label = find(f.panel(), node => node.type === "label" && React.Children.toArray(node.props.children).includes("饰面颜色"));
  const input = find(label, node => node.type === "input" && node.props.type === "color");
  input.props.onChange({target:{value:"#ddbbaa"}});
  assert.deepEqual(f.get(f.pillow), {...pattern, color:"#ddbbaa"});
  f.click("恢复原色");
  assert.deepEqual(f.get(f.pillow), pattern);
});

test("连涂时隐藏颜色框，画笔预览锁定来源，不随目标切换", t => {
  const f = fixture(t, pattern, plain);
  f.click(FACE);
  f.select(f.seat);
  const panel = f.panel();
  assert.equal(find(panel, node => node.type === "input" && node.props.type === "color"), undefined);
  const preview = find(panel, node => node.props.finish?.texture === pattern.texture);
  assert.ok(preview);
  const tree = preview.type(preview.props);
  assert.ok(find(tree, node => node.type === "canvas" && node.props["aria-label"] === "黑白花布预览"));
  assert.equal(f.commits, 0);
});

test("只有纹理编号的旧饰面按纹理库回显并复制织物材质", t => {
  const f = fixture(t, {texture:pattern.texture});
  assert.equal(find(f.panel(), node => node.type === "select").props.value, "cloth");
  f.click(PART);
  f.pick(f.seat);
  assert.deepEqual(f.get(f.seat), pattern);
});

test("内置织物与本地织物使用相同的涂满流程", t => {
  const linen = {material:"cloth", texture:"cloth/linen", color:"#c5c6e8"};
  const f = fixture(t, linen, pattern);
  f.click(PART);
  f.pick(f.seat);
  assert.deepEqual(f.get(f.seat), linen);
  assert.deepEqual(f.get(f.back), linen);
});

test("未识别的模型原图不能静默退回纯色画笔", t => {
  const f = fixture(t, undefined, plain, {hasTexture:true});
  for (const label of [FACE, PART, FILL]) assert.equal(f.button(label).props.disabled, true);
  assert.equal(f.commits, 0);
});
