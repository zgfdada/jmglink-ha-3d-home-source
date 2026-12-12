async function sha256(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}

// Do this while GLTFParser still owns the original bytes, before worker resizing.
// The texture JSON survives ObjectLoader and material clones. Never copy a GLB image into it.
export async function markModelBaseMaps(gltf) {
  const {scene, parser} = gltf ?? {};
  if (!scene?.traverse || !parser) return;
  const maps = new Set(), marks = new Map();
  scene.traverse(node => {
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material?.map) maps.add(material.map);
    }
  });
  for (const map of maps) {
    try {
      delete map.userData.ha3dBaseImage;
      const index = parser.associations.get(map)?.textures;
      const source = parser.json.textures?.[index]?.source;
      const view = parser.json.images?.[source]?.bufferView;
      if (!Number.isInteger(view)) continue;
      if (!marks.has(view)) {
        const bytes = await parser.getDependency("bufferView", view);
        marks.set(view, {size:bytes.byteLength, sha256:await sha256(bytes)});
      }
      map.userData.ha3dBaseImage = marks.get(view);
    } catch { /* Optional metadata must not prevent a model from loading. */ }
  }
}

function pixels(image) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

// IDs are immutable and include the library material. Cache only the raw file
// digest, never the chosen item, its name, or a negative lookup.
const digests = new Map();
export async function matchModelTexture(map, textures, signal) {
  const mark = map?.userData?.ha3dBaseImage;
  if (!Number.isSafeInteger(mark?.size) || mark.size <= 0 || !Array.isArray(textures)) return null;
  const byHash = !!(mark.sha256 && globalThis.crypto?.subtle);
  let match = null, original;
  try {
    for (const item of textures) {
      if (signal?.aborted) return null;
      if (item?.size !== mark.size || !/^tex-[a-f0-9]{64}$/.test(item.id)) continue;
      if (!byHash && (map.image?.width !== item.width || map.image?.height !== item.height)) continue;
      let digest = byHash && digests.get(item.id);
      if (!digest) {
        const response = await fetch("./api/texture-library/"+item.id+"/image", {signal});
        if (!response.ok || signal?.aborted) return null;
        const blob = await response.blob();
        if (blob.size !== mark.size || signal?.aborted) return null;
        if (byHash) {
          digest = await sha256(await blob.arrayBuffer());
          if (digests.size >= 64) digests.delete(digests.keys().next().value);
          digests.set(item.id, digest);
        } else {
          // HTTP on a LAN may not have Web Crypto. Require exact full-size RGBA.
          const image = await createImageBitmap(blob, {colorSpaceConversion:"none"});
          try {
            if (signal?.aborted) return null;
            if (image.width !== item.width || image.height !== item.height) continue;
            original ??= pixels(map.image);
            const candidate = pixels(image);
            if (!candidate.every((byte, i) => original[i] === byte)) continue;
          } finally { image.close(); }
        }
      }
      if (byHash && digest !== mark.sha256) continue;
      if (match) return null;
      match = item;
    }
  } catch { return null; }
  return signal?.aborted ? null : match;
}
