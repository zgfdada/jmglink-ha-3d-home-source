import { deduplicateInstanceModels, rewriteImportedModelUrls } from "../device-platform/model-catalog.js";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { normalizeSidebar } from "../../../../packages/schema/src/sidebar.js";
import { SIDEBAR_OVERVIEW_ID } from "../../../../packages/schema/src/sidebar-floors.js";
import { validateFloorplanProject } from "@ha3d/schema";
import { normalizeMotionLibraryPackage } from "../../../../packages/schema/src/motion-library.js";
import { readInstanceJson, INSTANCE_BODY_LIMIT } from "./instanceJson.js";
import { makeInstanceAssetStage, stagedModelAsset } from "../device-platform/instanceAssets.js";

import { portablePreferences } from '../../../../packages/schema/src/instance-preferences.js';

const bad = (message) => Object.assign(Error(message), { statusCode: 400 });
export function validateInstanceBackup(value) {
  if (
    value?.format !== "ha3d-instance-backup" ||
    ![1, 2].includes(value.version) ||
    !Array.isArray(value.projects) ||
    !value.projects.length
  )
    throw bad("完整实例备份格式不正确");
  if (value.version === 2 && !["redacted", "full"].includes(value.mode)) throw bad("Invalid backup mode");
  const ids = new Set();
  const projects = value.projects.map((raw) => {
    const check = validateFloorplanProject(raw);
    if (!check.valid || !check.project)
      throw bad("户型数据不正确：" + check.issues.join("; "));
    const p = check.project;
    if (ids.has(p.id)) throw bad("户型 ID 重复");
    ids.add(p.id);
    return p;
  });
  if (!ids.has(value.currentProjectId)) throw bad("当前户型不存在");
  if (
    value.devicePlatform?.format !== "ha3d-device-platform" ||
    !value.devicePlatform.controlLibrary
  )
    throw bad("缺少完整设备平台或控件库");
  if (value.devicePlatform.motionLibrary) {
    try {
      normalizeMotionLibraryPackage(value.devicePlatform.motionLibrary);
    } catch (error) {
      throw bad(error.message);
    }
  }
  if (
    !value.sidebars ||
    typeof value.sidebars !== "object" ||
    Array.isArray(value.sidebars)
  )
    throw bad("缺少侧栏工作区");
  for (const model of value.devicePlatform.modelTemplates || [])
    if (
      model.source?.type === "upload" &&
      !(value.devicePlatform.assets || []).some(
        (a) =>
          a.modelTemplateId === model.id &&
          (stagedModelAsset(a) || (typeof a.dataBase64 === "string" && a.dataBase64.length)),
      )
    )
      throw bad("上传模型缺少文件");
  for (const field of ["projectReleases", "projectDrafts", "projectTests"])
    if (!Array.isArray(value.deviceHistory?.[field]))
      throw bad("缺少设备编辑记录");
  const sidebars = {};
  for (const [key, entry] of Object.entries(value.sidebars)) {
    if (
      !entry ||
      typeof entry !== "object" ||
      ["__proto__", "constructor", "prototype"].includes(key)
    )
      throw bad("侧栏条目错误");
    let projectId = key,
      floorId = entry.floorId;
    if (key.startsWith("floor:")) {
      try {
        const scope = JSON.parse(key.slice(6));
        if (
          !Array.isArray(scope) ||
          scope.length !== 2 ||
          scope.some((v) => typeof v !== "string")
        )
          throw Error();
        [projectId, floorId] = scope;
      } catch {
        throw bad("侧栏作用域错误");
      }
    }
    const project = projects.find((p) => p.id === projectId);
    if (
      !project ||
      (floorId &&
        floorId !== SIDEBAR_OVERVIEW_ID &&
        !project.floors.some((f) => f.id === floorId))
    )
      throw bad("侧栏引用了不存在的户型或楼层");
    sidebars[key] = {
      ...entry,
      draft: normalizeSidebar(entry.draft),
      published: normalizeSidebar(entry.published),
    };
  }
  return { ...value, projects, sidebars };
}
export async function exportInstance(projects, platform, sidebars) {
  await Promise.all([
    projects.writeQueue,
    sidebars.queue,
    platform.writeQueue,
    platform.controlLibrary?.queue,
    platform.motionLibrary?.queue,
  ]);
  const devicePlatform = structuredClone(await platform.exportBundle());
  for (const model of devicePlatform.modelTemplates || [])
    if (
      model.source?.type === "upload" &&
      !(devicePlatform.assets || []).some((a) => a.modelTemplateId === model.id)
    )
      throw Error(
        `模型 ${model.name || model.id} 缺少文件，无法生成完整实例备份`,
      );
  return {
    format: "ha3d-instance-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    currentProjectId: projects.currentProjectId,
    projects: projects
      .listProjects()
      .map((p) => structuredClone(projects.getProject(p.id))),
    ...(projects.textureLibrary && {textureLibrary: await projects.textureLibrary.exportEntries(), texturePreferences: projects.textureLibrary.getPreferences()}),
    devicePlatform,
    deviceHistory: Object.fromEntries(
      ["projectReleases", "projectDrafts", "projectTests"].map((k) => [
        k,
        structuredClone(platform[k]),
      ]),
    ),
    sidebars: structuredClone(sidebars.state),
  };
}

