import { createHash, randomUUID } from "node:crypto";
import { copyFile, link, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { textureImageInfo, validateTextureEntry } from "../../../../packages/resource-protocol/texture.js";
import { normalizeTextureId } from "../../../../packages/schema/src/texture-reference.js";

const error = (message, statusCode) => Object.assign(Error(message), {statusCode});

function* references(project) {
  for (const floor of project.floors) {
    const location = [project.name || project.id, floor.name || floor.id].join(" / ");
    for (const room of floor.rooms) {
      const finish = room.floorFinish;
      if (!finish) continue;
      const settings = {...finish.materialSettings, [finish.material]: finish};
      for (const [material, choice] of Object.entries(settings)) {
        if (choice?.textureId) yield {id: choice.textureId, kind: "floor_texture", material,
          location: `${location} / ${room.name || room.id}（地面）`};
      }
    }
    for (const item of floor.furniture) {
      for (const [part, label] of [["body", "柜体"], ["doors", "柜门"]]) {
        const id = item.cabinetFinishes?.[part]?.textureId;
        if (id) {
          const room = floor.rooms.find(r => r.id === item.roomId);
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
  }

  list() { return [...this.records.values()].map(record => ({...record})); }

  async image(id) {
    const record = this.records.get(id);
    if (!record) throw error("本地纹理不存在", 404);
    const bytes = await readFile(path.join(this.directory, id, "image"));
    return {mediaType: record.mediaType, bytes};
  }

  async get(id) {
    const record = this.records.get(id);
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
      const entry = this.records.get(ref.id);
      if (!entry || entry.kind !== ref.kind || (ref.material && ref.material !== entry.material)) {
        throw error(`${ref.location}引用的纹理不存在或质地不匹配，请先导入纹理或重新选择。`, 409);
      }
    }
  }

  remove(id) {
    return this.projectStore.enqueueWrite(async () => {
      if (!this.records.has(id)) throw error("本地纹理不存在", 404);
      const locations = new Set();
      for (const {id: projectId} of this.projectStore.listProjects()) {
        for (const ref of references(this.projectStore.getProject(projectId))) {
          if (ref.id === id) locations.add(ref.location);
        }
      }
      if (locations.size) throw Object.assign(error("纹理正在使用，无法删除：" + [...locations].join("、"), 409),
        {locations: [...locations]});
      await this.discardNow(id);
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
    for (const id of ids) entries.push(await this.get(id));
    return entries;
  }

  // Call within the project write queue. Imports are committed with the project.
  async withImportedNow(entries, operation) {
    if (entries === undefined || (Array.isArray(entries) && entries.length === 0)) return operation();
    if (!Array.isArray(entries)) throw error("备份中的纹理库格式无效", 400);
    const original = new Set(this.records.keys());
    try {
      for (const entry of entries) await this.addNow(entry);
      return await operation();
    } catch (e) {
      for (const id of this.records.keys()) if (!original.has(id)) await this.discardNow(id);
      throw e;
    }
  }

  // Hard links let automatic backups preserve deleted textures without a new
  // copy of the image every time a project is saved.
  async snapshotTo(target, project) {
    const ids = project ? new Set([...references(project)].map(ref => ref.id)) : this.records.keys();
    for (const id of ids) {
      if (!this.records.has(id)) throw error("缺少需备份的本地纹理", 409);
      const dest = path.join(target, id);
      await mkdir(dest, {recursive:true});
      for (const file of ["metadata.json", "image"]) await linkOrCopy(path.join(this.directory, id, file), path.join(dest, file));
    }
  }
}
