import express from "express";
import { existsSync, readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { cacheStats, getExact, getSemantic, initCache, put } from "./cache.js";
import { ROOT, config } from "./config.js";
import { isConfidential } from "./confidential.js";
import { GeminiError, streamAnswer } from "./gemini.js";
import { CANNED, looksLikeInjection, looksPlayful, validate } from "./guard.js";
import { check, checkMinute, consume, hashIp, hitAllowed, noteHit, remainingFor, stats, touch } from "./limits.js";
import { PROMPT_VERSION, buildContents, SYSTEM_PROMPT } from "./prompt.js";
import { loadIndex, retrieve, tokenize } from "./retrieval.js";
import { startTrace } from "./trace.js";
import { flushLangfuse } from "./langfuse.js";

if (!config.geminiKey) console.warn("[warn] GEMINI_API_KEY is not set; chat will fail.");
const idx = loadIndex();
console.log(`[index] ${idx.count} chunks, built ${idx.builtAt}`);
const cacheInfo = initCache({ corpus: idx.corpus, prompt: PROMPT_VERSION, model: config.model });
console.log(`[cache] ${config.cacheEnabled ? "on" : "off"}, ${cacheInfo.entries} entries loaded`);

const DENSE_FLOOR = Number(process.env.DENSE_FLOOR ?? 0.57);
const app = express();
app.disable("x-powered-by");
if (config.trustProxy) app.set("trust proxy", "loopback");
app.use(express.json({ limit: "16kb" }));

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
  );
  next();
});

// ---------- launch gate (server-side, so changing a device clock does nothing) ----------
const safeEq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
const cookieOf = (req, name) =>
  (req.headers.cookie || "")
    .split(";")
    .map((c) => c.trim().split("="))
    .find(([k]) => k === name)?.[1];
const isOwner = (req) => !!config.ownerToken && safeEq(cookieOf(req, "owner") ?? "", config.ownerToken);
const isLive = (req) => config.devOpen || Date.now() >= config.launchAt || isOwner(req);

const comingSoon = readFileSync(path.join(ROOT, "server", "coming-soon.html"), "utf8").replace(
  "{{LAUNCH_AT}}",
  String(config.launchAt)
);

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.use((req, res, next) => {
  // Owner preview link: /?preview=<OWNER_TOKEN> sets a cookie, then redirects.
  if (req.method === "GET" && config.ownerToken && req.query.preview !== undefined) {
    if (safeEq(String(req.query.preview), config.ownerToken)) {
      res.setHeader(
        "Set-Cookie",
        `owner=${config.ownerToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${req.secure ? "; Secure" : ""}`
      );
    }
    return res.redirect(302, "/");
  }
  if (isLive(req)) return next();
  if (req.path.startsWith("/api/")) return res.status(403).json({ error: "not_live" });
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Cache-Control", "no-store");
  // Static page with its own inline script/style (no user data, no external loads).
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'"
  );
  res.type("html").send(comingSoon);
});

