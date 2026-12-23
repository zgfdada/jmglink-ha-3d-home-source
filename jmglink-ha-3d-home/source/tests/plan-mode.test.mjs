import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

test("2D 与 3D 下载同一个全局包，不附带项目或区域", async () => {
  const { downloadPanelSkill } = await import("../apps/web/src/app/plan2d/panel-skill.js");
  const scene = await readFile(new URL("../apps/web/src/app/sidebar-development/renderer.jsx", import.meta.url), "utf8");
  const href = scene.match(/href="([^"]+)" download aria-describedby="scene-skill-tip"/)[1];
  assert.equal(href, "agent-skills/ha3d-mcp-workflow.zip");
  let clicks = 0;
  const document = {
    body: { append() {} },
    createElement() {
      return {
        click() {
          assert.equal(this.href, href);
          assert.equal(this.download, "ha3d-mcp-workflow.zip");
          clicks++;
        },
        remove() {},
      };
    },
  };
  runInNewContext("(" + downloadPanelSkill.toString() + ")()", { document });
  assert.equal(clicks, 1);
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
