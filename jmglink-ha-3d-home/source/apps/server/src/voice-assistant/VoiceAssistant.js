import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const AUDIO_LIMIT = 2 * 1024 * 1024;
const BASE64_LIMIT = 4 * Math.ceil(AUDIO_LIMIT / 3);
const TOO_LARGE = "录音超过 2 MiB，请缩短后重录";
const AUDIO_FORMATS = new Set(["webm", "ogg", "mp4", "wav"]);

const defaults = () => ({
  provider: "ha",
  pipelineId: "",
  playback: { enabled: false, volume: 0.6 },
  hermes: {
    baseUrl: "",
    apiKey: "",
    model: "tghome",
    timeoutSeconds: 120,
  },
});
const problem = (message, statusCode = 400) =>
  Object.assign(new Error(message), { statusCode });

// Keep only a digest in the idempotency cache, never a copy of the recording.
function fingerprintOf({ text, audio, pipelineId }, provider) {
  if ((text === undefined) === (audio === undefined))
    throw problem("请提交一条文字或一段录音");
  const hash = createHash("sha256");
  if (audio === undefined) {
    if (typeof text !== "string" || !text.trim() || text.length > 2000)
      throw problem("请输入 1 到 2000 个字符");
    return hash.update(JSON.stringify(["text", pipelineId, text])).digest("hex");
  }
  if (provider !== "hermes") throw problem("录音转写需要选择 Hermes 助手", 422);
  if (!audio || typeof audio !== "object" || Array.isArray(audio) || Object.keys(audio).length !== 2 ||
      !AUDIO_FORMATS.has(audio.format) || typeof audio.data !== "string")
    throw problem("录音格式无效，请重新录音", 422);
  if (audio.data.length > BASE64_LIMIT) throw problem(TOO_LARGE, 413);
  const bytes = Buffer.from(audio.data, "base64");
  if (bytes.length > AUDIO_LIMIT) throw problem(TOO_LARGE, 413);
  if (!bytes.length || bytes.toString("base64") !== audio.data)
    throw problem("录音为空或编码无效，请重新录音", 422);
  return hash.update(JSON.stringify(["audio", pipelineId, audio.format])).update(bytes).digest("hex");
}
function normalize(input, previous = defaults()) {
  const hermes = { ...previous.hermes, ...input.hermes };
  if (input.hermes?.apiKey === "" || input.hermes?.apiKey === undefined)
    hermes.apiKey = previous.hermes.apiKey;
  if (input.clearApiKey) hermes.apiKey = "";
  hermes.baseUrl = hermes.baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "");
  if (hermes.baseUrl) {
    let url;
    try {
      url = new URL(hermes.baseUrl);
    } catch {
      throw problem("请输入有效的 Hermes 网关地址");
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw problem(
        "网关地址仅支持 HTTP/HTTPS，请勿在地址中填写密钥、查询参数或片段",
      );
    }
    hermes.baseUrl = url.href.replace(/\/+$/, "");
  }
  hermes.apiKey = hermes.apiKey.trim();
  if (/[\r\n\x00]/.test(hermes.apiKey)) throw problem("网关密钥格式无效");
  const provider = input.provider ?? previous.provider;
  if (provider === "hermes" && (!hermes.baseUrl || !hermes.apiKey))
    throw problem("请填写 Hermes 网关地址及访问密钥");
  return {
    provider,
    pipelineId: input.pipelineId ?? previous.pipelineId,
    playback: { ...defaults().playback, ...previous.playback, ...input.playback },
    hermes,
  };
}

