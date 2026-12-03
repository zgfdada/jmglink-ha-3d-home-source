import { MAX_TEXTURE_ENTRY_BYTES } from "../../../../packages/resource-protocol/texture.js";

export function registerTextureLibraryRoutes(app, library) {
  app.get("/api/texture-library", async () => ({textures: library.list(), preferences: library.getPreferences()}));
  app.patch("/api/texture-library/:id", async request => ({preference: await library.edit(request.params.id,request.body)}));
  app.get("/api/texture-library/:id", async request => ({texture: await library.get(request.params.id)}));
  app.get("/api/texture-library/:id/image", async (request, reply) => {
    const {bytes, mediaType} = await library.image(request.params.id);
    return reply.header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "private, max-age=31536000, immutable").type(mediaType).send(bytes);
  });
  app.post("/api/texture-library", {bodyLimit: MAX_TEXTURE_ENTRY_BYTES}, async (request, reply) => {
    const texture = await library.import(request.body);
    return reply.code(201).send({texture});
  });
  app.delete("/api/texture-library/:id", async (request, reply) => {
    try { await library.remove(request.params.id); }
    catch (err) {
      if (err.locations) return reply.code(409).send({error: err.message, locations: err.locations});
      throw err;
    }
    return reply.code(204).send();
  });
}
