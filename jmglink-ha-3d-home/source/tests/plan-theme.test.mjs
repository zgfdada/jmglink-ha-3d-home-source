import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { accentPair } from "../apps/web/src/app/plan2d/theme.js";
import { savePlanTheme } from "../apps/web/src/domain/display-mode.js";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../apps/web/src/app/plan2d/theme.js", import.meta.url))],
  bundle: true, write: false, format: "iife", globalName: "palette",
});
const origin = "https://plan.test";
function panel() {
  const elements = {}, requests = [], options = {}, listeners = {};
  const style = { setProperty(key, value) { this[key] = value; } };
  const body = { dataset: {}, style, classList: { toggle() {} } };
  const parent = { postMessage: (msg, target) => {
    assert.equal(target, origin);
    requests.push(structuredClone(msg));
  } };
  for (const value of ["green", "blue", "violet", "orange", "custom"])
    options[value] = { value, parentElement: { style } };
  const context = {
    location: { origin }, parent,
    window: { addEventListener(type, cb) { listeners[type] = cb; } },
    document: {
      body,
      getElementById: name => elements[name] ??= {
        value: name === "palettePick" ? "#197b80" : "",
        addEventListener(type, cb) { this[type] = cb; },
        removeAttribute(key) { delete this[key]; },
        setAttribute(key, value) { this[key] = value; },
      },
      querySelectorAll: () => Object.values(options),
    },
  };
  runInNewContext(outputFiles[0].text, context);
  context.palette.bindPlanTheme({ addEventListener() {} });
  function send(type, payload, source = parent) {
    listeners.message({ origin, source, data: { channel: "home3d:plan", type, payload } });
  }
  return { ...elements, requests, options, body, send };
}

test("预设试色只改变当前页面，关闭还原，全局设置须显式保存，其他窗口不能伪造配置", () => {
  const p = panel();
  assert.ok(p.options.green.checked);
  p.send("display-preference", { planTheme: "orange", version: 3 }, {});
  assert.ok(p.options.green.checked);
  p.send("display-preference", { planTheme: "blue", version: 3 });
  assert.ok(p.options.blue.checked);
  p.options.violet.onchange();
  assert.ok(p.options.violet.checked);
  p.settings.close();
  assert.ok(p.options.blue.checked);
  assert.deepEqual(p.requests, []);
  p.resetPalette.onclick();
  p.savePalette.onclick();
  p.savePalette.onclick();
  assert.deepEqual(p.requests, [{ channel: "home3d:plan", type: "save-plan-theme",
    payload: { planTheme: "green", version: 3 } }]);
  assert.ok(p.options.blue.disabled);
  p.send("plan-theme-result", { preference: { planTheme: "green", version: 4 }, error: "" });
  assert.ok(p.options.green.checked);
  assert.match(p.paletteHint.textContent, /已保存/);
  p.send("display-preference", { planTheme: "orange", version: 3 });
  assert.ok(p.options.green.checked);
  p.send("display-preference", { planTheme: "violet", version: 5 });
  assert.ok(p.options.violet.checked);
});

test("自选色预览校验、无版本时重新读取、冲突保留试色并可撤销", () => {
  const p = panel();
  p.options.custom.onchange();
  p.paletteHex.value = "#GGGGGG";
  p.paletteHex.oninput();
  assert.ok(p.savePalette.disabled);
  p.paletteHex.value = "bA35Cc";
  p.paletteHex.oninput();
  assert.equal(p.palettePick.value, "#ba35cc");
  assert.equal(p.body.dataset.palette, "tint");
  p.savePalette.onclick();
  assert.equal(p.requests[0].type, "read-display-preference");
  p.send("display-preference", { planTheme: "orange", version: 7 });
  p.savePalette.onclick();
  assert.deepEqual(p.requests[1].payload, { planTheme: "#ba35cc", version: 7 });
  p.send("plan-theme-result", { preference: { planTheme: "blue", version: 8 }, error: "冲突" });
  assert.equal(p.paletteHint.textContent, "冲突");
  assert.ok(p.options.custom.checked);
  assert.equal(p.savePalette.disabled, false);
  p.settings.close();
  assert.ok(p.options.blue.checked);
  p.send("display-preference", { planTheme: "#abc123", version: 9 });
  assert.equal(p.paletteHex.value, "#ABC123");
  assert.ok(p.options.custom.checked);
});

test("主题保存只提交主题字段，校验色值、版本与服务端结果", async t => {
  let calls = 0;
  const updates = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "./api/home/display-mode");
    assert.equal(options.headers["If-Match"], '"6"');
    assert.deepEqual(JSON.parse(options.body), { planTheme: "#ab12cd" });
    calls++;
    const current = { defaultDisplayMode: "2d", planTheme: "blue", version: 7 };
    if (calls === 1) return Response.json({ current }, { status: 409 });
    if (calls === 2) return Response.json(current);
    return Response.json({ ...current, planTheme: "#ab12cd" });
  });
  const update = p => updates.push(p);
  await assert.rejects(savePlanTheme("purple", 6, update));
  await assert.rejects(savePlanTheme("green", null, update));
  assert.equal(calls, 0);
  await assert.rejects(savePlanTheme("#AB12CD", 6, update), /其他页面/);
  await assert.rejects(savePlanTheme("#AB12CD", 6, update), /未能确认/);
  await savePlanTheme("#AB12CD", 6, update);
  assert.deepEqual(updates.map(p => p.planTheme), ["blue", "#ab12cd"]);
});

test("极浅和极深的自选色在日夜界面分别获得可辨识的强调色", () => {
  for (const hex of ["#ffffff", "#000000", "#80ff00", "#0000ff", "#777777", "#ffff00"]) {
    const { dark, light } = accentPair(hex);
    assert.match(dark, /^#[a-f0-9]{6}$/);
    assert.match(light, /^#[a-f0-9]{6}$/);
    assert.notEqual(dark, light);
  }
  assert.equal(accentPair("#000000").dark, "#000000");
  assert.equal(accentPair("#ffffff").light, "#ffffff");
});