export class VoiceAssistant {
  constructor(filePath, config, ha, fetchImpl = fetch) {
    this.filePath = filePath;
    this.config = config;
    this.ha = ha;
    this.fetch = fetchImpl;
    this.writes = Promise.resolve();
    this.sessions = new Map();
    this.requests = new Map();
  }
  static async create(dataDir, ha, fetchImpl) {
    await mkdir(dataDir, { recursive: true });
    const filePath = path.join(dataDir, "voice-assistant.json");
    let config = defaults();
    try {
      config = normalize(JSON.parse(await readFile(filePath, "utf8")));
    } catch (error) {
      if (error.code !== "ENOENT")
        throw problem("语音助手配置无法读取，请检查运行数据文件", 500);
    }
    return new VoiceAssistant(filePath, config, ha, fetchImpl);
  }
  publicConfig() {
    const { apiKey, ...hermes } = this.config.hermes;
    return {
      ...this.config,
      hermes: { ...hermes, apiKeyConfigured: Boolean(apiKey) },
    };
  }
  save(input) { return this.persistConfig(input); }
  replaceBackupConfig(input) { return this.persistConfig(input,true); }
  persistConfig(input, replace = false) {
    const operation = this.writes.then(async () => {
      if ([...this.sessions.values()].some((session) => session.busy))
        throw problem("助手正在执行指令，请等待完成后再修改配置", 409);
      const next = normalize(input, replace ? defaults() : this.config);
      const temporaryPath = this.filePath + "." + randomUUID() + ".tmp";
      await writeFile(temporaryPath, JSON.stringify(next, null, 2), {
        mode: 0o600,
      });
      await rename(temporaryPath, this.filePath);
      this.config = next;
      this.sessions.clear();
      this.requests.clear();
      return this.publicConfig();
    });
    this.writes = operation.catch(() => {});
    return operation;
  }
  async hermesFetch(config, suffix, options = {}, audio = false) {
    try {
      const response = await this.fetch(
        config.hermes.baseUrl + "/v1/" + suffix,
        {
          ...options,
          redirect: "error",
          signal: options.signal ?? AbortSignal.timeout(config.hermes.timeoutSeconds * 1000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + config.hermes.apiKey,
            ...options.headers,
          },
        },
      );
      if (!response.ok) {
        // A poll can arrive before the gateway has registered the transcription.
        if (audio && response.status === 404 && suffix.startsWith("requests/") && !options.method)
          return response;
        if (audio && suffix === "chat/completions") {
          if (response.status === 413) throw problem(TOO_LARGE, 413);
          if (response.status === 422)
            throw problem("网关未能转写这段录音，请重新说一遍或改用文字", 422);
        }
        const message =
          response.status === 401 || response.status === 403
            ? "Hermes 网关鉴权失败，请检查访问密钥"
            : response.status === 409 && suffix.endsWith("/answer")
              ? "问题已在其他端回答或已过期，请等待状态更新"
              : response.status === 429
              ? "Hermes 或其模型服务当前限流，请稍后再试"
              : `Hermes 网关返回错误（HTTP ${response.status}）`;
        throw problem(message, response.status === 429 ? 429 : 502);
      }
      return response;
    } catch (error) {
      if (error.statusCode) throw error;
      if (error.name === "TimeoutError" || error.name === "AbortError")
        throw problem(
          "Hermes 请求超时，执行状态未知；请先确认设备状态，不要重复发送",
          504,
        );
      throw problem(
        "无法连接 Hermes 网关，请检查地址、端口与局域网连通性",
        502,
      );
    }
  }
  async testConnection() {
    const config = this.config;
    if (config.provider === "ha") {
      const pipelines = await this.ha.getAssistPipelines();
      return { ok: true, message: "Home Assistant 助手接口可用", pipelines };
    }
    const response = await this.hermesFetch(config, "models");
    let data;
    try {
      data = await response.json();
    } catch {
      throw problem("网关未返回模型列表，请确认填写的是 Hermes API 地址", 502);
    }
    if (!Array.isArray(data.data))
      throw problem("网关未返回兼容模型列表，请检查地址", 502);
    if (data.ha3d?.mode !== "telegram_shared")
      throw problem(
        "此地址不是 Telegram 会话共享网关；普通 Hermes API 不会复用 Bot 通道",
        502,
      );
    return {
      ok: true,
      message: "Telegram 共享网关鉴权通过（未发送 TG 消息或执行设备）",
      target: data.ha3d,
      models: data.data
        .map((item) => String(item.id ?? ""))
        .filter(Boolean)
        .slice(0, 50),
    };
  }
  #submit(input) {
    const fingerprint = fingerprintOf(input, this.config.provider);
    const key = input.clientSessionId + ":" + input.requestId;
    for (const [id, entry] of this.requests)
      if (entry.expires < Date.now() && !entry.pending)
        this.requests.delete(id);
    const cached = this.requests.get(key);
    if (cached) {
      if (cached.fingerprint !== fingerprint)
        throw problem("请求编号重复，请刷新会话后重试", 409);
      return cached;
    }
    if (this.requests.size >= 256)
      throw problem("助手请求过多，请稍后再试", 429);
    const config = this.config;
    let session = this.sessions.get(input.clientSessionId);
    if (!session) {
      for (const [id, item] of this.sessions)
        if (!item.busy && item.updated < Date.now() - 3600000)
          this.sessions.delete(id);
      if (this.sessions.size >= 128)
        throw problem("助手会话过多，请稍后再试", 429);
      session = { busy: false, history: [], updated: Date.now() };
      this.sessions.set(input.clientSessionId, session);
    }
    if (session.busy) throw problem("助手正在处理上一条指令，请等待回复", 409);
    session.busy = true;
    const entry = { fingerprint, audio: Boolean(input.audio), pending: true, config, expires: Date.now() + 600000 };
    this.requests.set(key, entry);
    entry.promise = this.execute(config, session, input).then((result) => {
      entry.result = result;
      return result;
    }, (error) => {
      entry.error = { message: error.statusCode ? error.message : "语音助手请求失败，请检查服务日志", statusCode: error.statusCode ?? 502 };
      throw error;
    }).finally(() => {
      session.busy = false;
      session.updated = Date.now();
      entry.pending = false;
      entry.expires = Date.now() + 600000;
    });
    return entry;
  }
  async message(input) {
    return this.#submit(input).promise;
  }
  async start(input) {
    const entry = this.#submit(input);
    // Keep execution owned by the server, independent of the HTTP connection.
    // Attach rejection handling immediately; errors are read through progress.
    entry.promise.catch(() => {});
    return { state: "accepted", requestId: input.requestId };
  }
  async interaction(input, answer = false) {
    const entry = this.requests.get(input.clientSessionId + ":" + input.requestId);
    if (!entry) throw problem("未找到当前请求，请勿重复发送原指令", 404);
    if (!entry.pending) {
      if (answer) throw problem("任务已结束，请等待回复更新", 409);
      return { state: entry.error ? "failed" : "completed", clarification: null,
        ...(entry.error ? { error: entry.error.message } : { result: entry.result }) };
    }
    if (entry.config.provider !== "hermes")
      return { state: "running", clarification: null };
    const suffix = "requests/" + encodeURIComponent(input.requestId) + (answer ? "/answer" : "");
    const response = await this.hermesFetch(entry.config, suffix, {
      signal: AbortSignal.timeout(8000),
      ...(answer ? { method: "POST",
        body: JSON.stringify({ clarificationId: input.clarificationId, answer: input.answer }),
      } : {}),
    }, entry.audio);
    if (response.status === 404) return { state: "running", clarification: null };
    const data = await response.json();
    if (answer) return { ok: data.ok === true };
    const prompt = data.clarification;
    return {
      state: data.state,
      clarification: prompt && typeof prompt.id === "string" && typeof prompt.question === "string"
        ? { id: prompt.id, question: prompt.question.slice(0, 8000), choices: Array.isArray(prompt.choices) ? prompt.choices.filter((c) => typeof c === "string").slice(0, 30).map((c) => c.slice(0, 2000)) : [] }
        : null,
    };
  }
  async execute(config, session, input) {
    if (config.provider === "ha") {
      const pipelineId = input.pipelineId || config.pipelineId;
      let result;
      try {
        result =
          pipelineId && pipelineId !== "default"
            ? await this.ha.runAssistPipeline({ text: input.text, pipelineId })
            : await this.ha.processConversation({
                text: input.text,
                language: "zh-CN",
                conversation_id: session.haConversationId,
              });
      } catch {
        throw problem("Home Assistant 助手请求失败，请检查 HA 日志", 502);
      }
      session.haConversationId =
        result.conversation_id ?? session.haConversationId;
      const speech = result.speech ?? result.response?.speech?.plain?.speech;
      const type = result.responseType ?? result.response?.response_type;
      if (type === "error") {
        if (/429|rate.limit|cooldown/i.test(speech ?? ""))
          throw problem("HA 助手的模型服务当前限流，请稍后再试", 429);
        if (/token.*exceed/i.test(speech ?? ""))
          throw problem("HA 助手回复超出输出上限，请检查对话集成配置", 502);
        throw problem("HA 助手未能执行这条指令，请检查 HA 日志", 502);
      }
      return {
        provider: "ha",
        text: typeof speech === "string" ? speech : "助手未返回可显示的文本",
      };
    }
    const response = await this.hermesFetch(config, "chat/completions", {
      signal: AbortSignal.timeout(30 * 60 * 1000),
      method: "POST",
      body: JSON.stringify({
        model: config.hermes.model,
        messages: [{ role: "user", content: input.audio
          ? [{ type: "input_audio", input_audio: { data: input.audio.data, format: input.audio.format } }]
          : input.text }],
        stream: false,
        request_id: input.requestId,
        execution_timeout: config.hermes.timeoutSeconds,
      }),
    }, Boolean(input.audio));
    let result;
    try {
      result = await response.json();
    } catch {
      throw problem("Hermes 返回格式无效，执行状态未知，请先检查设备状态", 502);
    }
    const text = result.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim())
      throw problem("Hermes 未返回文本回复，请先检查设备状态", 502);
    const transcript = input.audio && typeof result.transcript === "string" && result.transcript.trim();
    return { provider: "hermes", text: text.trim(), ...(transcript ? { transcript } : {}) };
  }
}

