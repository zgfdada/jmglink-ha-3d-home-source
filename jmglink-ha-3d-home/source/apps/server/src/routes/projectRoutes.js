import { createRequire } from "node:module";
import { exportFilename } from "../../../../packages/schema/src/export-filename.js";
const { version: appVersion } = createRequire(import.meta.url)("../../package.json");
const isImageDataUrl = (value) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(value);
export const COMPLETE_BACKUP_FORMAT = "ha3d-complete-backup";
export const COMPLETE_BACKUP_VERSION = 1;
const COMPLETE_BACKUP_BODY_LIMIT = 128 * 1024 * 1024;

export function createCompleteBackup(project, devicePlatform, textureLibrary, texturePreferences) {
    return {
        format: COMPLETE_BACKUP_FORMAT,
        version: COMPLETE_BACKUP_VERSION,
        appVersion,
        exportedAt: new Date().toISOString(),
        project,
        devicePlatform,
        ...(textureLibrary?.length ? {textureLibrary} : {}),
        ...(texturePreferences && Object.keys(texturePreferences).length ? {texturePreferences} : {}),
    };
}

export function parseProjectImport(payload) {
    if (payload?.format !== COMPLETE_BACKUP_FORMAT)
        return { project: payload, devicePlatform: undefined };
    if (payload.version !== COMPLETE_BACKUP_VERSION || !payload.project || !payload.devicePlatform)
        throw new Error("完整备份文件格式或版本不受支持");
    return { project: payload.project, devicePlatform: payload.devicePlatform,
        ...(payload.textureLibrary !== undefined ? {textureLibrary: payload.textureLibrary} : {}),
        ...(payload.texturePreferences !== undefined ? {texturePreferences: payload.texturePreferences} : {}) };
}

