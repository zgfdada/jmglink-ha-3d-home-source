import {crc32} from 'node:zlib';

export const MAX_TEXTURE_BYTES = 4 * 1024 * 1024;
export const MAX_TEXTURE_EDGE = 4096;
export const MAX_TEXTURE_ENTRY_BYTES = 6 * 1024 * 1024;
export const TEXTURE_MATERIALS = Object.freeze({
  surface_texture: ['wood', 'ceramic', 'stone', 'terrazzo', 'selfLeveling', 'paint', 'lacquer', 'cloth', 'metal', 'glass', 'matte'],
  floor_texture: ['wood', 'ceramic', 'stone', 'terrazzo', 'selfLeveling'],
  cabinet_texture: ['wood', 'matte', 'lacquer', 'metal'],
});
export const isTextureType = type => Object.hasOwn(TEXTURE_MATERIALS, type);

function invalid(message = '纹理文件内容与图片格式不符') {
  throw Object.assign(new Error(message), {statusCode:400, code:'invalid_package'});
}

function dimensions(width, height) {
  if (!width || !height || width > MAX_TEXTURE_EDGE || height > MAX_TEXTURE_EDGE) {
    invalid('纹理图片每边须在 1 到 4096 像素之间');
  }
  return {width, height};
}

function pngSize(b) {
  if (b.length < 45 || b.subarray(0,16).toString('hex') !== '89504e470d0a1a0a0000000d49484452') invalid();
  const size = dimensions(b.readUInt32BE(16), b.readUInt32BE(20));
  let pixels = false;
  for (let p = 8; p + 12 <= b.length;) {
    const n = b.readUInt32BE(p), kind = b.toString('latin1',p+4,p+8), end = p+8+n;
    if (end+4 > b.length || b.readUInt32BE(end) !== crc32(b.subarray(p+4,end))) invalid();
    if (kind === 'acTL' || (kind === 'IHDR' && p !== 8)) invalid();
    if (kind === 'IDAT' && n) pixels = true;
    if (kind === 'IEND') {
      if (!pixels || n || end+4 !== b.length) invalid();
      return size;
    }
    p = end+4;
  }
  invalid();
}

function jpegSize(b) {
  if (b.length < 12 || b.readUInt16BE(0) !== 0xffd8 || b.readUInt16BE(b.length-2) !== 0xffd9) invalid();
  let size;
  for (let p=2; p+4 < b.length;) {
    if (b[p++] !== 0xff) invalid();
    while (b[p] === 0xff) p++;
    const marker=b[p++];
    if (p+2 > b.length) invalid();
    const length=b.readUInt16BE(p);
    if (length < 2 || p+length > b.length-2) invalid();
    if ([0xc0,0xc1,0xc2].includes(marker)) {
      if (length < 8 || size) invalid();
      size=dimensions(b.readUInt16BE(p+5), b.readUInt16BE(p+3));
    }
    if (marker === 0xda) {
      if (!size || length < 6 || p+length >= b.length-2) invalid();
      return size;
    }
    p+=length;
  }
  invalid();
}

function webpSize(b) {
  if (b.length<26 || b.toString('latin1',0,4)!=='RIFF' || b.toString('latin1',8,12)!=='WEBP' || b.readUInt32LE(4)!==b.length-8) invalid();
  let canvas, size;
  for (let p=12; p < b.length;) {
    if (p+8 > b.length) invalid();
    const kind=b.toString('latin1',p,p+4), len=b.readUInt32LE(p+4), pos=p+8;
    p=pos+len+(len%2);
    if (p>b.length || kind==='ANIM' || kind==='ANMF') invalid();
    if (kind==='VP8X') {
      if (pos!==20 || len!==10 || (b[pos]&2)) invalid();
      canvas=dimensions(1+b.readUIntLE(pos+4,3),1+b.readUIntLE(pos+7,3));
    }
    if (kind==='VP8 ') {
      if (size || len<10 || b.toString('hex',pos+3,pos+6)!=='9d012a') invalid();
      size=dimensions(b.readUInt16LE(pos+6)&16383,b.readUInt16LE(pos+8)&16383);
    }
    if (kind==='VP8L') {
      if (size || len<5 || b[pos]!==0x2f) invalid();
      const n=b.readUInt32LE(pos+1);
      size=dimensions(1+(n&16383),1+((n>>>14)&16383));
    }
  }
  if (!size || (canvas && (size.width!==canvas.width || size.height!==canvas.height))) invalid();
  return size;
}

export function textureImageInfo(data) {
  if (typeof data !== 'string' || data.length>4*Math.ceil(MAX_TEXTURE_BYTES/3)+32) invalid('纹理图片最大为 4 MiB');
  const comma=data.indexOf(','), header=data.slice(0,comma);
  const type=/^data:(image\/(?:png|jpeg|webp));base64$/.exec(header)?.[1];
  if (!type) invalid('请选择 PNG、JPEG 或 WebP 纹理图片');
  const encoded=data.slice(comma+1), bytes=Buffer.from(encoded,'base64');
  if (!bytes.length || bytes.length>MAX_TEXTURE_BYTES || bytes.toString('base64')!==encoded) invalid('纹理图片编码无效或超过 4 MiB');
  const size=type==='image/png' ? pngSize(bytes) : type==='image/jpeg' ? jpegSize(bytes) : webpSize(bytes);
  return {bytes,mediaType:type,...size};
}

export function validateTextureEntry(type, entry) {
  if (!isTextureType(type) || !entry || typeof entry!=='object' || Array.isArray(entry)
    || Object.keys(entry).some(key=>!['name','kind','material','imageDataUrl'].includes(key))
    || entry.kind!==type || !TEXTURE_MATERIALS[type].includes(entry.material)) invalid('纹理类型或质地无效');
  if (typeof entry.name!=='string' || !entry.name.trim() || entry.name.length>80 || /[\x00-\x1f\x7f]/.test(entry.name)) invalid('纹理名称须为 1 至 80 个字符');
  textureImageInfo(entry.imageDataUrl);
  return entry;
}
