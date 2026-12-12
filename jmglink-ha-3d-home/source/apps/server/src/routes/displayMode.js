import path from "node:path";
import { readFile } from "node:fs/promises";
import { DEFAULT_PLAN_THEME, isPlanTheme } from "../../../../packages/schema/src/plan-theme.js";

const validMode = value => value === "2d" || value === "3d";
const endpoint = "/api/home/display-mode";

export function registerDisplayMode(app, { dataDir, projectStore, gateway }) {
  // 首页模式和平面图主题由整个实例共享，切换或导入户型不会改变它们。
  const file = path.join(dataDir, "home-display-mode.json");
  async function currentMode() {
    try {
      const { defaultDisplayMode, planTheme = DEFAULT_PLAN_THEME, version } =
        JSON.parse(await readFile(file, "utf8")) ?? {};
      if (!Number.isSafeInteger(version) || version < 0 ||
          !validMode(defaultDisplayMode) || !isPlanTheme(planTheme)) throw Error("显示模式配置无效");
      return { defaultDisplayMode, planTheme: planTheme.toLowerCase(), version };
    } catch (error) {
      if (error.code === "ENOENT") return { defaultDisplayMode: "3d", planTheme: DEFAULT_PLAN_THEME, version: 0 };
      throw error;
    }
  }

  function result(reply, preference) {
    reply.header("Cache-Control", "no-store").header("ETag", '"' + preference.version + '"');
    return preference;
  }
  app.get(endpoint, async (_request, reply) => result(reply, await currentMode()));
  app.put(endpoint, { bodyLimit: 1024 }, async (request, reply) => {
    const keys = Object.keys(request.body ?? {});
    const field = keys[0];
    if (keys.length !== 1 || !["defaultDisplayMode", "planTheme"].includes(field))
      return reply.code(400).send({ error: "每次只能修改默认显示模式或平面图主题中的一项" });
    const input = request.body[field];
    const theme = field === "planTheme";
    if (!(theme ? isPlanTheme(input) : validMode(input)))
      return reply.code(400).send({ error: theme ? "请选择有效的平面图主题" : "请选择 2D 或 3D" });
    const value = theme ? input.toLowerCase() : input;
    const match = request.headers["if-match"];
    if (match === undefined) return reply.code(428).send({ error: "请先读取显示设置" });
    const expected = /^"(0|[1-9]\d*)"$/.exec(match);
    if (!expected || !Number.isSafeInteger(Number(expected[1])))
      return reply.code(400).send({ error: "配置版本无效" });

    const outcome = await projectStore.enqueueWrite(async () => {
      const current = await currentMode();
      if (current.version !== Number(expected[1])) return { conflict: true, current };
      if (current[field] === value) return { current };
      const next = { ...current, [field]: value, version: current.version + 1 };
      if (!Number.isSafeInteger(next.version)) throw Error("显示设置版本超出范围");
      await projectStore.writeJsonAtomically(file, next);
      try {
        gateway.broadcast({ type: "home.display_mode_updated", payload: next });
      } catch {
        request.log.warn("显示设置已保存，通知其他页面失败");
      }
      return { current: next };
    });
    if (outcome.conflict) return reply.code(409).send({ current: outcome.current });
    return result(reply, outcome.current);
  });
}