// Serialize one history entry or uploaded model at a time. A complete instance
// may contain tens of MiB of history and Base64 data, so JSON.stringify on the
// whole backup would briefly retain several full-sized copies in the Node heap.
export async function* serializeInstanceBackup(projects, platform, sidebars, portable) {
  await Promise.all([
    projects.writeQueue,
    sidebars.queue,
    platform.writeQueue,
    platform.controlLibrary?.queue,
    platform.motionLibrary?.queue,
  ]);
  const strip = portable?.mode === "redacted"
    ? (key, value) => /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|ha[_-]?token|token|password|passwd|secret|client[_-]?secret|authorization|cookie|set-cookie|private[_-]?key)$/i.test(key) ? undefined : value
    : undefined;
  const encode = value => JSON.stringify(value, strip);
  const { assets: ignoredAssets, ...devicePlatform } =
    await platform.exportBundle({ includeAssets: false });
  void ignoredAssets;
  yield `{"format":"ha3d-instance-backup","version":${portable ? 2 : 1},"exportedAt":${JSON.stringify(new Date().toISOString())},`;
  if (portable) yield `"mode":${JSON.stringify(portable.mode)},"instanceSettings":${JSON.stringify(portable.instanceSettings ?? {})},"browserPreferences":${JSON.stringify(portable.browserPreferences ?? {})},`;
  yield `"currentProjectId":${JSON.stringify(projects.currentProjectId)},"projects":[`;
  let first = true;
  for (const item of projects.listProjects()) {
    if (!first) yield ",";
    yield encode(projects.getProject(item.id));
    first = false;
  }
  if (projects.textureLibrary) {
    yield `],"texturePreferences":${JSON.stringify(projects.textureLibrary.getPreferences())},"textureLibrary":[`;
    first = true;
    for (const {id} of projects.textureLibrary.list()) {
      if (!first) yield ",";
      yield JSON.stringify(await projects.textureLibrary.get(id));
      first = false;
    }
  }
  yield `],"devicePlatform":${encode(devicePlatform).slice(0, -1)},"assets":[`;
  first = true;
  for (const model of platform.modelTemplates) {
    if (model.source?.type !== "upload") continue;
    const asset = await platform.exportModelAsset(model);
    if (!asset)
      throw Error(
        `模型 ${model.name || model.id} 缺少文件，无法生成完整实例备份`,
      );
    if (!first) yield ",";
    yield JSON.stringify(asset);
    first = false;
  }
  yield `]},"deviceHistory":{`;
  first = true;
  for (const key of ["projectReleases", "projectDrafts", "projectTests"]) {
    if (!first) yield ",";
    yield `${JSON.stringify(key)}:[`;
    for (let index = 0; index < platform[key].length; index++) {
      if (index) yield ",";
      yield encode(platform[key][index]);
    }
    yield "]";
    first = false;
  }
  yield `},"sidebars":${encode(sidebars.state)}}`;
}

