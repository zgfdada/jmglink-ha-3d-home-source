import {SURFACE_MATERIALS, surfaceBuiltinTextureKey, normalizeSurfaceMaterial} from "../../../../packages/schema/src/surface-materials.js";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, link, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { textureImageInfo, validateTextureEntry } from "../../../../packages/resource-protocol/texture.js";
import { normalizeTextureId } from "../../../../packages/schema/src/texture-reference.js";
import { FLOOR_MATERIALS, normalizeFloorFinish } from "../../../../packages/schema/src/room-flooring.js";
import { CABINET_FINISH_STYLES, getCabinetFinishStyle } from "../../../../packages/schema/src/cabinet-finishes.js";
import { builtinTextureKey } from "../../../../packages/schema/src/texture-preferences.js";

const error = (message, statusCode) => Object.assign(Error(message), {statusCode});
const builtinIds = new Set([
  ...SURFACE_MATERIALS.flatMap(m => m.styles.map(s => surfaceBuiltinTextureKey(m.id,s.id))),
  ...FLOOR_MATERIALS.flatMap(m => m.styles.map(s => builtinTextureKey("floor_texture",m.id,s.id))),
  ...CABINET_FINISH_STYLES.map(s => builtinTextureKey("cabinet_texture",s.material,s.id)),
]);

function preferencePatch(previous, patch, allowHidden = false) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
    Object.keys(patch).some(k => !["name","tint",...(allowHidden ? ["hidden"] : [])].includes(k))) throw error("纹理样式参数无效", 400);
  const next = {...previous};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || (key === "tint" && typeof value === "string" && value.toLowerCase() === "#ffffff")) delete next[key];
    else if (key === "name" && typeof value === "string" && value.trim().length && value.length <= 80 && !/[\x00-\x1f\x7f]/.test(value)) next.name = value.trim();
    else if (key === "tint" && /^#[a-f\d]{6}$/i.test(typeof value === "string" ? value : "")) next.tint = value.toLowerCase();
    else if (key === "hidden" && value === true) next.hidden = true;
    else throw error(key === "name" ? "纹理名称须为 1 至 80 个字符" : "纹理样式参数无效", 400);
  }
  return next;
}

function* references(project) {
  for (const [face, finish] of Object.entries(project.surfaceFinishes || {})) {
    const texture = finish.texture;
    const location = [project.name || project.id, "表面饰面", face].join(" / ");
    if (normalizeTextureId(texture)) {
      yield {id: texture, material: finish.material, location};
    } else if (texture?.includes("/")) {
      const [material, style] = texture.split("/");
      const id = surfaceBuiltinTextureKey(material, style);
      if (builtinIds.has(id)) yield {id, kind:"floor_texture", material, location};
    }
  }
  for (const floor of project.floors || []) {
    const location = [project.name || project.id, floor.name || floor.id].join(" / ");
    for (const room of floor.rooms || []) {
      const finish = normalizeFloorFinish(room.floorFinish);
      if (!finish) continue;
      const settings = {...finish.materialSettings, [finish.material]: finish};
      for (const [material, choice] of Object.entries(settings)) {
        yield {id: choice.textureId || builtinTextureKey("floor_texture",material,choice.style), kind: "floor_texture", material,
          location: `${location} / ${room.name || room.id}（地面）`};
      }
    }
    for (const item of floor.furniture || []) {
      for (const [part, label] of [["body", "柜体"], ["doors", "柜门"]]) {
        const finish = item.cabinetFinishes?.[part];
        const style = getCabinetFinishStyle(finish);
        const id = finish?.textureId || (style && builtinTextureKey("cabinet_texture",style.material,style.id));
        if (id) {
          const room = floor.rooms?.find(r => r.id === item.roomId);
          yield {id, kind: "cabinet_texture", location:
            [location, room?.name, `${item.name || item.label || item.id}（${label}）`].filter(Boolean).join(" / ")};
        }
      }
    }
  }
}

async function linkOrCopy(from, to) {
  try { await link(from, to); }
  catch (e) {
    if (!["EPERM", "EXDEV", "ENOTSUP", "EMLINK", "ENOSYS"].includes(e.code)) throw e;
    await copyFile(from, to);
  }
}

export class TextureLibrary {
  constructor(projectStore, directory) {
    this.projectStore = projectStore;
    this.directory = directory;
    this.records = new Map();
    this.builtinPreferences = {};
  }

