// Sends each finished chat trace to Langfuse over its OpenTelemetry (OTLP/HTTP,
// JSON) endpoint. Written without the Langfuse SDK on purpose: the SDK needs
// Node 22+ and this server runs Node 20, and one POST per few seconds is all
// that is needed. Attribute names follow Langfuse's OTel mapping docs
// (langfuse.observation.*, langfuse.trace.*).
//
// Off unless LANGFUSE_SECRET_KEY and LANGFUSE_PUBLIC_KEY (project id) are set.
// It receives the already-redacted record from trace.js, never raw input, and
// can never break a chat: every failure is swallowed after one log line.
import { randomBytes } from "node:crypto";

const SECRET = process.env.LANGFUSE_SECRET_KEY || "";
const PROJECT = process.env.LANGFUSE_PUBLIC_KEY || "";
const BASE = (process.env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com").replace(/\/+$/, "");
const ENV = process.env.LANGFUSE_ENVIRONMENT || (process.env.NODE_ENV === "production" ? "production" : "development");
const FLUSH_MS = 5000;
const MAX_QUEUE = 200;
const BATCH = 25;

export const langfuseEnabled = Boolean(SECRET && PROJECT);

let queue = [];
let timer = null;
let failures = 0;

const nano = (ms) => String(Math.round(ms) * 1_000_000);
const spanId = () => randomBytes(8).toString("hex");
const str = (key, value) => ({ key, value: { stringValue: String(value) } });
const arr = (key, values) => ({ key, value: { arrayValue: { values: values.map((v) => ({ stringValue: String(v) })) } } });
const json = (v) => JSON.stringify(v);

/** Build the OTLP span list for one finished record. */
export function toSpans(rec) {
  const traceId = rec.id.replace(/-/g, "").padEnd(32, "0").slice(0, 32);
  const t0 = Date.parse(rec.timestamp);
  const lat = rec.latencyMs ?? {};
  const total = lat.total ?? 0;
  const rootId = spanId();
  const failed = ["error", "empty_answer", "gemini_error"].includes(rec.status) || (rec.error && !rec.status?.startsWith("blocked"));

  const common = [
    str("langfuse.environment", ENV),
    str("langfuse.session.id", `${rec.visitor}`),
    str("langfuse.user.id", rec.visitor),
  ];
  const tags = [rec.status, rec.cache?.kind ?? (rec.generation ? "generated" : "no-generation")].filter(Boolean);
  const traceMeta = [
    str("langfuse.trace.metadata.status", rec.status),
    str("langfuse.trace.metadata.cache", rec.cache?.kind ?? rec.cache?.lookup ?? "none"),
    str("langfuse.trace.metadata.turns", (rec.history?.length ?? 0) / 2 + 1),
  ];

  const spans = [
    {
      traceId,
      spanId: rootId,
      name: "chat",
      kind: 1,
      startTimeUnixNano: nano(t0),
      endTimeUnixNano: nano(t0 + total),
      status: { code: failed ? 2 : 1, message: failed ? String(rec.error ?? rec.status) : "" },
      attributes: [
        str("langfuse.observation.type", "span"),
        str("langfuse.trace.name", "chat"),
        str("langfuse.observation.input", json(rec.question)),
        str("langfuse.observation.output", json(rec.answer)),
        arr("langfuse.trace.tags", tags),
        ...traceMeta,
        ...common,
      ],
    },
  ];

  if (rec.retrieval) {
    const end = t0 + (lat.retrieval ?? total);
    spans.push({
      traceId,
      spanId: spanId(),
      parentSpanId: rootId,
      name: "retrieval",
      kind: 1,
      startTimeUnixNano: nano(t0),
      endTimeUnixNano: nano(end),
      attributes: [
        str("langfuse.observation.type", "retriever"),
        str("langfuse.observation.input", json(rec.retrieval.query)),
        // Titles and scores only: the passage text is public portfolio data but large.
        str("langfuse.observation.output", json((rec.retrieval.chunks ?? []).map((c) => ({ n: c.n, title: c.title, source: c.source, score: c.score })))),
        str("langfuse.observation.metadata.usedDense", rec.retrieval.usedDense),
        str("langfuse.observation.metadata.bestDense", rec.retrieval.bestDense),
        str("langfuse.observation.metadata.bestBm25", rec.retrieval.bestBm25),
        str("langfuse.observation.metadata.offTopic", rec.retrieval.offTopic),
        ...common,
      ],
    });
  }

  if (rec.generation) {
    const g = rec.generation;
    const start = t0 + (lat.retrieval ?? 0);
    const usage = g.usage ?? {};
    const usageDetails = {};
    if (usage.promptTokenCount != null) usageDetails.input = usage.promptTokenCount;
    if (usage.candidatesTokenCount != null) usageDetails.output = usage.candidatesTokenCount;
    if (usage.totalTokenCount != null) usageDetails.total = usage.totalTokenCount;
    if (usage.cachedContentTokenCount) usageDetails.cache_read_input_tokens = usage.cachedContentTokenCount;
    const attrs = [
      str("langfuse.observation.type", "generation"),
      str("langfuse.observation.model.name", g.model ?? g.requestedModel ?? ""),
      str("langfuse.observation.model.parameters", json({ temperature: g.temperature, maxOutputTokens: g.maxOutputTokens })),
      // The system prompt is not sent (it is in the repo); only the user turn.
      str("langfuse.observation.input", json([{ role: "user", content: rec.question }])),
      str("langfuse.observation.output", json(rec.answer)),
      str("langfuse.observation.metadata.finishReason", g.finishReason ?? ""),
      ...common,
    ];
    if (Object.keys(usageDetails).length) attrs.push(str("langfuse.observation.usage_details", json(usageDetails)));
    if (lat.firstToken != null) attrs.push(str("langfuse.observation.completion_start_time", new Date(t0 + lat.firstToken).toISOString()));
    spans.push({
      traceId,
      spanId: spanId(),
      parentSpanId: rootId,
      name: "gemini-generate",
      kind: 1,
      startTimeUnixNano: nano(start),
      endTimeUnixNano: nano(Math.max(start, t0 + total)),
      status: { code: failed ? 2 : 1, message: "" },
      attributes: attrs,
    });
  }
  return spans;
}

async function flush() {
  timer = null;
  if (!queue.length) return;
  const spans = queue.splice(0, queue.length);
  try {
    const res = await fetch(`${BASE}/api/public/otel/v1/traces`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${SECRET}`,
        "langfuse-project-id": PROJECT,
        "x-langfuse-ingestion-version": "4",
      },
      body: json({
        resourceSpans: [
          {
            resource: { attributes: [str("service.name", "aichat")] },
            scopeSpans: [{ scope: { name: "aichat" }, spans }],
          },
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 120)}`);
    failures = 0;
  } catch (e) {
    if (failures++ < 3) console.error("[langfuse] export failed:", e.message);
  }
}

/** Queue a finished, redacted trace record for export. */
export function exportTrace(rec) {
  if (!langfuseEnabled) return;
  try {
    for (const s of toSpans(rec)) queue.push(s);
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE); // drop oldest
    if (queue.length >= BATCH) void flush();
    else if (!timer) timer = setTimeout(flush, FLUSH_MS).unref();
  } catch (e) {
    console.error("[langfuse] build failed:", e.message);
  }
}

/** Send whatever is queued now (used on shutdown). */
export const flushLangfuse = () => (langfuseEnabled ? flush() : Promise.resolve());

if (langfuseEnabled) console.log(`[langfuse] on -> ${BASE}`);
