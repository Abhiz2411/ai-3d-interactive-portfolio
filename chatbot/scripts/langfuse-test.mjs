// Offline check of the Langfuse span builder (no network, no keys needed).
// Run: npm run test:langfuse
import { toSpans } from "../server/langfuse.js";

let failed = 0;
const t = (name, ok) => (ok ? console.log("ok   ", name) : (failed++, console.log("FAIL ", name)));
const attr = (s, k) => s.attributes.find((a) => a.key === k)?.value;

const rec = {
  id: "0b6f2a1c-1111-4222-8333-444455556666",
  timestamp: "2026-12-31T10:00:00.000Z",
  visitor: "abc123def456",
  status: "answered",
  question: "What is his tech stack?",
  history: [],
  retrieval: { query: "tech stack", usedDense: true, bestDense: 0.7, bestBm25: 5, offTopic: false, chunks: [{ n: 1, title: "Resume", source: "resume", score: 0.03, text: "SECRET-CHUNK-TEXT" }] },
  generation: { requestedModel: "m", model: "gemini-x", temperature: 0.3, maxOutputTokens: 800, system: "SYSTEM-PROMPT-TEXT", finishReason: "STOP", usage: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 } },
  answer: "Python and React.",
  error: null,
  latencyMs: { retrieval: 300, firstToken: 900, total: 2000 },
};
const spans = toSpans(rec);
t("three spans: root, retriever, generation", spans.length === 3);
t("trace id is 32 hex chars", /^[0-9a-f]{32}$/.test(spans[0].traceId));
t("children point at root", spans.slice(1).every((s) => s.parentSpanId === spans[0].spanId));
t("root input/output set", attr(spans[0], "langfuse.observation.input").stringValue === '"What is his tech stack?"');
t("generation has model + usage", attr(spans[2], "langfuse.observation.model.name").stringValue === "gemini-x" && attr(spans[2], "langfuse.observation.usage_details").stringValue.includes('"input":100'));
t("durations: root 2000 ms", Number(spans[0].endTimeUnixNano) - Number(spans[0].startTimeUnixNano) === 2_000_000_000);
const all = JSON.stringify(spans);
t("system prompt not exported", !all.includes("SYSTEM-PROMPT-TEXT"));
t("chunk text not exported", !all.includes("SECRET-CHUNK-TEXT"));
t("blocked request has only root span", toSpans({ ...rec, status: "blocked_injection", retrieval: null, generation: null }).length === 1);
t("errored request marks status error", toSpans({ ...rec, status: "error", error: "gemini 500" })[0].status.code === 2);

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
