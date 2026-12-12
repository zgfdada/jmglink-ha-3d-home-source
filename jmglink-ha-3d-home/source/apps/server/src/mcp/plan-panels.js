import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { allow, clean, fail, hash } from "./store.js";
import { editPanelSections, panelOperations } from "./panel-operations.js";
import { planControlRows } from "../../../../packages/schema/src/plan-control-rows.js";
import {
  normalizePlanPanels,
  panelDevicePattern,
  panelIcons,
} from "../../../../packages/schema/src/plan-panels.js";
import {
  buildTargets,
  byControl,
  panelDefaultInfo,
  panelMetricLabels,
  panelPresets,
} from "../../../../packages/schema/src/plan-panel-choices.js";

const id = z.string().min(1).max(128);
const location = z
  .object({
    projectId: id,
    scope: z.enum(["home", "floor", "room"]),
    floorId: id.optional(),
    roomId: id.optional(),
  })
  .strict();
const draft = location.extend({
  baseVersion: z.number().int().nonnegative(),
  operations: panelOperations,
});
const sameArea = (a, b) => a.scope === b.scope && a.floorId === b.floorId && a.roomId === b.roomId;

function resolveArea(project, area) {
  const floors = project.floors.filter((f) => f.id === area.floorId);
  const rooms = floors[0]?.rooms.filter((r) => r.id === area.roomId) ?? [];
  if (
    (area.scope !== "home") !== (area.floorId !== undefined) ||
    (area.scope === "room") !== (area.roomId !== undefined) ||
    (area.floorId && floors.length !== 1) ||
    (area.roomId && rooms.length !== 1)
  )
    throw fail("VALIDATION_FAILED", "范围不明确，请核对项目、楼层和房间 ID", 422);
  return rooms[0]?.name ?? floors[0]?.name ?? project.name;
}

// Project access covers existing bindings. Only a client with access to
// every entity can also discover unplaced devices from the HA registry.
export function projectPanelRows(project, ha, client) {
  const hasState = client.scopes.includes("ha.state.read");
  const authorized = new Set(client.resources.entities);
  const allEntities = hasState && authorized.has("*");
  const available = hasState ? (ha.getEntities?.() ?? []) : [];
  const states = allEntities ? available : available.filter((item) => authorized.has(item.entityId));
  const registry = allEntities ? (ha.getDevices?.() ?? []) : [];
  return planControlRows(
    project,
    states,
    registry,
    !!ha.getStatus?.().connected,
    allEntities ? null : authorized,
  );
}

function readArea(engine, client, address) {
  const { projectId, ...area } = address;
  const project = engine.project(client, projectId);
  const name = resolveArea(project, area);
  const rows = engine.panelRows(project, engine.ha, client);
  const entries =
    area.scope === "home"
      ? rows
      : rows.filter(
          (row) =>
            project.floors[row.floorIndex]?.id === area.floorId &&
            (area.scope === "floor" || row.roomId === area.roomId),
        );
  const tools = {
    keyOf: (row) => row.entityId,
    displayType: (row) => row.displayKind || row.kind,
    known: (kind) => !!kind,
    title: (row) => row.name || row.entityId,
    roomName: (row) => project.floors[row.floorIndex]?.rooms.find((r) => r.id === row.roomId)?.name,
    unavailable: (row) => !!row.unavailable,
  };
  const ctx = { project, scope: area.scope, inventory: rows, homeInventory: [] };
  const allTargets = buildTargets(ctx, entries, tools).filter((t) => t.items.length);
  const presets = panelPresets(area.scope, name, allTargets);
  const defaults = {
    info: panelDefaultInfo(area.scope, new Set(entries.map((row) => row.kind))),
    actions: presets.initial,
  };
  const overrides = project.planPanels?.find((it) => sameArea(it, area)) ?? {};
  const current = { info: overrides.info ?? defaults.info, actions: overrides.actions ?? defaults.actions };
  const permitted = (key) =>
    client.scopes.includes("ha.state.read") &&
    panelDevicePattern.test("device:" + key) &&
    (client.resources.entities.includes("*") || client.resources.entities.includes(key));
  const targets = allTargets.filter((t) => t.items.every((row) => permitted(row.entityId)));
  const metrics = Object.entries(panelMetricLabels).map(([id, label]) => ({ id, label }));
  for (const [key, row] of byControl(entries, tools)) {
    if (permitted(key))
      metrics.push({ id: "device:" + key, label: tools.title(row), room: tools.roomName(row) });
  }
  return {
    project,
    area,
    name,
    overrides,
    current,
    defaults,
    metrics,
    targets,
    presets: presets.all.filter((p) => p.steps.every((s) => targets.some((t) => t.id === s.target))),
  };
}

