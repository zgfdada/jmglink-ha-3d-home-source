import { ProjectStore } from "../../apps/server/src/projects/ProjectStore.js";
import { SidebarStore } from "../../apps/server/src/sidebar/SidebarStore.js";
import { DevicePlatformStore } from "../../apps/server/src/device-platform/DevicePlatformStore.js";
import { ControlLibraryStore } from "../../apps/server/src/control-library/ControlLibraryStore.js";
import { exportInstance, registerInstanceBackup } from "../../apps/server/src/routes/instanceBackup.js";
import path from "node:path";
import Fastify from "fastify";

const root = process.argv[2];
const projects = await ProjectStore.create(root);
const platform = await DevicePlatformStore.create(root, path.join(root, "assets"));
platform.controlLibrary = await ControlLibraryStore.create(root, platform);
const sidebars = await SidebarStore.create(root);
const original = structuredClone(projects.getProject());
original.name = "Original";
await projects.replaceAll([original],original.id);
const backup = await exportInstance(projects,platform,sidebars);
backup.projects[0].name = "Interrupted";
const app = Fastify();
await registerInstanceBackup(app,{projects,platform,sidebars,dataDir:root});
sidebars.replaceState = async () => {
  // The actual HTTP route has already persisted the changed project.
  const alive=setInterval(() => {},1000);
  process.send("before-final-store");
  await new Promise(() => {});
  clearInterval(alive);
};
const response = await app.inject({method:"POST",url:"/api/instance-backup",payload:{confirm:true,backup}});
throw Error("Restore should have been interrupted; status="+response.statusCode);