// ---------- chat ----------
const sse = (res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  return (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
};

const REASONS = {
  minute: "You're sending messages quickly. Please wait a moment.",
  daily: "You've reached today's message limit. Please come back tomorrow.",
  global: "The assistant has hit its daily capacity. Please try again tomorrow.",
  busy: "The assistant is busy right now. Please try again in a few seconds.",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OFF_TOPIC_REPLY = `I don't have anything about that in Abhijit's resume, LinkedIn or GitHub. Try asking about his projects, experience or skills, or reach him through the [contact section](${config.contactUrl}).`;

let breakerUntil = 0; // set when Gemini reports quota exhaustion

app.post("/api/chat", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "";
  const trace = startTrace({ visitorHash: hashIp(ip) });

  const v = validate(req.body);
  if (!v.ok) {
    const raw = Array.isArray(req.body?.messages) ? req.body.messages.at(-1)?.content : "";
    trace.data.question = typeof raw === "string" ? raw.slice(0, config.maxUserChars) : "";
    trace.data.error = v.code;
    trace.end("invalid");
    return res.status(400).json({ error: v.code, message: v.message });
  }

  const last = v.messages[v.messages.length - 1].content;
  const single = v.messages.length === 1; // only standalone questions are cached
  trace.data.question = last;
  trace.data.history = v.messages.slice(0, -1);

  let send = null;
  const stream = () => (send ??= sse(res));
  const reject = (gate) => {
    trace.end(`rate_${gate.reason}`);
    res.setHeader("Retry-After", String(gate.retryAfter));
    return res.status(429).json({
      error: `rate_${gate.reason}`,
      message: REASONS[gate.reason],
      retryAfter: gate.retryAfter,
      remaining: gate.remaining,
    });
  };

  if (looksLikeInjection(last)) {
    stream();
    trace.data.answer = CANNED.injection;
    trace.end("blocked_injection");
    send({ t: "token", v: CANNED.injection });
    send({ t: "done", remaining: remainingFor(ip), sources: [] });
    return res.end();
  }

  // Questions that name confidential employer work get a fixed reply. The model
  // never sees them, so it cannot repeat a client or project name back.
  if (isConfidential(last)) {
    stream();
    trace.data.answer = CANNED.confidential;
    noteHit(ip);
    trace.end("blocked_confidential");
    send({ t: "meta", sources: [] });
    send({ t: "token", v: CANNED.confidential });
    send({ t: "done", remaining: remainingFor(ip) });
    return res.end();
  }

  // Every request, cached or not, counts toward the per-minute window.
  const minute = checkMinute(ip);
  if (!minute.ok) return reject(minute);
  touch(ip);
  if (!hitAllowed(ip)) return reject({ reason: "daily", remaining: 0, retryAfter: 3600 });

  const ac = new AbortController();
  res.on("close", () => ac.abort());
  const emit = (text) => {
    trace.data.latencyMs.firstToken ??= trace.elapsed();
    trace.data.answer += text;
    stream()({ t: "token", v: text });
  };

  // Replays a stored answer with the same shape as a live one: sources, then
  // small text chunks, so the chat UI behaves identically.
  const serveCached = async (entry, kind, extra = {}) => {
    noteHit(ip);
    trace.data.cache = {
      kind,
      ...extra,
      cachedQuestion: entry.q,
      ageSec: Math.round((Date.now() - entry.created) / 1000),
      earlierHits: entry.hits - 1,
    };
    stream()({ t: "meta", sources: entry.sources });
    for (let i = 0; i < entry.answer.length && !ac.signal.aborted; i += 28) {
      emit(entry.answer.slice(i, i + 28));
      await sleep(14);
    }
    stream()({ t: "done", remaining: remainingFor(ip) });
    trace.end(ac.signal.aborted ? "aborted" : kind);
    res.end();
  };

  // 1. Exact cache: no embedding call, no model call.
  if (single) {
    const hit = getExact(last);
    if (hit) return serveCached(hit, "cache_exact");
  }

  if (Date.now() < breakerUntil) {
    trace.end("breaker_open");
    return res
      .status(503)
      .json({ error: "upstream", message: "The assistant is resting for a moment. Please try again shortly." });
  }

  let slot = null;
  let status = "answered";

  try {
    // Short follow-ups ("and his education?") retrieve better with the previous question.
    const prevUser = [...v.messages.slice(0, -1)].reverse().find((m) => m.role === "user");
    const query = tokenize(last).length < 4 && prevUser ? `${prevUser.content} ${last}` : last;

    const r = await retrieve(query, { signal: ac.signal });
    const offTopic = r.bestBm25 === 0 && (!r.usedDense || r.bestDense < DENSE_FLOOR);
    // Playful questions ("tell me a joke", "how tall is he") skip the off-topic
    // short-circuit so the model can answer with a light touch.
    const playful = offTopic && looksPlayful(last);

    trace.data.latencyMs.retrieval = trace.elapsed();
    trace.data.retrieval = {
      query,
      usedDense: r.usedDense,
      bestDense: r.bestDense,
      bestBm25: r.bestBm25,
      offTopic,
      playful,
      chunks: r.hits.map((h, i) => ({ n: i + 1, title: h.title, source: h.source, score: h.score, text: h.text })),
    };

    const sources = r.hits.map((h, i) => ({ n: i + 1, title: h.title, source: h.source, url: h.url }));
    const topIds = r.hits.slice(0, 3).map((h) => h.id);

    if (offTopic && !playful) {
      status = "off_topic";
      noteHit(ip);
      stream()({ t: "meta", sources: [] });
      emit(OFF_TOPIC_REPLY);
      stream()({ t: "done", remaining: remainingFor(ip) });
    } else {
      // 2. Semantic cache: similar question AND the same top chunks.
      if (single && !playful) {
        const sem = getSemantic(r.embedding, topIds);
        trace.data.cache = { lookup: sem.entry ? "hit" : "miss", bestSimilarity: +sem.similarity.toFixed(4), chunkOverlap: sem.overlap };
        if (sem.entry) {
          return await serveCached(sem.entry, "cache_semantic", {
            similarity: +sem.similarity.toFixed(4),
            chunkOverlap: sem.overlap,
          });
        }
      }

      // 3. Generate: this is the only path that spends model quota.
      const gate = check(ip, { touched: true });
      if (!gate.ok) return reject(gate);
      slot = consume(ip, { touched: true });

      stream()({ t: "meta", sources: offTopic ? [] : sources });
      const contents = buildContents(v.messages, r.hits);
      trace.data.generation = {
        requestedModel: config.model,
        temperature: 0.3,
        maxOutputTokens: config.maxOutputTokens,
        system: SYSTEM_PROMPT,
        contents,
      };
      for await (const piece of streamAnswer({
        system: SYSTEM_PROMPT,
        contents,
        signal: ac.signal,
        info: trace.data.generation,
      })) {
        emit(piece);
      }
      if (!trace.data.answer) status = "empty_answer";

      if (isConfidential(trace.data.answer)) {
        console.warn("[confidential] an answer contained a blocked term; not cached");
        trace.data.error = "confidential_term_in_answer";
      } else if (status === "answered" && single && !playful && trace.data.generation.finishReason === "STOP") {
        put({ question: last, embedding: r.embedding, topIds, answer: trace.data.answer, sources });
      }
      stream()({ t: "done", remaining: slot.remaining });
    }
  } catch (err) {
    if (ac.signal.aborted) {
      status = "aborted"; // visitor pressed stop or closed the tab
      return;
    }
    status = "error";
    trace.data.error = err instanceof GeminiError ? `gemini ${err.status}: ${err.message}` : String(err?.message);
    if (err instanceof GeminiError && err.status === 429) {
      breakerUntil = Date.now() + 60_000; // stop hammering an exhausted quota
      stream()({ t: "error", code: "upstream", message: "The assistant is at capacity right now. Please try again in a minute." });
    } else {
      console.error("[chat]", err instanceof GeminiError ? `gemini ${err.status}` : err?.message);
      stream()({ t: "error", code: "server", message: "Something went wrong. Please try again." });
    }
  } finally {
    slot?.release();
    trace.end(status); // no-op if reject() or serveCached() already ended the trace
    if (!res.writableEnded) res.end();
  }
});

app.get("/api/status", (req, res) => {
  const ip = req.ip || "";
  res.json({ remaining: remainingFor(ip), perDay: config.perIpPerDay, maxChars: config.maxUserChars });
});

if (process.env.SHOW_STATS === "1")
  app.get("/api/_stats", (_req, res) => res.json({ limits: stats(), cache: cacheStats() }));

// ---------- static chat UI ----------
const dist = path.join(ROOT, "web", "dist");
if (existsSync(dist)) {
  app.use(express.static(dist, { index: "index.html", maxAge: "1h", setHeaders: (r, p) => p.endsWith(".html") && r.setHeader("Cache-Control", "no-cache") }));
}
app.use((_req, res) => res.status(404).type("text").send("Not found"));

const httpServer = app.listen(config.port, "127.0.0.1", () =>
  console.log(`[chatbot] http://127.0.0.1:${config.port}  model=${config.model}  live=${Date.now() >= config.launchAt || config.devOpen}`)
);

// systemd restarts send SIGTERM: send any queued Langfuse traces before exiting.
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.once(sig, async () => {
    httpServer.close();
    await Promise.race([flushLangfuse(), new Promise((r) => setTimeout(r, 3000))]);
    process.exit(0);
  });
}