function describeArea(engine, client, address) {
  const a = readArea(engine, client, address);
  return {
    ...address,
    name: a.name,
    version: a.project.version,
    current: clean(a.current),
    defaults: clean(a.defaults),
    customized: ["info", "actions"].filter((k) => Object.hasOwn(a.overrides, k)),
    icons: panelIcons,
    metrics: a.metrics,
    presets: a.presets,
    targets: a.targets.map(({ id, label, group, items, ops }) => ({
      id,
      label,
      group,
      count: items.length,
      ops,
    })),
  };
}

function prepareChange(engine, client, input) {
  const { baseVersion, operations, ...address } = input;
  const { projectId } = address;
  allow(client, "home3d.draft.write", "projects", projectId);
  allow(client, "home3d.project.write", "projects", projectId);
  const { project, area, overrides, current, defaults, metrics, targets } = readArea(
    engine,
    client,
    address,
  );
  if (project.version !== baseVersion) throw fail("REVISION_CONFLICT", "请重新读取当前区域和版本", 409);
  const next = editPanelSections(overrides, defaults, operations);
  const members = [];
  if (!isDeepStrictEqual(next.info, overrides.info)) {
    for (const row of next.info ?? []) {
      if (!metrics.some((m) => m.id === row.source))
        throw fail("RESOURCE_DENIED", "信息源不在当前区域或未授权");
    }
  }
  if (!isDeepStrictEqual(next.actions, overrides.actions)) {
    for (const action of next.actions ?? []) {
      for (const step of action.steps) {
        const target = targets.find((t) => t.id === step.target);
        if (!target?.ops.some((op) => op.id === step.op))
          throw fail("RESOURCE_DENIED", "步骤目标不在区域内、未授权、离线或不支持此指令");
        members.push([step.target, target.items.map((row) => row.entityId).sort()]);
      }
    }
  }
  const panels = (project.planPanels ?? []).filter((it) => !sameArea(it, area));
  if (next.info || next.actions) panels.push({ ...area, ...next });
  const normalized = normalizePlanPanels(panels, project.floors);
  if (!isDeepStrictEqual(panels, normalized))
    throw fail("VALIDATION_FAILED", "区域配置超限或包含不支持的内容", 422);
  const proposed = { ...project };
  if (normalized.length) proposed.planPanels = normalized;
  else delete proposed.planPanels;
  const after = { info: next.info ?? defaults.info, actions: next.actions ?? defaults.actions };
  return { proposed, preview: { before: current, after, memberHash: hash(members) } };
}

export function recheckPanels(engine, client, plan) {
  const { before, after, memberHash, ...input } = plan.payload;
  const change = prepareChange(engine, client, input);
  if (!isDeepStrictEqual(change.preview, { before, after, memberHash }))
    throw fail("REVISION_CONFLICT", "区域设备或默认配置已变化，请重新读取并创建草稿", 409);
  return change.proposed;
}

export function registerPlanPanelTools(tool, engine, client) {
  tool(
    "home3d.plan_panels.get",
    "读取全屋、指定楼层或房间的信息栏和快捷操作，列出当前配置、默认项、允许的信息源、目标、指令与预设。楼层传 floorId，房间还需 roomId。",
    location,
    (args) => describeArea(engine, client, args),
    true,
  );
  tool(
    "home3d.draft.plan_panels",
    "根据 get 的版本和区域原子编辑两栏。索引从 0 开始，操作按顺序生效，reset 恢复默认，clear 留空。仅生成草稿，使用 changes.validate/apply 保存，不执行设备动作。",
    draft,
    async (input) => {
      const { preview } = prepareChange(engine, client, input);
      const plan = await engine.store.addPlan(
        client,
        "plan-panels",
        { ...input, ...preview },
        input.baseVersion,
        "home3d.project.write",
        { kind: "projects", id: input.projectId },
      );
      return engine.store.publicPlan(plan);
    },
  );
}
