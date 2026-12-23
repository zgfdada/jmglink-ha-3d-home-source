import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import Fastify from "fastify";
import { createSkillArchive, registerSkillPackageRoutes, skillNames } from "../apps/server/src/voice-assistant/SkillPackages.js";
function unzipLocal(buffer) {
  const files = new Map(); let cursor = 0;
  while (buffer.readUInt32LE(cursor) === 0x04034b50) {
    const size = buffer.readUInt32LE(cursor + 18), length = buffer.readUInt16LE(cursor + 26), extra = buffer.readUInt16LE(cursor + 28);
    const name = buffer.subarray(cursor + 30, cursor + 30 + length).toString();
    const start = cursor + 30 + length + extra;
    files.set(name, inflateRawSync(buffer.subarray(start, start + size)).toString());
    cursor = start + size;
  }
  assert.equal(buffer.readUInt32LE(cursor), 0x02014b50);
  assert.equal(buffer.readUInt32LE(buffer.length - 22), 0x06054b50);
  return files;
}
test("平台文档与脚本在服务内可读，ZIP 包含当前澄清和播报逻辑", async () => {
  for (const name of skillNames) {
    const files = unzipLocal(await createSkillArchive(name));
    assert.match(files.get(name + "/SKILL.md"), /^---/);
    if(name === 'ha3d-mcp-workflow'){
      const doc = files.get(name + "/SKILL.md");
      assert.match(doc, /home3d\.plan_panels\.get/);
      assert.match(doc, /home3d\.draft\.plan_panels/);
      assert.match(doc, /changes\.validate/);
      assert.match(doc, /changes\.apply/);
      assert.match(doc, /全局通用，不预设项目或区域/);
      assert.match(doc, /收到含源码修改的计划/);
      assert.match(doc, /自定义家居[\s\S]*自定义设备/);
      assert.deepEqual([...files.keys()],[name+'/SKILL.md',name+'/references/mcp-tools.md']);
      assert.match(files.get(name+'/SKILL.md'), /MCP 优先/);
      assert.match(files.get(name+'/SKILL.md'), /version: "1\.2\.0"/);
      assert.match(files.get(name+'/SKILL.md'), /成套设备由独立单件组合/);
      assert.match(files.get(name+'/SKILL.md'), /必须在用户看过并确认上述视觉预览后/);
      assert.match(files.get(name+'/references/mcp-tools.md'), /home3d\.schemas\.get/);
      continue;
    }
    if(name === 'ha3d-sidebar-widget-design'){
      const {normalizeSidebar,defaultSidebar}=await import('../packages/schema/src/sidebar.js');
      const example=JSON.parse(files.get(name+'/assets/sidebar-example.json'));
      assert.deepEqual(normalizeSidebar(example),defaultSidebar());
      assert.ok(files.has(name+'/scripts/validate.mjs'));
      assert.match(files.get(name+'/references/style-guide.md'),/自然高度/);
      continue;
    }
    assert.ok(files.has(name + "/references/voice-playback.js"));
    assert.ok(files.has(name + "/references/voice-interaction.js"));
    assert.ok(files.has(name + "/scripts/probe.py"));
    assert.equal([...files.keys()].some((name) => name.endsWith(".env") || name.endsWith("voice-assistant.json")), false);
    if (name === "ha3d-hermes-telegram") assert.match(files.get(name + "/scripts/hermes-telegram-bridge/__init__.py"), /async def answer/);
  }
});
test("下载时即时打包文档更新，拒绝未列出的文件与目录穿越", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ha3d-skill-"));
  const name = skillNames[0], directory = path.join(root, name);
  await mkdir(directory);
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify({ name, files: ["SKILL.md"] }));
  await writeFile(path.join(directory, "SKILL.md"), "原文档");
  await writeFile(path.join(directory, ".env"), "must-not-be-exported");
  const app = Fastify(); await registerSkillPackageRoutes(app, root);
  app.get("/*", async () => "SPA fallback");
  t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
  let response = await app.inject({ url: "/agent-skills/" + name + ".zip" });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /application\/zip/);
  assert.match(response.headers["content-disposition"], /attachment/);
  assert.equal(unzipLocal(response.rawPayload).get(name + "/SKILL.md"), "原文档");
  await writeFile(path.join(directory, "SKILL.md"), "已更新的可读文档");
  response = await app.inject({ url: "/agent-skills/" + name + ".zip" });
  assert.equal(unzipLocal(response.rawPayload).get(name + "/SKILL.md"), "已更新的可读文档");
  response = await app.inject({ url: "/agent-skills/" + name + "/SKILL.md" });
  assert.equal(response.body, "已更新的可读文档");
  assert.equal((await app.inject({ url: "/agent-skills/unknown.zip" })).statusCode, 404);
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify({ name, files: ["SKILL.md", "../private.md"] }));
  assert.equal((await app.inject({ url: "/agent-skills/" + name + ".zip" })).statusCode, 503);
});

test("旧 2D 地址与统一 Skill 返回相同内容", async t => {
  const app = Fastify();
  t.after(() => app.close());
  await registerSkillPackageRoutes(app);
  for (const suffix of [".zip", "/SKILL.md"]) {
    const current = await app.inject("/agent-skills/ha3d-mcp-workflow" + suffix);
    const legacy = await app.inject("/agent-skills/ha3d-plan-panels" + suffix);
    assert.equal(current.statusCode, 200);
    assert.equal(legacy.statusCode, 200);
    assert.deepEqual(legacy.rawPayload, current.rawPayload);
  }
});
