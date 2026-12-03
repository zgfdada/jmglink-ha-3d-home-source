import {canonical, fail, sha256, validateEntry} from '../../../../packages/resource-protocol/index.js';

export async function prepareTextureEntry(library, {sourceId, type, name: publishedName}) {
  if (!library) fail('本地纹理库尚未就绪', 503);
  const texture = await library.get(sourceId);
  if (!texture || texture.kind !== type) fail('此纹理不在当前资源库中', 404);
  const {name, kind, material, imageDataUrl} = texture;
  return {name:publishedName || name, kind, material, imageDataUrl};
}

export async function installTextureResource(center, input, release) {
  const {manifest} = release;
  const library = center.projects?.textureLibrary;
  if (!library) fail('本地纹理库尚未就绪', 503);
  const installationId = sha256([center.origin, input.manifestSha256, ''].join('\n'));
  const previous = center.installations[installationId];
  if (previous?.status === 'installed' && library.list().some(t => t.id === previous.localId)) {
    return {...previous, alreadyInstalled:true, downloadedBytes:0};
  }
  const file = manifest.files.find(item => item.path === manifest.entry);
  const {bytes, downloaded} = await center.getBlob(file, release.downloads);
  const entry = validateEntry(manifest, bytes);
  const texture = await library.import(entry);
  const record = {installationId, origin:center.origin, resource:manifest.resource, version:manifest.version,
    manifestSha256:input.manifestSha256, type:manifest.type, localId:texture.id, status:'installed',
    fingerprint:sha256(canonical(entry)), installedAt:center.clock()};
  center.installations[installationId] = record;
  try {
    await center.saveInstallations();
  } catch (error) {
    if (previous) center.installations[installationId] = previous;
    else delete center.installations[installationId];
    throw error;
  }
  return {...record, downloadedBytes:downloaded};
}
