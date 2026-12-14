import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isPlanTheme } from "../../../../packages/schema/src/plan-theme.js";

const own = (o,k) => Object.hasOwn(o,k);
const bad = () => Object.assign(Error("Invalid portable instance settings"),{statusCode:400});
const obj = value => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw bad();
  return value;
};
const string = (v, size = 4096) => {
  if (typeof v !== "string" || v.length > size || /[\r\n\x00]/.test(v)) throw bad();
  return v;
};
const optionalJson = async file => {
  try { return JSON.parse(await readFile(file,"utf8")); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
};
async function replaceJson(file,value) {
  if (value === null) return rm(file,{force:true});
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(tmp,JSON.stringify(value),{mode:0o600,flag:"wx",flush:true});
    await rename(tmp,file);
  } finally { await rm(tmp,{force:true}); }
}
const digest = value => createHash("sha256").update(value).digest();
export function backupKeyAuthorization(file) {
  return async value => {
    if (!file || typeof value !== "string" || value.length > 256) return false;
    const expected = (await readFile(file,"utf8").catch(()=>"")).trim();
    return expected.length >= 24 && timingSafeEqual(digest(value),digest(expected));
  };
}
function endpoint(value, schemes) {
  let u;
  try { u = new URL(string(value)); } catch { throw bad(); }
  if (!schemes.includes(u.protocol) || u.username || u.password || u.search || u.hash) throw bad();
  return u;
}
export function normalizeBackupSettings(value,mode) {
  obj(value);
  const out = {};
  if (own(value,"display")) {
    if (value.display === null) out.display = null;
    else {
      const {defaultDisplayMode,planTheme,version} = obj(value.display);
      if (!["2d","3d"].includes(defaultDisplayMode) || !isPlanTheme(planTheme) ||
          !Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER-1) throw bad();
      out.display = {defaultDisplayMode,planTheme,version};
    }
  }
  if (own(value,"voice")) {
    const {provider,pipelineId,playback,hermes} = obj(value.voice);
    const {enabled,volume} = obj(playback);
    const {model,timeoutSeconds} = obj(hermes);
    if (!["hermes","ha"].includes(provider) || typeof enabled !== "boolean" || !Number.isFinite(volume) ||
      volume < 0 || volume > 1 || !Number.isFinite(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 600) throw bad();
    out.voice = {provider,pipelineId:string(pipelineId,512),playback:{enabled,volume},hermes:{model:string(model,256),timeoutSeconds}};
    if (mode === "full") {
      const baseUrl = hermes.baseUrl ? endpoint(hermes.baseUrl,["http:","https:"]).href : "";
      const apiKey = string(hermes.apiKey);
      if (provider === "hermes" && (!baseUrl || !apiKey)) throw bad();
      Object.assign(out.voice.hermes,{baseUrl,apiKey});
    }
  }
  if (mode === "full" && own(value,"haConnection")) {
    if (value.haConnection === null) out.haConnection = null;
    else {
      const {restUrl,websocketUrl,token,updatedAt} = obj(value.haConnection);
      const rest = endpoint(restUrl,["http:","https:"]), ws = endpoint(websocketUrl,["ws:","wss:"]);
      if (rest.origin.replace(/^http/,"ws") !== ws.origin || !string(token)) throw bad();
      out.haConnection = {restUrl:rest.href,websocketUrl:ws.href,token,updatedAt:string(updatedAt,64)};
    }
  }
  if (own(value,"resourceCenter")) {
    const center = obj(value.resourceCenter);
    const origin = endpoint(center.origin,["http:","https:"]).origin;
    out.resourceCenter = {origin};
    for (const field of ["installations","publications"]) {
      const records = obj(center[field]);
      if (JSON.stringify(records).length > 2*1024*1024) throw bad();
      out.resourceCenter[field] = mode === "full" ? records : JSON.parse(JSON.stringify(records,(k,v)=>
        /^(?:apiKey|accessToken|refreshToken|token|password|secret|authorization|cookie|privateKey)$/i.test(k) ? undefined : v
      ));
    }
    if (mode === "full") {
      const session = center.session;
      if (session != null) {
        obj(session);
        const {accessToken,expiresAt,user,isDefault} = session;
        if (endpoint(session.origin,["http:","https:"]).origin !== origin ||
            !/^[A-Za-z0-9_-]{43}$/.test(accessToken) || !Number.isSafeInteger(expiresAt) ||
            !["user","admin"].includes(user?.role)) throw bad();
        out.resourceCenter.session = {origin,accessToken,expiresAt,user:{username:string(user.username,256),role:user.role},isDefault:isDefault===true};
      } else out.resourceCenter.session = null;
      const install = center.installationKey;
      if (install !== null && (typeof install !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(install))) throw bad();
      out.resourceCenter.installationKey = install;
    }
  }
  return out;
}
export function createPortableSettings({dataDir,mode,haConfigStore,ha,voice,initialHa,resourceCenter}) {
  const displayFile = path.join(dataDir,"home-display-mode.json");
  return {
    validate: normalizeBackupSettings,
    async snapshot(flavor) {
      await voice.writes;
      const snapshot = {display:await optionalJson(displayFile),voice:voice.config};
      if (resourceCenter?.origin) {
        await Promise.all([resourceCenter.queue,resourceCenter.syncQueue,resourceCenter.publicationQueue]);
        const center = {origin:resourceCenter.origin,installations:resourceCenter.installations,publications:resourceCenter.publications};
        if (flavor === "full") {
          center.session = resourceCenter.session ?? null;
          center.installationKey = await readFile(path.join(resourceCenter.directory,"installation.key"),"utf8").catch(e=>{
            if (e.code === "ENOENT") return null;
            throw e;
          });
          center.installationKey = center.installationKey?.trim() ?? null;
        }
        snapshot.resourceCenter = center;
      }
      if (flavor === "full" && mode !== "addon") snapshot.haConnection = (await haConfigStore.load()) ?? null;
      return normalizeBackupSettings(snapshot,flavor);
    },
    async apply(value,flavor,{recover=false,startup=false}={}) {
      value = normalizeBackupSettings(value,flavor);
      if (own(value,"display")) {
        const previous = await optionalJson(displayFile);
        const version = (previous?.version ?? 0)+1;
        await replaceJson(displayFile, recover ? value.display : {
          ...(value.display ?? {defaultDisplayMode:"3d",planTheme:"green"}), version,
        });
      }
      if (value.voice) {
        const next = value.voice;
        if (flavor === "redacted") {
          // A portable backup must never point a target's existing key at a new URL.
          const {baseUrl,apiKey} = voice.config.hermes;
          next.hermes = {...next.hermes,baseUrl,apiKey};
          if (next.provider === "hermes" && !(baseUrl && apiKey)) next.provider = "ha";
        }
        await voice.replaceBackupConfig(next);
      }
      const center = value.resourceCenter;
      if (resourceCenter && center?.origin === resourceCenter.origin) {
        await resourceCenter.serial(async () => {
          for (const field of ["installations","publications"]) {
            await replaceJson(path.join(resourceCenter.directory,field+".json"),center[field]);
            resourceCenter[field] = center[field];
          }
          if (flavor === "full") {
            const keyFile = path.join(resourceCenter.directory,"installation.key");
            const install = center.installationKey;
            if (install || recover) {
              if (install) {
                const tmp = keyFile+"."+randomUUID()+".tmp";
                try { await writeFile(tmp,install,{mode:0o600,flag:"wx",flush:true}); await rename(tmp,keyFile); }
                finally { await rm(tmp,{force:true}); }
              } else await rm(keyFile,{force:true});
            }
            if (center.session || recover) {
              const session = center.session?.expiresAt > Date.now() ? center.session : null;
              await replaceJson(path.join(resourceCenter.directory,"session.json"),session);
              resourceCenter.session = session;
            }
          }
        });
      }
      if (mode !== "addon" && own(value,"haConnection") && (value.haConnection || recover)) {
        await replaceJson(haConfigStore.filePath,value.haConnection);
        // Startup recovery takes place before the normal connection lifecycle.
        const target = value.haConnection ?? initialHa;
        if (startup) ha.config = {...ha.config,ha:target};
        else await ha.configure(target);
      }
    },
  };
}