export async function writeInstanceBackup(file, projects, platform, sidebars, portable) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await pipeline(
      Readable.from(serializeInstanceBackup(projects, platform, sidebars, portable)),
      createWriteStream(temporary, { mode: 0o600 }),
    );
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function restoreInstance(
  value,
  projects,
  platform,
  sidebars,
  { previousBackupPath, takeOwnership = false, settings } = {},
) {
  const next = validateInstanceBackup(value),
    previous = previousBackupPath
      ? null
      : await exportInstance(projects, platform, sidebars);
  let modelDeduplication;
  try {
    if (!takeOwnership) {
      const { assets = [], ...metadata } = next.devicePlatform;
      next.devicePlatform = { ...structuredClone(metadata), assets: assets.map(asset => ({...asset})) };
      next.deviceHistory = structuredClone(next.deviceHistory);
    }
    modelDeduplication = deduplicateInstanceModels(next);
    await platform.importBundle(next.devicePlatform, {
      persist: false,
      releaseAssets: takeOwnership,
    });
    rewriteImportedModelUrls(next, platform.getModelTemplates());
    for (const key of ["projectReleases", "projectDrafts", "projectTests"])
      platform[key] = takeOwnership
        ? next.deviceHistory[key]
        : structuredClone(next.deviceHistory[key]);
    await platform.persistAll();
    await projects.replaceAll(next.projects, next.currentProjectId, next.textureLibrary, next.texturePreferences);
    await sidebars.replaceState(next.sidebars);
    if (next.version === 2) await settings?.apply(next.instanceSettings ?? {}, next.mode);
  } catch (error) {
    const rollbackStage = previousBackupPath ? await makeInstanceAssetStage(path.dirname(path.dirname(previousBackupPath))) : null;
    try {
    const rollback =
      previous ??
      (await readInstanceJson(createReadStream(previousBackupPath), { stage: rollbackStage }));
    const results = await Promise.allSettled([
      (async () => {
        await platform.importBundle(rollback.devicePlatform, {
          persist: false,
          releaseAssets: true,
        });
        for (const k of ["projectReleases", "projectDrafts", "projectTests"])
          platform[k] = rollback.deviceHistory[k];
        await platform.persistAll();
      })(),
      projects.replaceAll(rollback.projects, rollback.currentProjectId, rollback.textureLibrary, rollback.texturePreferences),
      sidebars.replaceState(rollback.sidebars),
      rollback.version === 2 && settings?.apply(rollback.instanceSettings ?? {}, rollback.mode, {recover:true}),
    ]);
    if (results.some((r) => r.status === "rejected"))
      throw Error(
        "导入失败且部分回滚未完成，请使用恢复前备份：" + error.message,
      );
    error.instanceRollbackComplete = true;
    throw error;
    } finally { await rollbackStage?.dispose(); }
  }
  return {
    projects: next.projects.length,
    currentProjectId: next.currentProjectId,
    modelDeduplication,
  };
}
const restoreJournal = root => path.join(root, "instance-backups", "restore-pending.json");