  async load() {
    let names;
    try { names = await readdir(this.directory); }
    catch (e) { if (e.code === "ENOENT") return; throw e; }
    for (const name of names) {
      if (!normalizeTextureId(name)) continue;
      const record = JSON.parse(await readFile(path.join(this.directory, name, "metadata.json"), "utf8"));
      if (record.id !== name) throw Error("本地纹理索引与文件不一致");
      this.records.set(name, record);
    }
    if (names.includes("builtin-preferences.json")) {
      const saved = JSON.parse(await readFile(path.join(this.directory,"builtin-preferences.json"), "utf8"));
      for (const [id, value] of Object.entries(saved)) {
        if (builtinIds.has(id)) this.builtinPreferences[id] = preferencePatch({},value,true);
      }
    }
  }

  list() { return [...this.records.values()].map(({preference, ...record}) => record); }

  getPreferences(project) {
    const result = {...this.builtinPreferences};
    for (const [id, record] of this.records) if (record.preference) result[id] = record.preference;
    if (!project) return result;
    const ids = new Set([...references(project)].map(ref => ref.id));
    return Object.fromEntries(Object.entries(result).filter(([id]) => ids.has(id)));
  }

  edit(id, patch) {
    return this.projectStore.enqueueWrite(async () => {
      const before = this.builtinPreferences[id] || this.records.get(id)?.preference;
      if (before?.hidden) throw error("内置纹理已删除", 404);
      const next = preferencePatch(before,patch);
      await this.writePreferenceNow(id,next);
      return next;
    });
  }

  async writePreferenceNow(id, preference) {
    if (builtinIds.has(id)) {
      const next = {...this.builtinPreferences};
      if (Object.keys(preference).length) next[id] = preference;
      else delete next[id];
      await mkdir(this.directory,{recursive:true});
      await this.projectStore.writeJsonAtomically(path.join(this.directory,"builtin-preferences.json"),next);
      this.builtinPreferences = next;
      return;
    }
    const record = this.records.get(id);
    if (!record) throw error("本地纹理不存在", 404);
    const next = {...record, preference};
    if (!Object.keys(preference).length) delete next.preference;
    await this.projectStore.writeJsonAtomically(path.join(this.directory,id,"metadata.json"),next);
    this.records.set(id,next);
  }

