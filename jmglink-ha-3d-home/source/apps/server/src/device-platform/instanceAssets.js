import { open, readFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";

const records = new WeakMap();
const maxBytes = 15 * 1024 * 1024;
const invalid = () => Object.assign(Error("模型 Base64 无效或过大"), { statusCode: 400 });

export function stagedModelAsset(asset) { return records.get(asset); }
export async function makeInstanceAssetStage(root) {
  const parent = path.join(root, "instance-backups");
  await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(path.join(parent, ".upload-"));
  const pending = new Map(), handles = new Set();
  return {
    async begin() {
      const id = "ha3d-stage:" + randomUUID();
      const file = path.join(dir, randomUUID());
      const handle = await open(file, "wx", 0o600);
      handles.add(handle);
      const hash = createHash("sha256");
      let carry = "", batch = "", bytes = 0, ended = false, encoded = 0;
      const write = async (text) => {
        if (!text) return;
        const buffer = Buffer.from(text, "base64");
        bytes += buffer.length;
        if (bytes > maxBytes) throw invalid();
        hash.update(buffer);
        for (let offset = 0; offset < buffer.length;) {
          const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset);
          if (!bytesWritten) throw Error("Incomplete asset write");
          offset += bytesWritten;
        }
      };
      const enqueue = async (text) => {
        batch += text;
        if (batch.length >= 65536) {
          const part = batch;
          batch = "";
          await write(part);
        }
      };
      return {
        async chunk(value) {
          if (!value) return;
          encoded += value.length;
          if (encoded > Math.ceil(maxBytes / 3) * 4 || ended || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw invalid();
          carry += value;
          const pad = carry.indexOf("=");
          if (pad >= 0 && !/^={1,2}$/.test(carry.slice(pad))) throw invalid();
          const block = Math.floor((pad < 0 ? carry.length : pad) / 4) * 4;
          await enqueue(carry.slice(0, block));
          carry = carry.slice(block);
          if (carry.length === 4 && carry.includes("=")) {
            if (!/^(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/.test(carry)) throw invalid();
            await enqueue(carry);
            carry = ""; ended = true;
          }
        },
        async finish() {
          if (carry.length || !encoded) throw invalid();
          await write(batch);
          batch = "";
          await handle.close();
          handles.delete(handle);
          pending.set(id, { file, bytes, sha256: hash.digest("hex") });
          return id;
        },
      };
    },
    attach(document) {
      const assets = (document?.backup ?? document)?.devicePlatform?.assets;
      if (!Array.isArray(assets)) return;
      for (const asset of assets) {
        const data = pending.get(asset?.dataBase64);
        if (!data) continue;
        pending.delete(asset.dataBase64);
        delete asset.dataBase64;
        records.set(asset, data);
      }
    },
    async dispose() {
      for (const handle of handles) await handle.close().catch(() => {});
      handles.clear();
      await rm(dir, { recursive: true, force: true, maxRetries: 2 });
    },
  };
}

export async function readModelAsset(asset) {
  const staged = stagedModelAsset(asset);
  return staged ? readFile(staged.file) : Buffer.from(asset.dataBase64, "base64");
}
export function modelAssetHash(asset) {
  return stagedModelAsset(asset)?.sha256 ??
    (asset?.dataBase64 && createHash("sha256").update(Buffer.from(asset.dataBase64, "base64")).digest("hex"));
}
