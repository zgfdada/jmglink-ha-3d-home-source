import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

test("2D 下载 Skill 直接提供所选区域地址，房间特殊字符保持为数据", async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("../apps/web/src/app/plan2d/panel-skill.js", import.meta.url))],
    bundle: true,
    write: false,
    globalName: "download",
    format: "iife",
    loader: { ".md": "text" },
  });
  let file,
    clicks = 0;
  const context = {
    Blob,
    URL: {
      createObjectURL(blob) {
        file = blob;
        return "blob:test";
      },
    },
    document: {
      body: { append() {} },
      createElement(tag) {
        assert.equal(tag, "a");
        return {
          click() {
            assert.equal(this.download, "SKILL.md");
            clicks++;
          },
          remove() {},
        };
      },
    },
    setTimeout() {},
  };
  runInNewContext(bundle.outputFiles[0].text, context);
  for (const scope of ["home", "floor", "room"]) {
    const project = { id: "p", name: "excluded-private-name" };
    const floor = { id: "f" };
    const room = { id: "room-\x60\x60\x60<id>" };
    context.download.downloadPanelSkill({ project, scope, floor, room });
    const text = await file.text();
    assert.match(text, /home3d\.draft\.plan_panels/);
    assert.doesNotMatch(text, /excluded-private-name|127\.0\.0\.1|18437|<id>/);
    assert.deepEqual(JSON.parse(text.trim().split("\n").at(-2)), {
      projectId: "p",
      scope,
      ...(scope !== "home" ? { floorId: "f" } : {}),
      ...(scope === "room" ? { roomId: room.id } : {}),
    });
  }
  assert.equal(clicks, 3);
});

test("平面图接入真实页面，未包含演示快照和旧的手动编辑入口", async () => {
  const root = new URL("../apps/web/", import.meta.url);
  const html = await readFile(new URL("plan2d.html", root), "utf8");
  assert.match(html, /<img class="brandmark" src="\.\/src\/app\/support-project-icon\.png"/);
  assert.match(html, /src="\.\/src\/app\/plan2d\/main\.js"/);
  assert.doesNotMatch(html, /fixture|模拟设备|openProject/);
  const sidebar = await readFile(new URL("src/app/plan2d/scope-sidebar.js", root), "utf8");
  assert.match(sidebar, /下载 Skill/);
  assert.doesNotMatch(sidebar, /编辑 Skill|panelEditor/);
});

test("平面图与外层工具栏同步跟随横竖屏和手动配色", async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("../apps/web/src/app/plan2d/page-common.js", import.meta.url))],
    bundle: true, write: false, format: "iife",
  });
  const classes = {};
  const tools = {};
  const host = { style: { setProperty: (key, value) => { tools[key] = value; } } };
  const classList = { toggle: (key, active) => { classes[key] = active; } };
  const theme = { value: "auto" };
  const portrait = {
    matches: false,
    addEventListener(type, cb) { this[type] = cb; },
  };
  runInNewContext(bundle.outputFiles[0].text, {
    window: { frameElement: { closest: () => host }, addEventListener() {} },
    getComputedStyle: () => ({ getPropertyValue: key => key + (classes.night ? "-night" : "-day") }),
    document: {
      body: { classList, dataset: {} },
      getElementById: id => id === "theme" ? theme : { addEventListener() {}, removeAttribute() {} },
      querySelector: (sel) => sel === "#theme" ? theme : {},
      querySelectorAll: () => [],
    },
    matchMedia: (query) => query.includes("portrait") ? portrait : {},
  });
  const check = (night) => {
    assert.equal(classes.night, night);
    assert.equal(tools["--plan-tools-ink"], night ? "--accent-night" : "--accent-day");
    assert.equal(tools["--plan-tools-fill"], night ? "--panel-night" : "--panel-day");
  };
  check(false);
  portrait.matches = true;
  portrait.change();
  check(true);
  theme.value = "day";
  theme.onchange();
  check(false);
  portrait.matches = false;
  theme.value = "night";
  theme.onchange();
  check(true);
  theme.value = "auto";
  theme.onchange();
  check(false);
});
