import {a as React} from "../vendor/react.js";
import {normalizeTextureId} from "../../../../packages/schema/src/texture-reference.js";

const libraryChanged = "ha3d-texture-library-changed";
const emptyLibrary = {textures: [], preferences: {}, status: "loading"};

export function textureImageUrl(id) {
  return normalizeTextureId(id) ? `./api/texture-library/${id}/image` : undefined;
}

export function useEditorTextureLibrary() {
  const [library, setLibrary] = React.useState(emptyLibrary);
  React.useEffect(() => {
    let request;
    async function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch("./api/texture-library", {cache: "no-store", signal: controller.signal});
        if (!response.ok) throw new Error("纹理库加载失败");
        const {textures, preferences = {}} = await response.json();
        if (!Array.isArray(textures)) throw new Error("纹理列表无效");
        if (!controller.signal.aborted) setLibrary({textures, preferences, status: "ready"});
      } catch {
        if (!controller.signal.aborted) setLibrary(last => ({...last, status: "error"}));
      }
    }
    refresh();
    window.addEventListener(libraryChanged, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      request?.abort();
      window.removeEventListener(libraryChanged, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return library;
}

// Mounted rooms and cabinet parts share one decoded image per immutable resource.
const images = new Map();

export function observeTextureImage(id, notify) {
  const url = textureImageUrl(id);
  if (!url) return () => {};
  let entry = images.get(id);
  if (!entry) {
    const listeners = new Set();
    entry = {listeners, image: null, pending: null};
    images.set(id, entry);
    function load() {
      if (entry.image || entry.pending) return;
      const image = new Image();
      entry.pending = image;
      image.decoding = "async";
      image.onload = () => {
        entry.pending = null;
        entry.image = image;
        for (const update of listeners) update(image);
      };
      image.onerror = () => { entry.pending = null; };
      image.src = url;
    }
    entry.load = load;
    window.addEventListener(libraryChanged, load);
    window.addEventListener("focus", load);
    load();
  }
  entry.listeners.add(notify);
  if (entry.image) notify(entry.image);
  return () => {
    entry.listeners.delete(notify);
    if (entry.listeners.size) return;
    window.removeEventListener(libraryChanged, entry.load);
    window.removeEventListener("focus", entry.load);
    if (entry.pending) entry.pending.onload = entry.pending.onerror = null;
    images.delete(id);
  };
}

export function useLocalTextureImage(id) {
  const [loaded, setLoaded] = React.useState(null);
  React.useEffect(() => {
    setLoaded(null);
    return observeTextureImage(id, image => setLoaded({id, image}));
  }, [id]);
  return loaded?.id === id ? loaded?.image : undefined;
}
