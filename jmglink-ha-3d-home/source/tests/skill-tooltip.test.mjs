import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const app = new URL("../apps/web/src/app/", import.meta.url);
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("skill-tooltip.js", app))],
  bundle: true, write: false, format: "iife", globalName: "tips", loader: { ".css": "empty" },
});

test("两种视图分别说明 Skill 用途，并保留原本的下载入口", async () => {
  const read = file => readFile(new URL(file, app), "utf8");
  const plan = await read("plan2d/scope-sidebar.js");
  assert.match(plan, /data-skill aria-describedby="plan-skill-tip"/);
  assert.match(plan, /downloadPanelSkill\(ctx\)/);
  assert.match(await read("plan2d/main.js"), /plan-skill-tip[\s\S]*当前区域的信息栏和快捷操作/);
  const scene = await read("sidebar-development/renderer.jsx");
  assert.match(scene, /href="agent-skills\/ha3d-mcp-workflow.zip" download aria-describedby="scene-skill-tip"/);
  assert.match(scene, /scene-skill-tip[\s\S]*摆放模型、绑定设备、设置动画和联动/);
});

test("悬停或键盘聚焦时出现，避开窗口边缘，支持退出且不拦截下载", () => {
  function target() {
    return { addEventListener(type, cb) { this[type] = cb; } };
  }
  const tip = { ...target(), style: {}, offsetWidth: 280, offsetHeight: 90,
    setAttribute(name, value) { this[name] = value; }, remove() { this.removed = true; },
    matches: () => false };
  const doc = { ...target(), documentElement: { clientWidth: 390, clientHeight: 640 },
    createElement: () => tip, body: { append() {} } };
  const win = target();
  const context = { document: doc, window: win, AbortController, setTimeout, clearTimeout };
  runInNewContext(bundle.outputFiles[0].text, context);
  let rect = { left: 320, right: 380, top: 21, bottom: 60 };
  const button = { contains: el => el === button, getBoundingClientRect: () => rect,
    matches: query => query === ":focus-visible" };
  const root = { ...target(), querySelector: () => button };
  const dispose = context.tips.bindSkillTooltip(root, "scene-skill-tip", "说明");
  assert.ok(tip.hidden);
  assert.equal(tip.role, "tooltip");
  root.pointerover({ target: button, pointerType: "touch" });
  assert.ok(tip.hidden);
  root.pointerover({ target: button, pointerType: "mouse" });
  assert.equal(tip.hidden, false);
  assert.deepEqual([tip.style.left, tip.style.top], ["100px", "68px"]);
  doc.keydown({ key: "Escape" });
  assert.ok(tip.hidden);
  rect = { left: 4, right: 140, top: 600, bottom: 620 };
  root.focusin({ target: button, type: "focusin" });
  assert.equal(tip.hidden, false);
  assert.deepEqual([tip.style.left, tip.style.top], ["10px", "502px"]);
  root.click();
  assert.ok(tip.hidden);
  dispose();
  assert.ok(tip.removed);
});
