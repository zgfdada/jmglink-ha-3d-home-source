import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { McpStore } from "../apps/server/src/mcp/store.js";

async function setup(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ha3d-quota-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await McpStore.create(directory);
  const scope = "home3d.draft.write";
  const makeClient = (id) => ({
    id, scopes: [scope], resources: { projects: ["project"] },
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
  const a = makeClient("shared-agents");
  const b = makeClient("another-client");
  const add = (client = a, target = store) =>
    target.addPlan(client, "project", {}, "base", scope, { kind: "projects", id: "project" });
  const records = (count, status, live, client = a) =>
    Array.from({ length: count }, (_, i) => ({
      id: [client.id, status, live, i].join(":"),
      clientId: client.id,
      status,
      expiresAt: new Date(Date.now() + (live ? 3_600_000 : -3_600_000)).toISOString(),
    }));
  return { directory, store, a, b, add, records };
}

test("expired drafts and terminal history free slots without deleting records", async (t) => {
  const { directory, store, a, add, records } = await setup(t);
  const history = [
    ...records(200, "draft", false), ...records(1, "applied", true),
    ...records(1, "failed", true), ...records(1, "unknown", true),
  ];
  store.state.plans.push(...history);
  await store.persist();
  const reopened = await McpStore.create(directory);
  const next = await add(a, reopened);
  assert.equal(next.status, "draft");
  const saved = await McpStore.create(directory);
  assert.equal(saved.state.plans.length, history.length + 1);
  for (const previous of history) assert.deepEqual(saved.plan(previous.id, a), previous);
});

test("200 active drafts are rejected for that client only", async (t) => {
  const { store, b, add, records } = await setup(t);
  store.state.plans.push(...records(200, "draft", true));
  await assert.rejects(add(), { code: "BUDGET_EXCEEDED" });
  assert.equal((await add(b)).clientId, b.id);
  assert.equal(store.state.plans.length, 201);
});

test("creating plans concurrently cannot exceed available slots and applying occupies one", async (t) => {
  const { store, add, records } = await setup(t);
  store.state.plans.push(...records(198, "draft", true), ...records(1, "applying", false));
  const results = await Promise.allSettled([add(), add()]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(results.find((x) => x.status === "rejected")?.reason.code, "BUDGET_EXCEEDED");
});
