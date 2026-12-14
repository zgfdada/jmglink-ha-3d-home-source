import { registerDisplayMode } from "./routes/displayMode.js";
import {startMcp} from './mcp/server.js';
import {ResourceCenter,registerResourceCenterRoutes} from './resource-center/ResourceCenter.js';
import {createAccessPolicy,registerAccessPolicy} from "./config/access-policy.js";
import {createInstanceWriteGate,registerInstanceWriteGate} from "./instance-write-gate.js";
import {collectInstanceLiveEntityIds} from "./ha/liveSubscriptions.js";
import { backupKeyAuthorization, createPortableSettings } from "./config/instanceSettings.js";
import { registerInstanceBackup } from "./routes/instanceBackup.js";
import {registerMotionWorkerRoute} from './routes/motionWorker.js';
import {MotionLibraryStore,registerMotionLibraryRoutes} from './motion-library/MotionLibraryStore.js';
import { registerSidebarServices } from "./sidebar/SidebarServices.js";
import { SidebarStore, registerSidebarRoutes } from "./sidebar/SidebarStore.js";
import { ControlLibraryStore, registerControlLibraryRoutes } from "./control-library/ControlLibraryStore.js";
import { existsSync } from "node:fs";
import { setDefaultResultOrder } from "node:dns";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "@fastify/cors";
import {registerWebUi} from './routes/webUi.js';
import {registerClientErrorRoutes} from './routes/clientErrors.js';
import Fastify from "fastify";
import { WebSocketServer } from "ws";
import { loadEnvFiles } from "./config/envFile.js";
import { HaConfigStore } from "./config/haConfigStore.js";
import { loadRuntimeConfig } from "./config/runtime.js";
import { DevicePlatformStore } from "./device-platform/DevicePlatformStore.js";
import { HomeAssistantClient } from "./ha/HomeAssistantClient.js";
import { EntityHistoryStore } from "./ha/EntityHistoryStore.js";
import { createResourceMonitor } from "./observability/resourceMonitor.js";
import { ProjectStore } from "./projects/ProjectStore.js";
import { registerHaRoutes } from "./routes/haRoutes.js";
import { registerDevicePlatformRoutes } from "./routes/devicePlatformRoutes.js";
import { registerProjectRoutes } from "./routes/projectRoutes.js";
import { registerTextureLibraryRoutes } from "./routes/textureLibrary.js";
import { ClientGateway } from "./websocket/clientGateway.js";
import { VoiceAssistant, registerVoiceAssistantRoutes } from "./voice-assistant/VoiceAssistant.js";
import { registerSkillPackageRoutes } from "./voice-assistant/SkillPackages.js";
setDefaultResultOrder("ipv4first");
loadEnvFiles();
const config = loadRuntimeConfig();
const initialHa = config.ha;
const haConfigStore = await HaConfigStore.create(config.dataDir);
if (config.mode !== "addon") {
  const storedHaConfig = await haConfigStore.load();
  if (storedHaConfig) config.ha = haConfigStore.toRuntimeHa(storedHaConfig);
}
// A 15 MB binary model expands by roughly one third when sent as a JSON data URL.
const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  bodyLimit: 22 * 1024 * 1024,
});
const accessPolicy=createAccessPolicy({token:process.env.HA3D_ACCESS_TOKEN?.trim(),allowedOrigins:(process.env.HA3D_ALLOWED_ORIGINS||"").split(",").map(s=>s.trim()).filter(Boolean)});
registerAccessPolicy(app,accessPolicy);
const writeGate=createInstanceWriteGate();
registerInstanceWriteGate(app,writeGate);
await registerClientErrorRoutes(app);
await registerMotionWorkerRoute(app);
await registerSkillPackageRoutes(app);
const gateway = new ClientGateway();
const supervisorTokenRaw = process.env.SUPERVISOR_TOKEN;
const supervisorTokenTrimmed = supervisorTokenRaw?.trim();
app.log.info(
  {
    runtime: {
      mode: config.mode,
      buildVersion: process.env.HA3D_BUILD_VERSION ?? "dev",
      port: config.port,
      dataDir: config.dataDir,
      assetDir: config.assetDir,
      haRestUrl: config.ha.restUrl,
      hasHaToken: Boolean(config.ha.token),
      hasSupervisorToken: Boolean(supervisorTokenTrimmed),
      supervisorToken: {
        envPresent: supervisorTokenRaw !== undefined,
        rawLength: supervisorTokenRaw?.length ?? 0,
        trimmedLength: supervisorTokenTrimmed?.length ?? 0,
      },
    },
  },
  "Runtime configuration loaded",
);
const projectStore = await ProjectStore.create(config.dataDir);
registerDisplayMode(app, { dataDir: config.dataDir, projectStore, gateway });
registerTextureLibraryRoutes(app, projectStore.textureLibrary);
const sidebarStore = await SidebarStore.create(config.dataDir);
let sidebarChanged = () => {};
await registerSidebarRoutes(app, sidebarStore, projectStore, () => sidebarChanged());
const devicePlatformStore = await DevicePlatformStore.create(
  config.dataDir,
  config.assetDir,
);
const controlLibrary = await ControlLibraryStore.create(config.dataDir, devicePlatformStore);
devicePlatformStore.controlLibrary = controlLibrary;
await registerControlLibraryRoutes(app, controlLibrary);
const motionLibrary=await MotionLibraryStore.create(config.dataDir);
devicePlatformStore.motionLibrary=motionLibrary;
await registerMotionLibraryRoutes(app,motionLibrary);
const resourceCenter = await ResourceCenter.create({
  origin:process.env.HA3D_RESOURCE_CENTER_URL || 'https://resources.700117.xyz',
  defaultUser:process.env.HA3D_DEFAULT_USER==='true',
  autoInstallationLogin:process.env.HA3D_RESOURCE_CENTER_AUTO_LOGIN!=='false',
  directory:path.join(config.dataDir,'resource-center-private'),
  platform:devicePlatformStore,sidebars:sidebarStore,projects:projectStore,
});
devicePlatformStore.resourceCenter=resourceCenter;sidebarStore.resourceCenter=resourceCenter;
await registerResourceCenterRoutes(app,resourceCenter);
function collectBoundEntityIds(project) {
  const ids = new Set();
  for (const floor of project.floors) {
    for (const device of floor.devices)
      if (device.entityId) ids.add(device.entityId);
    for (const room of floor.rooms) {
      for (const groups of Object.values(room.bindings ?? {})) {
        for (const binding of Object.values(groups))
          for (const entityId of binding.entityIds) ids.add(entityId);
      }
    }
  }
  return [...ids];
}
const historicalEntityIds = projectStore.listProjects().flatMap(({ id }) => {
  const project = projectStore.getProject(id);
  return project ? collectBoundEntityIds(project) : [];
});
const entityHistoryStore = await EntityHistoryStore.create(config.dataDir, {
  seedEntityIds: historicalEntityIds,
  includeDevelopmentEntities: process.env.HA3D_ENABLE_DEV_ENTITIES === "true",
});
const ha = new HomeAssistantClient(
  config,
  entityHistoryStore,
  devicePlatformStore,
);
registerSidebarServices(app,ha,sidebarStore,projectStore);
function refreshBoundEntityFilter() {
  try {
    const boundIds=collectInstanceLiveEntityIds(projectStore,sidebarStore,ha.getEntities(),devicePlatformStore.getBindings());
    ha.setBoundEntityFilter(boundIds.size ? boundIds : null);
  } catch (error) {
    // A failed filter refresh must not break project persistence; keep broadcasting everything.
    ha.setBoundEntityFilter(null);
    console.warn("Failed to refresh bound entity filter", error);
  }
}
sidebarChanged = refreshBoundEntityFilter;
const unsubscribeProjectSaved = projectStore.onProjectSaved(() =>
  refreshBoundEntityFilter(),
);
refreshBoundEntityFilter();
app.addHook("onResponse", async (request, reply) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.url.startsWith("/api/device-platform/") && reply.statusCode < 400) {
    refreshBoundEntityFilter();
  }
});
app.setErrorHandler((error, request, reply) => {
  if (request.method === "PUT" && request.url.startsWith("/api/projects/")) {
    request.log.warn({event:"project-save-request-error",code:error.code || "request-error",validation:error.validation?.map(item=>({path:item.instancePath,keyword:item.keyword}))},"Project save request failed before completion");
  }
  request.log.error({ err: error }, "Request failed");
  if (error.validation) {
    return reply.code(400).send({
      error: "Validation failed",
      details: error.validation.map((item) => ({
        field: item.instancePath || item.params?.missingProperty || "request",
        message: item.message,
      })),
    });
  }
  const statusCode =
    error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
  if (statusCode === 502 && error.code === 'center_unreachable' && request.url.startsWith('/api/resource-center/')) {
    return reply.code(502).send({error:'暂时无法连接资源中心，请稍后重试或检查资源中心地址。', code:'center_unreachable'});
  }
  const message =
    statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : error.message;
  return reply.code(statusCode).send({ error: message });
});
await app.register(cors, { origin: false });
await registerHaRoutes(app, ha, projectStore, haConfigStore, gateway);
const voice = await VoiceAssistant.create(config.dataDir, ha);
await registerVoiceAssistantRoutes(app, voice);
await registerDevicePlatformRoutes(app, devicePlatformStore, ha);
await registerProjectRoutes(app, projectStore, gateway, devicePlatformStore);
await registerInstanceBackup(app,{projects:projectStore,platform:devicePlatformStore,sidebars:sidebarStore,dataDir:config.dataDir,writeGate,settings:createPortableSettings({dataDir:config.dataDir,mode:config.mode,haConfigStore,ha,voice,initialHa,resourceCenter}),backupAuthorization:backupKeyAuthorization(process.env.HA3D_BACKUP_KEY_FILE ?? path.join(config.dataDir,"backup-admin.key")),onRestored:()=>{refreshBoundEntityFilter();sidebarChanged();gateway.broadcast({type:"instance.restored",payload:{generation:Date.now()}});}});
app.get("/api/health", async () => ({
  ok: true,
  mode: config.mode,
  timestamp: new Date().toISOString(),
}));
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(__dirname, "../../web/dist");
if (existsSync(webDist)) {
  await registerWebUi(app,webDist);
} else {
  app.log.warn({ webDist }, "Web build not found; serving API only");
}
const onHaStatus = (payload) => {
  app.log.info({ ha: payload }, "Home Assistant connection status");
  gateway.broadcast({ type: "ha.status", payload });
};
const onHaEntityUpdated = (payload) =>
  gateway.broadcast({ type: "ha.entity_updated", payload });
