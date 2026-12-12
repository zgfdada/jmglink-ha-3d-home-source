import { z } from "zod";
import {
  panelDevicePattern,
  panelGroupOps,
  panelIcons,
  panelLabelPattern,
  panelMetrics,
  panelOps,
} from "../../../../packages/schema/src/plan-panels.js";
import { fail } from "./store.js";

const limit = 24;
const object = (shape) => z.object(shape).strict();
const index = z
  .number()
  .int()
  .min(0)
  .max(limit - 1);
const section = z.enum(["info", "actions"]);
const device = z.string().regex(panelDevicePattern);
const label = z.string().trim().regex(panelLabelPattern);
const patch = (schema) =>
  schema
    .partial()
    .refine(
      (value) => Object.keys(value).length > 0 && !Object.values(value).includes(undefined),
      "补丁必须包含要修改的字段",
    );
const stepFields = object({
  target: z.union([z.enum(Object.keys(panelGroupOps)), device]),
  op: z.enum(panelOps),
});
const supported = ({ target, op }) =>
  !Object.hasOwn(panelGroupOps, target) || panelGroupOps[target].includes(op);
const step = stepFields.refine(supported, "设备组不支持该指令");
const items = {
  info: object({ label, source: z.union([z.enum(panelMetrics), device]) }),
  actions: object({ label, icon: z.enum(panelIcons), steps: z.array(step).min(1).max(limit) }),
};

const stepAddress = { index, stepIndex: index };
export const panelOperations = z
  .array(
    z.union([
      ...Object.entries(items).flatMap(([key, item]) => [
        object({ op: z.literal("add"), section: z.literal(key), index: index.optional(), item }),
        object({ op: z.literal("update"), section: z.literal(key), index, patch: patch(item) }),
      ]),
      object({ op: z.literal("remove"), section, index }),
      object({ op: z.literal("move"), section, index, to: index }),
      object({ op: z.enum(["clear", "reset"]), section }),
      object({ op: z.literal("step.add"), index, stepIndex: index.optional(), step }),
      object({ op: z.literal("step.update"), ...stepAddress, patch: patch(stepFields) }),
      object({ op: z.literal("step.remove"), ...stepAddress }),
      object({ op: z.literal("step.move"), ...stepAddress, to: index }),
    ]),
  )
  .min(1)
  .max(100)
  .describe(
    "依次编辑当前区域。下标从 0 开始，新增省略下标时追加，to 为移动后的下标。clear 留空，reset 恢复默认。",
  );

function invalid(i, message) {
  throw fail("VALIDATION_FAILED", `第 ${i + 1} 个操作：${message}`, 422);
}

function editList(list, change, i, steps) {
  const at = steps ? change.stepIndex : change.index;
  const op = steps ? change.op.slice("step.".length) : change.op;
  if (op === "add") {
    if (list.length >= limit) invalid(i, "每栏或每个按钮最多 24 项");
    const insertAt = at ?? list.length;
    if (insertAt > list.length) invalid(i, "插入位置超出范围");
    list.splice(insertAt, 0, steps ? change.step : change.item);
    return;
  }
  if (at >= list.length) invalid(i, "下标超出范围");
  switch (op) {
    case "update":
      list[at] = { ...list[at], ...change.patch };
      if (steps && !supported(list[at])) invalid(i, "设备组不支持该指令");
      break;
    case "remove":
      if (steps && list.length === 1) invalid(i, "按钮必须至少保留一个步骤");
      list.splice(at, 1);
      break;
    case "move": {
      if (change.to >= list.length) invalid(i, "目标下标超出范围");
      const [moved] = list.splice(at, 1);
      list.splice(change.to, 0, moved);
      break;
    }
  }
}

// Only materialize a default section on first edit. No mutation escapes a failed batch.
export function editPanelSections(overrides, defaults, operations) {
  const parsed = panelOperations.safeParse(operations);
  if (!parsed.success) {
    const [i] = parsed.error.issues[0].path;
    if (Number.isInteger(i)) invalid(i, "编辑参数无效");
    throw fail("VALIDATION_FAILED", "需要 1–100 个编辑操作", 422);
  }
  const result = {};
  for (const key of Object.keys(items)) {
    if (overrides?.[key] !== undefined) result[key] = structuredClone(overrides[key]);
  }
  for (const [i, change] of parsed.data.entries()) {
    const key = change.section ?? "actions";
    if (change.op === "reset") delete result[key];
    else if (change.op === "clear") result[key] = [];
    else {
      const list = (result[key] ??= structuredClone(defaults?.[key] ?? []));
      if (change.op.startsWith("step.")) {
        const action = list[change.index];
        if (!action) invalid(i, "按钮下标超出范围");
        editList(action.steps, change, i, true);
      } else {
        editList(list, change, i, false);
      }
    }
  }
  return result;
}