export async function importProjectPayload(store, platform, current, payload) {
    const imported = parseProjectImport(payload);
    if (!imported.devicePlatform)
        return store.saveProject({ ...imported.project, id: current.id, createdAt: current.createdAt });
    if (!platform)
        throw new Error("当前服务未启用设备平台完整备份恢复");
    const previousPlatform = await platform.exportBundle();
    let platformImported = false;
    try {
        await platform.importBundle(imported.devicePlatform);
        platformImported = true;
        return await store.saveProject({ ...imported.project, id: current.id, createdAt: current.createdAt },
            {textureEntries: imported.textureLibrary, texturePreferences:imported.texturePreferences, importTexturePreferences:true});
    }
    catch (error) {
        if (platformImported) {
            try {
                await platform.importBundle(previousPlatform);
            }
            catch (rollbackError) {
                throw new Error(`完整备份恢复失败，设备平台回滚也失败：${rollbackError instanceof Error ? rollbackError.message : "未知错误"}`);
            }
        }
        throw error;
    }
}
const assetBodySchema = {
    type: "object",
    required: ["type", "name", "url"],
    additionalProperties: false,
    properties: {
        type: { type: "string", enum: ["image", "model", "texture"] },
        name: { type: "string", minLength: 1, maxLength: 255 },
        url: { type: "string", minLength: 1, maxLength: 15 * 1024 * 1024 },
        metadata: { type: "object", additionalProperties: true },
    },
};
export async function registerProjectRoutes(app, store, gateway, platform) {
    app.get("/api/projects", async () => ({ projects: store.listProjects() }));
    app.get("/api/assets", async () => ({ assets: store.listAssets() }));
    app.post("/api/assets", { bodyLimit: 15 * 1024 * 1024, schema: { body: assetBodySchema } }, async (request, reply) => {
        try {
            const asset = await store.addAsset(request.body);
            gateway?.broadcast({ type: "project.updated", payload: store.getProject() });
            return reply.code(201).send({ asset });
        }
        catch (error) {
            return reply.code(400).send({ error: error instanceof Error ? error.message : "Unable to add asset" });
        }
    });
    app.get("/api/assets/:id", async (request, reply) => {
        const asset = store.getAsset(request.params.id);
        if (!asset)
            return reply.code(404).send({ error: "Asset not found" });
        return { asset };
    });
    app.delete("/api/assets/:id", async (request, reply) => {
        try {
            const asset = await store.deleteAsset(request.params.id);
            if (!asset)
                return reply.code(404).send({ error: "Asset not found" });
            gateway?.broadcast({ type: "project.updated", payload: store.getProject() });
            return reply.code(204).send();
        }
        catch (error) {
            return reply.code(400).send({ error: error instanceof Error ? error.message : "Unable to delete asset" });
        }
    });
    app.post("/api/projects", {
        schema: {
            body: {
                type: "object",
                additionalProperties: false,
                properties: {
                    name: { type: "string", minLength: 1, maxLength: 120 },
                    sourceProjectId: { type: "string", minLength: 1, maxLength: 255 },
                },
            },
        },
    }, async (request, reply) => {
        try {
            const project = await store.createProject(request.body);
            gateway?.broadcast({ type: "project.updated", payload: project });
            return reply.code(201).send({ project });
        }
        catch (error) {
            return reply.code(400).send({ error: error instanceof Error ? error.message : "Unable to create project" });
        }
    });
    app.get("/api/projects/current", async () => ({ project: store.getProject() }));
    app.get("/api/projects/:id", async (request, reply) => {
        const project = store.getProject(request.params.id);
        if (!project)
            return reply.code(404).send({ error: "Project not found" });
        return { project };
    });
    app.put("/api/projects/:id", async (request, reply) => {
        if (request.params.id !== request.body?.id) {
            request.log.warn({event:"project-save-rejected",reason:"project-id-mismatch"},"Project save rejected");
            return reply.code(400).send({ error: "项目编号与保存目标不一致" });
        }
        const started = performance.now();
        const onPhase = phase => request.log.info({event:"project-save-phase",phase,elapsedMs:Math.round(performance.now()-started)},"Project save progress");
        request.log.info({event:"project-save-received",version:request.body.version,floorCount:request.body.floors?.length,deviceCount:request.body.floors?.reduce((sum,floor)=>sum+(floor.devices?.length||0),0),bytes:request.headers["content-length"]},"Project save received");
        let project;
        try {
            const match = request.headers["if-match"];
            if(match===undefined)throw Object.assign(new Error("请刷新页面以启用保存版本保护，当前编辑请先导出备份"),{statusCode:428});
            const expectedVersion = Number(String(match).replace(/^"|"$/g,""));
            if (match !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0))
                throw Object.assign(new Error("保存版本无效"), {statusCode:400});
            project = await store.saveProject(request.body, {onPhase, expectedVersion});
        }
        catch (error) {
            const message = error instanceof Error ? error.message : "Invalid project";
            request.log.warn({ event: "project-save-rejected", reason: message.includes("重复放置") ? "duplicate-device" : message.includes("未关联墙体") ? "unbound-opening" : "invalid-project" }, "Project save rejected");
            return reply.code(error.statusCode || (error.code ? 500 : 422)).send({ error: error.code ? "保存失败，请检查服务器存储，当前编辑已保留" : message });
        }
        onPhase("broadcast-start");
        gateway?.broadcast({ type: "project.updated", payload: project });
        onPhase("response-ready");
        return { project };
    });
    app.delete("/api/projects/:id", async (request, reply) => {
        try {
            if (!await store.deleteProject(request.params.id))
                return reply.code(404).send({ error: "Project not found" });
            const current = store.getProject();
            if (current)
                gateway?.broadcast({ type: "project.updated", payload: current });
            return reply.code(204).send();
        }
        catch (error) {
            return reply.code(409).send({ error: error instanceof Error ? error.message : "Unable to delete project" });
        }
    });
    app.get("/api/projects/:id/export", async (request, reply) => {
        const project = store.getProject(request.params.id);
        if (!project)
            return reply.code(404).send({ error: "Project not found" });
        const bundle = createCompleteBackup(project, await platform.exportBundle(), await store.textureLibrary?.exportEntries(project),store.textureLibrary?.getPreferences(project));
        reply.header("content-disposition", `attachment; filename="ha3d-backup.json"; filename*=UTF-8''${encodeURIComponent(exportFilename("complete", project.name, appVersion, bundle.exportedAt))}`);
        return bundle;
    });
    app.post("/api/projects/:id/export", async (request, reply) => {
        const project = store.getProject(request.params.id);
        if (!project)
            return reply.code(404).send({ error: "Project not found" });
        const bundle = createCompleteBackup(project, await platform.exportBundle(), await store.textureLibrary?.exportEntries(project),store.textureLibrary?.getPreferences(project));
        reply.header("content-disposition", `attachment; filename="ha3d-backup.json"; filename*=UTF-8''${encodeURIComponent(exportFilename("complete", project.name, appVersion, bundle.exportedAt))}`);
        return bundle;
    });
    app.post("/api/projects/:id/import", { bodyLimit: COMPLETE_BACKUP_BODY_LIMIT }, async (request, reply) => {
        const current = store.getProject(request.params.id);
        if (!current)
            return reply.code(404).send({ error: "Project not found" });
        try {
            const saved = await importProjectPayload(store, platform, current, request.body);
            gateway?.broadcast({ type: "project.updated", payload: saved });
            return { project: saved };
        }
        catch (error) {
            return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid project import" });
        }
    });
    app.post("/api/projects/import", { bodyLimit: COMPLETE_BACKUP_BODY_LIMIT }, async (request, reply) => {
        const current = store.getProject();
        if (!current)
            return reply.code(404).send({ error: "Project not found" });
        try {
            const saved = await importProjectPayload(store, platform, current, request.body);
            gateway?.broadcast({ type: "project.updated", payload: saved });
            return { project: saved };
        }
        catch (error) {
            return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid project import" });
        }
    });
    app.get("/api/projects/:id/backups", async (request, reply) => {
        if (!store.getProject(request.params.id))
            return reply.code(404).send({ error: "Project not found" });
        return { backups: await store.listBackups(request.params.id) };
    });
    app.post("/api/projects/:id/backups/:backupId/restore", async (request, reply) => {
        if (!store.getProject(request.params.id))
            return reply.code(404).send({ error: "Project not found" });
        try {
            const saved = await store.restoreBackup(request.params.id, request.params.backupId);
            gateway?.broadcast({ type: "project.updated", payload: saved });
            return { project: saved };
        }
        catch (error) {
            return reply.code(400).send({ error: error instanceof Error ? error.message : "Unable to restore backup" });
        }
    });
    app.post("/api/projects/:id/blueprints", { bodyLimit: 15 * 1024 * 1024 }, async (request, reply) => {
        const project = store.getProject(request.params.id);
        if (!project)
            return reply.code(404).send({ error: "Project not found" });
        if (!isImageDataUrl(request.body.dataUrl))
            return reply.code(400).send({ error: "Expected image data URL" });
        const assetId = `blueprint-${Date.now()}`;
        const next = {
            ...project,
            assets: [
                ...project.assets.filter((asset) => asset.metadata?.kind !== "floorplan-reference"),
                {
                    id: assetId,
                    type: "image",
                    name: request.body.name,
                    url: request.body.dataUrl,
                    metadata: {
                        kind: "floorplan-reference",
                        opacity: request.body.opacity ?? 0.34,
                        scaleMeters: request.body.scaleMeters ?? 1,
                        aspectRatio: request.body.aspectRatio,
                        scalePercent: request.body.scalePercent ?? 100,
                        worldX: request.body.worldX,
                        worldY: request.body.worldY,
                        worldWidth: request.body.worldWidth,
                        worldHeight: request.body.worldHeight
                    }
                }
            ]
        };
        const saved = await store.saveProject(next);
        gateway?.broadcast({ type: "project.updated", payload: saved });
        return { project: saved, assetId };
    });
    app.post("/api/projects/:id/reset", async (request, reply) => {
        const project = store.getProject(request.params.id);
        if (!project)
            return reply.code(404).send({ error: "Project not found" });
        const saved = await store.reset(request.params.id);
        gateway?.broadcast({ type: "project.updated", payload: saved });
        return { project: saved };
    });
}