const string = (maxLength) => ({ type: "string", maxLength });
export async function registerVoiceAssistantRoutes(app, assistant) {
  const sameOrigin = async (request, reply) => {
    const site = request.headers["sec-fetch-site"];
    if (site && site !== "same-origin")
      return reply.code(403).send({ error: "语音助手请求来源校验失败，请刷新当前 3D Home 页面后重试" });
    if (request.headers.origin) {
      try {
        const origin = new URL(request.headers.origin);
        // Ingress rewrites Host to the internal service. Fetch Metadata is
        // browser-controlled and describes the original, pre-proxy request.
        // Never trust arbitrary X-Forwarded-Host or a matching Referer alone.
        if (["http:", "https:"].includes(origin.protocol) &&
            !origin.username && !origin.password &&
            (site === "same-origin" ||
             (!site && origin.host === request.headers.host)))
          return;
      } catch {}
      return reply
        .code(403)
        .send({ error: "语音助手请求来源校验失败，请刷新当前 3D Home 页面后重试" });
    }
  };
  const run = (fn) => async (request, reply) => {
    try {
      return await fn(request);
    } catch (error) {
      return reply
        .code(error.statusCode ?? 502)
        .send({
          error: error.statusCode
            ? error.message
            : "语音助手请求失败，请检查服务日志",
        });
    }
  };
  app.get("/api/voice-assistant/config", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return assistant.publicConfig();
  });
  app.put(
    "/api/voice-assistant/config",
    {
      preHandler: sameOrigin,
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            provider: { enum: ["ha", "hermes"] },
            pipelineId: string(128),
            clearApiKey: { type: "boolean" },
            playback: { type: "object", additionalProperties: false, properties: {
              enabled: { type: "boolean" }, volume: { type: "number", minimum: 0, maximum: 1 },
            } },
            hermes: {
              type: "object",
              additionalProperties: false,
              properties: {
                baseUrl: string(1024),
                apiKey: string(4096),
                model: { type: "string", minLength: 1, maxLength: 128 },
                timeoutSeconds: { type: "integer", minimum: 10, maximum: 300 },
              },
            },
          },
        },
      },
    },
    run((request) => assistant.save(request.body)),
  );
  app.post(
    "/api/voice-assistant/test",
    { preHandler: sameOrigin },
    run(() => assistant.testConnection()),
  );
  for (const action of ["interaction", "answer"]) {
    app.post("/api/voice-assistant/" + action, {
      preHandler: sameOrigin,
      schema: { body: {
        type: "object", additionalProperties: false,
        required: ["clientSessionId", "requestId", ...(action === "answer" ? ["clarificationId", "answer"] : [])],
        properties: {
          clientSessionId: { type: "string", pattern: "^[a-zA-Z0-9_-]{16,80}$" },
          requestId: { type: "string", pattern: "^[a-zA-Z0-9_-]{16,80}$" },
          ...(action === "answer" ? { clarificationId: { type: "string", minLength: 1, maxLength: 80 }, answer: { type: "string", minLength: 1, maxLength: 2000 } } : {}),
        },
      } },
    }, run((request) => assistant.interaction(request.body, action === "answer")));
  }
  for (const action of ["message", "start"]) app.post(
    "/api/voice-assistant/" + action,
    {
      onRequest: sameOrigin,
      bodyLimit: BASE64_LIMIT + 16384,
      errorHandler(error, _request, reply) {
        if (error.statusCode === 413) return reply.code(413).send({ error: TOO_LARGE });
        throw error;
      },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["clientSessionId", "requestId"],
          properties: {
            text: { type: "string", minLength: 1, maxLength: 2000 },
            // Validate the uncoerced inner fields, including canonical Base64, in fingerprintOf.
            audio: {},
            pipelineId: string(128),
            clientSessionId: {
              type: "string",
              pattern: "^[a-zA-Z0-9_-]{16,80}$",
            },
            requestId: { type: "string", pattern: "^[a-zA-Z0-9_-]{16,80}$" },
          },
        },
      },
    },
    run((request) =>
      assistant[action]({ ...request.body, text: request.body.text?.trim() }),
    ),
  );
}