  async restorePreferencesNow(preferences) {
    if (preferences === undefined) return;
    if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) throw error("备份中的纹理样式格式无效",400);
    for (const [id, value] of Object.entries(preferences)) {
      const preference = preferencePatch({},value,builtinIds.has(id));
      await this.writePreferenceNow(id,preference);
    }
  }

  async image(id) {
    const record = this.records.get(id);
    if (!record) throw error("本地纹理不存在", 404);
    const bytes = await readFile(path.join(this.directory, id, "image"));
    return {mediaType: record.mediaType, bytes};
  }

  async get(id) {
    const current = this.records.get(id);
    if (!current) throw error("本地纹理不存在",404);
    const {preference, ...record} = current;
    const {mediaType, bytes} = await this.image(id);
    return {...record, imageDataUrl: `data:${mediaType};base64,${bytes.toString("base64")}`};
  }

  import(input) {
    return this.projectStore.enqueueWrite(() => this.addNow(input));
  }

  async addNow(input) {
    if (!input || typeof input !== "object") throw error("纹理数据格式无效", 400);
    const {kind, material, name, imageDataUrl} = input;
    validateTextureEntry(kind, {kind, material, name, imageDataUrl});
    const {mediaType, bytes, width, height} = textureImageInfo(imageDataUrl);
    const id = "tex-" + createHash("sha256").update(kind + "\0" + material + "\0").update(bytes).digest("hex");
    if (input.id !== undefined && input.id !== id) throw error("备份纹理内容与纹理编号不一致", 400);
    const existing = this.records.get(id);
    if (existing) return {...existing};
    const record = {id, kind, material, name, mediaType, width, height, size: bytes.length,
      imageUrl: `api/texture-library/${id}/image`};
    await mkdir(this.directory, {recursive:true});
    const staging = await mkdtemp(path.join(this.directory, ".import-"));
    try {
      await writeFile(path.join(staging, "image"), bytes, {mode:0o600});
      await writeFile(path.join(staging, "metadata.json"), JSON.stringify(record), {mode:0o600});
      await rename(staging, path.join(this.directory, id));
    } finally { await rm(staging, {recursive:true, force:true}); }
    this.records.set(id, record);
    return {...record};
  }

  assertReferences(project) {
    for (const ref of references(project)) {
      if (builtinIds.has(ref.id)) {
        if (this.builtinPreferences[ref.id]?.hidden) throw error(`${ref.location}引用的内置纹理已删除，请重新选择。`, 409);
        continue;
      }
      const entry = this.records.get(ref.id);
      if (!entry || (ref.kind && entry.kind !== ref.kind && entry.kind !== "surface_texture") || (ref.material && normalizeSurfaceMaterial(ref.material) !== normalizeSurfaceMaterial(entry.material))) {
        throw error(`${ref.location}引用的纹理不存在或质地不匹配，请先导入纹理或重新选择。`, 409);
      }
    }
  }

  remove(id) {
    return this.projectStore.enqueueWrite(async () => {
      if ((!builtinIds.has(id) && !this.records.has(id)) || this.builtinPreferences[id]?.hidden) throw error("本地纹理不存在", 404);
      const locations = new Set();
      for (const {id: projectId} of this.projectStore.listProjects()) {
        for (const ref of references(this.projectStore.getProject(projectId))) {
          if (ref.id === id) locations.add(ref.location);
        }
      }
      if (locations.size) throw Object.assign(error("纹理正在使用，无法删除：" + [...locations].join("、"), 409),
        {locations: [...locations]});
      if (builtinIds.has(id)) await this.writePreferenceNow(id, {hidden:true});
      else await this.discardNow(id);
    });
  }

  async discardNow(id) {
    const removed = path.join(this.directory, ".removed-" + randomUUID());
    await rename(path.join(this.directory, id), removed);
    this.records.delete(id);
    await rm(removed, {recursive:true, force:true});
  }

  async exportEntries(project) {
    const ids = project ? new Set([...references(project)].map(ref => ref.id)) : this.records.keys();
    const entries = [];
    for (const id of ids) if (!builtinIds.has(id)) entries.push(await this.get(id));
    return entries;
  }

  // Call within the project write queue. Imports are committed with the project.
  async withImportedNow(entries, operation, importedProject, preferences) {
    if (!importedProject && entries === undefined && preferences === undefined) return operation();
    if (entries !== undefined && !Array.isArray(entries)) throw error("备份中的纹理库格式无效", 400);
    if (preferences !== undefined && (!preferences || typeof preferences !== "object" || Array.isArray(preferences))) throw error("备份中的纹理样式格式无效",400);
    const original = new Set(this.records.keys());
    const changed = new Map();
    try {
      for (const entry of entries || []) await this.addNow(entry);
      if (importedProject) {
        // A project import can restore a deleted swatch. Existing local customisations
        // belong to the shared library and must also keep serving other projects.
        const existing = this.getPreferences();
        const ids = new Set([...references(importedProject)].map(ref => ref.id));
        for (const id of ids) {
          if (existing[id] && !existing[id].hidden) continue;
          if (!existing[id]?.hidden && !Object.hasOwn(preferences || {},id)) continue;
          const updated = preferencePatch({},preferences?.[id] || {});
          changed.set(id,existing[id] || {});
          await this.writePreferenceNow(id,updated);
        }
      }
      return await operation();
    } catch (e) {
      for (const [id, previous] of changed) if (builtinIds.has(id) || this.records.has(id)) await this.writePreferenceNow(id,previous);
      for (const id of this.records.keys()) if (!original.has(id)) await this.discardNow(id);
      throw e;
    }
  }

  // Hard links let automatic backups preserve deleted textures without a new
  // copy of the image every time a project is saved.
  async snapshotTo(target, project) {
    const ids = project ? new Set([...references(project)].map(ref => ref.id)) : this.records.keys();
    for (const id of ids) {
      if (builtinIds.has(id)) continue;
      if (!this.records.has(id)) throw error("缺少需备份的本地纹理", 409);
      const dest = path.join(target, id);
      await mkdir(dest, {recursive:true});
      for (const file of ["metadata.json", "image"]) await linkOrCopy(path.join(this.directory, id, file), path.join(dest, file));
    }
    const overrides = Object.fromEntries(Object.entries(this.getPreferences(project)).filter(([id]) => builtinIds.has(id)));
    if (Object.keys(overrides).length) {
      await mkdir(target,{recursive:true});
      await this.projectStore.writeJsonAtomically(path.join(target,"builtin-preferences.json"),overrides);
    }
  }
}