async function createRestoreJournal(root, previousBackupPath) {
  const marker = restoreJournal(root);
  const temporary = `${marker}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ backup: path.basename(previousBackupPath) }), { flag: "wx", mode: 0o600, flush: true });
    await rename(temporary, marker);
  } finally { await rm(temporary, { force: true }); }
}

export async function recoverInterruptedInstanceRestore({ projects, platform, sidebars, dataDir, settings }) {
  const marker = restoreJournal(dataDir);
  let contents;
  try { contents = await readFile(marker, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
  const { backup } = JSON.parse(contents);
  if (typeof backup !== "string" || !/^before-import-[0-9]+-[0-9a-f-]{36}\.json$/.test(backup))
    throw Error("Invalid instance restore recovery marker");
  const stage = await makeInstanceAssetStage(dataDir);
  try {
    const original = validateInstanceBackup(await readInstanceJson(
      createReadStream(path.join(path.dirname(marker), backup)), { stage },
    ));
    await platform.importBundle(original.devicePlatform, { persist: false, releaseAssets: true });
    rewriteImportedModelUrls(original, platform.getModelTemplates());
    for (const k of ["projectReleases", "projectDrafts", "projectTests"]) platform[k] = original.deviceHistory[k];
    await platform.persistAll();
    await projects.replaceAll(original.projects, original.currentProjectId, original.textureLibrary, original.texturePreferences);
    await sidebars.replaceState(original.sidebars);
    if (original.version === 2 && settings) await settings.apply(settings.validate(original.instanceSettings ?? {}, original.mode), original.mode, {recover:true,startup:true});
    await rm(marker);
    return true;
  } finally { await stage.dispose(); }
}

export async function registerInstanceBackup(
  app,
  { projects, platform, sidebars, dataDir, writeGate, settings, backupAuthorization = () => false, onRestored = () => {} },
) {
  await app.register(async function instanceRoutes(app) {
    let busy = false;
    let receiving = false;
    let recoveryRequired = false;
    if (await recoverInterruptedInstanceRestore({ projects, platform, sidebars, dataDir, settings })) {
      app.log.warn("Recovered the previous instance after an interrupted restore");
    }
    app.removeContentTypeParser("application/json");
    app.addContentTypeParser("application/json", async (req, payload) => {
      const stage = await makeInstanceAssetStage(dataDir);
      req.instanceAssetStage = stage;
      try { return await readInstanceJson(payload, { stage, limit: req.routeOptions.url.endsWith('/export') ? 12*1024*1024 : INSTANCE_BODY_LIMIT }); }
      catch (error) { await stage.dispose(); req.instanceAssetStage = null; throw error; }
    });
    const cleanStage = async (req) => {
      const stage = req.instanceAssetStage;
      req.instanceAssetStage = null;
      await stage?.dispose().catch(error => req.log.warn({ code: error.code }, "Instance upload cleanup failed"));
    };
    app.addHook("onSend", async (req, reply, payload) => {
      await cleanStage(req);
      return payload;
    });
    app.addHook("onResponse", async (req) => {
      if (req.instanceImportOwner) receiving = false;
      await cleanStage(req);
    });
    async function requireFullBackupAccess(req) {
      if ((req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") ||
          !(await backupAuthorization(req.headers["x-ha3d-backup-key"]))) {
        throw Object.assign(Error("Administrator backup key required"), {statusCode:403});
      }
    }
    const sendBackup = async (_req, reply, mode, browserPreferences = {}) => {
      if (busy)
        throw Object.assign(Error("正在恢复，请稍后"), { statusCode: 409 });
      const file = path.join(
        dataDir,
        "instance-backups",
        `export-${randomUUID()}.json`,
      );
      const write = async () =>
        writeInstanceBackup(file, projects, platform, sidebars, {
          mode, browserPreferences, instanceSettings: await settings?.snapshot(mode),
        });
      if (writeGate) await writeGate.exclusive(write);
      else await write();
      const stream = createReadStream(file);
      stream.once("close", () => {
        void rm(file, { force: true });
      });
      const label = mode === "full" ? "\u542b\u654f\u611f\u4fe1\u606f" : "\u8131\u654f";
      const fileName = `3dhome-instance-${label}-${new Date().toISOString().slice(0,10)}.json`;
      return reply.header("Cache-Control", "no-store")
        .header("Content-Disposition", "attachment; filename*=UTF-8\x27\x27" + encodeURIComponent(fileName))
        .type("application/json").send(stream);
    };
    app.get("/api/instance-backup", (req, reply) => sendBackup(req, reply, "redacted"));
    app.post("/api/instance-backup/export", {bodyLimit: 12 * 1024 * 1024}, async (req, reply) => {
      const mode = req.body?.mode ?? "redacted";
      if (!["redacted", "full"].includes(mode)) throw bad("Invalid backup mode");
      if (mode === "full") await requireFullBackupAccess(req);
      return sendBackup(req, reply, mode, portablePreferences(req.body?.browserPreferences));
    });
    app.post(
      "/api/instance-backup",
      {
        bodyLimit: INSTANCE_BODY_LIMIT,
        onRequest: async (req) => {
          const site = req.headers["sec-fetch-site"];
          if (
            (site && site !== "same-origin") ||
            (!site &&
              req.headers.origin &&
              new URL(req.headers.origin).host !== req.headers.host)
          )
            throw Object.assign(Error("不允许跨站恢复实例"), {
              statusCode: 403,
            });
          if (!req.headers["content-type"]?.startsWith("application/json"))
            throw Object.assign(Error("需要 JSON"), { statusCode: 415 });
          if (recoveryRequired)
            throw Object.assign(Error("上次恢复未完成，请先恢复原实例"), { statusCode: 503 });
          if (receiving || busy)
            throw Object.assign(Error("正在恢复，请稍后"), { statusCode: 409 });
          receiving = true;
          req.instanceImportOwner = true;
          req.raw.once("aborted", () => {
            if (req.instanceImportOwner) {
              req.instanceImportOwner = false;
              receiving = false;
            }
          });
          const size = Number(req.headers["content-length"]);
          if (size > INSTANCE_BODY_LIMIT)
            throw Object.assign(Error("备份超过 128MB"), { statusCode: 413 });
        },
      },
      async (req) => {
        if (req.body?.confirm !== true) throw bad("请先确认替换当前实例");
        if (busy)
          throw Object.assign(Error("正在恢复，请稍后"), { statusCode: 409 });
        const backup = req.body.backup;
        req.body = null;
        validateInstanceBackup(backup);
        if (backup.version === 2) {
          if (backup.mode === "full") await requireFullBackupAccess(req);
          backup.instanceSettings = settings?.validate(backup.instanceSettings ?? {}, backup.mode);
          backup.browserPreferences = portablePreferences(backup.browserPreferences);
        }
        req.log.info(
          {
            event: "instance-import",
            stage: "validated",
            heapMiB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
          },
          "Instance import validated",
        );
        const restore = async () => {
          busy = true;
          try {
            const directory = path.join(dataDir, "instance-backups");
            const previousBackupPath = path.join(
              directory,
              `before-import-${Date.now()}-${randomUUID()}.json`,
            );
            await writeInstanceBackup(
              previousBackupPath,
              projects,
              platform,
              sidebars,
              settings && backup.version === 2 ? {
                mode: backup.mode,
                instanceSettings: await settings.snapshot(backup.mode, {recover:true}),
              } : undefined,
            );
            req.log.info(
              {
                event: "instance-import",
                stage: "previous-backup-saved",
                heapMiB: Math.round(
                  process.memoryUsage().heapUsed / 1024 / 1024,
                ),
              },
              "Previous instance backup saved",
            );
            await createRestoreJournal(dataDir, previousBackupPath);
            let result;
            try {
              result = await restoreInstance(backup, projects, platform, sidebars, { previousBackupPath, takeOwnership: true, settings });
            } catch (error) {
              if (error.instanceRollbackComplete) await rm(restoreJournal(dataDir));
              else recoveryRequired = true;
              throw error;
            }
            try { await rm(restoreJournal(dataDir)); }
            catch (error) { recoveryRequired = true; throw error; }
            onRestored();
            req.log.info(
              {
                event: "instance-import",
                stage: "completed",
                heapMiB: Math.round(
                  process.memoryUsage().heapUsed / 1024 / 1024,
                ),
              },
              "Instance import completed",
            );
            return {...result, ...(backup.version === 2 && {browserPreferences:backup.browserPreferences})};
          } finally {
            busy = false;
          }
        };
        return writeGate ? writeGate.exclusive(restore) : restore();
      },
    );
  });
}
