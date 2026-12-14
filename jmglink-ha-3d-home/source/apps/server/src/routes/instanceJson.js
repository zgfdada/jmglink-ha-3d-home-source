import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parser } from "stream-json/parser.js";
import { streamValues } from "stream-json/streamers/stream-values.js";

function stagedTokens(stage) {
  const stack = [];
  let chunks = null, asset = null;
  return async function* (tokens) {
    for await (const token of tokens) {
      switch (token.name) {
        case "keyValue":
          stack.at(-1).key = token.value;
          break;
        case "startObject":
        case "startArray":
          stack.push({ array: token.name === "startArray", key: null });
          break;
        case "endObject":
        case "endArray":
          stack.pop();
          break;
        case "startString": {
          const names = stack.map(f => f.array ? null : f.key);
          const isAsset = JSON.stringify(names) === '["backup","devicePlatform","assets",null,"dataBase64"]' ||
            JSON.stringify(names) === '["devicePlatform","assets",null,"dataBase64"]';
          if (isAsset) asset = await stage.begin();
          else chunks = [];
          continue;
        }
        case "stringChunk":
          if (asset) await asset.chunk(token.value);
          else chunks.push(token.value);
          continue;
        case "endString": {
          const value = asset ? await asset.finish() : chunks.join("");
          asset = chunks = null;
          yield { name: "stringValue", value };
          continue;
        }
      }
      yield token;
    }
  };
}

export const INSTANCE_BODY_LIMIT = 128 * 1024 * 1024;

// Do not retain the complete UTF-8/UTF-16 request alongside the parsed instance.
// Keep Fastify's other JSON routes on its standard, small-request parser.
export async function readInstanceJson(
  source,
  { limit = INSTANCE_BODY_LIMIT, stage } = {},
) {
  let bytes = 0,
    depth = 0,
    count = 0,
    value;
  const input = Readable.from(
    (async function* () {
      for await (const chunk of source.iterator({ destroyOnReturn: false })) {
        bytes += Buffer.byteLength(chunk);
        if (bytes > limit)
          throw Object.assign(Error("备份超过 128MB"), { statusCode: 413 });
        yield chunk;
      }
    })(),
  );
  try {
    await pipeline(
      input,
      parser.asStream(stage ? { packStrings: false, streamKeys: false, streamNumbers: false } : { streamValues: false }),
      new Transform({
        objectMode: true,
        transform(token, encoding, done) {
          if (token.name === "startObject" || token.name === "startArray")
            depth++;
          if (token.name === "endObject" || token.name === "endArray") depth--;
          if (
            depth > 256 ||
            (token.name === "keyValue" && token.value === "__proto__")
          ) {
            done(
              Object.assign(Error("备份 JSON 结构不安全或嵌套过深"), {
                statusCode: 400,
              }),
            );
          } else done(null, token);
        },
      }),
      ...(stage ? [stagedTokens(stage)] : []),
      streamValues.asStream(),
      new Writable({
        objectMode: true,
        write(item, encoding, done) {
          count++;
          value = item.value;
          done();
        },
      }),
    );
    if (count !== 1) throw Error("Expected one JSON document");
    stage?.attach(value);
    return value;
  } catch (error) {
    if (error.statusCode) throw error;
    throw Object.assign(Error("备份 JSON 不完整或格式不正确"), {
      statusCode: 400,
    });
  }
}