const onCoverCommand = (payload) => gateway.broadcast({ type: "ha.cover_command", payload });
const onHaEntityUpdates = (payload) =>
  gateway.broadcast({ type: "ha.entity_updated", payload });
const onHaEntitiesSynced = (payload) => {
  refreshBoundEntityFilter();
  gateway.broadcast({ type: "ha.entities_synced", payload });
};
const onHaError = (payload) => {
  app.log.warn({ ha: payload }, "Home Assistant connection error");
  gateway.broadcast({ type: "ha.error", payload });
};
ha.on("status", onHaStatus);
ha.on("entity_updated", onHaEntityUpdated);
ha.on("cover_command", onCoverCommand);
ha.on("entity_updates", onHaEntityUpdates);
ha.on("entities_synced", onHaEntitiesSynced);
ha.on("ha_error", onHaError);
let mcp;
if(process.env.HA3D_MCP_ENABLED==='true'){
 try{if(!process.env.HA3D_MCP_PRIVATE_DIR||path.resolve(process.env.HA3D_MCP_PRIVATE_DIR)===path.resolve(config.dataDir)||path.resolve(process.env.HA3D_MCP_PRIVATE_DIR).startsWith(path.resolve(config.dataDir)+path.sep))throw Object.assign(Error('MCP私有目录必须位于普通实例数据目录之外'),{code:'MCP_PRIVATE_DIR_REQUIRED'});mcp=await startMcp({app,config,projects:projectStore,sidebars:sidebarStore,platform:devicePlatformStore,ha,writeGate,gateway,onSidebarChanged:()=>sidebarChanged(),directory:process.env.HA3D_MCP_PRIVATE_DIR,port:Number(process.env.HA3D_MCP_PORT||8102),publicPort:Number(process.env.HA3D_MCP_PUBLIC_PORT||process.env.HA3D_MCP_PORT||8102),host:process.env.HA3D_MCP_HOST||'0.0.0.0'});app.log.info({port:Number(process.env.HA3D_MCP_PORT||8102)},'MCP listener ready; credentials stored in private directory');}
 catch(error){app.log.error({code:error.code||'MCP_INIT_FAILED'},'MCP启动失败，网页继续运行');}
}
let address;
try {
  address = await app.listen({ host: "0.0.0.0", port: config.port });
} catch (error) {
  if (error.code === "EADDRINUSE") {
    app.log.error(
      { port: config.port },
      `Port ${config.port} is already in use. Stop the existing process or set PORT to another value in .env.local.`,
    );
    process.exit(1);
  }
  throw error;
}
const wss = new WebSocketServer({
  server: app.server,
  verifyClient: (info,done) => {const error=accessPolicy.authorize(info.req);done(!error,error?.status,error?.message);},
  path: "/ws",
  maxPayload: 24 * 1024 * 1024,
  perMessageDeflate: false,
  clientTracking: false,
});
gateway.attach(wss, {
  getProject: () => projectStore.getProject(),
  saveProject: (project) => writeGate.shared(() => {if(!Number.isSafeInteger(project.version))throw Object.assign(new Error("缺少户型保存版本"),{statusCode:428});return projectStore.saveProject(project,{expectedVersion:project.version});}),
  performAction: (action) => writeGate.shared(() => ha.performAction(action)),
});
await ha.connect();
const resourceMonitor = createResourceMonitor({
  logger: app.log,
  intervalMinutes: process.env.HA3D_RESOURCE_LOG_INTERVAL_MINUTES,
  collect: () => ({
    ...gateway.getResourceStats(),
    ...ha.getResourceStats(),
    ...entityHistoryStore.getResourceStats(),
  }),
});
app.log.info(
  {
    resourceMonitor: {
      enabled: resourceMonitor.enabled,
      intervalMinutes: resourceMonitor.intervalMinutes,
    },
  },
  "Resource monitor configured",
);
app.log.info(`HA 3D Home server running at ${address}`);
let shutdownPromise;
const shutdown = () => {
  if (shutdownPromise)
    return shutdownPromise;
  shutdownPromise = (async () => {
    resourceMonitor.stop();
    if(mcp)await mcp.close();
    unsubscribeProjectSaved();
    ha.off("status", onHaStatus);
    ha.off("entity_updated", onHaEntityUpdated);
    ha.off("cover_command", onCoverCommand);
    ha.off("entity_updates", onHaEntityUpdates);
    ha.off("entities_synced", onHaEntitiesSynced);
    ha.off("ha_error", onHaError);
    ha.close();
    gateway.close();
    await entityHistoryStore.close();
    await new Promise((resolve) => wss.close(() => resolve()));
    await app.close();
  })();
  return shutdownPromise;
};
process.once("SIGINT", () => {
  void shutdown();
});
process.once("SIGTERM", () => {
  void shutdown();
});
