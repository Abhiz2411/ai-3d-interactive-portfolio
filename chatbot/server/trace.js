// One JSON line per chat request: what was asked, what was retrieved, what was
// sent to the model, what came back, and how long it took. The shape (trace with
// retrieval + generation parts) maps directly onto Langfuse later.
//
// Privacy: no IP addresses (only a visitor id that changes every day), emails,
// phone numbers and API-key-looking strings are masked, files are owner-only
// (0600) and are deleted after LOG_RETENTION_DAYS.
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { exportTrace } from "./langfuse.js";

export const LOG_DIR = path.join(config.stateDir, "logs");

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const KEY = /\b(AIza[\w-]{20,}|AQ\.[\w-]{20,}|sk-[\w-]{20,})/g;
const PHONE = /(?<![\w.])\+?\(?\d[\d ().-]{8,}\d(?![\w])/g;

export const redact = (s) =>
  String(s)
    .replace(KEY, "[key]")
    .replace(EMAIL, "[email]")
    .replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 10 ? "[phone]" : m));

// Dates are Indian time so "today's log" matches the owner's day.
export const istDay = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

const redactDeep = (v) => {
  if (typeof v === "string") return redact(v);
  if (Array.isArray(v)) return v.map(redactDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)]));
  return v;
};

/** Delete log files older than the retention window. */
export function prune(now = Date.now()) {
  try {
    const cutoff = istDay(new Date(now - config.logRetentionDays * 86_400_000));
    for (const f of readdirSync(LOG_DIR)) {
      const m = f.match(/^chat-(\d{4}-\d{2}-\d{2})\.jsonl$/);
      if (m && m[1] < cutoff) unlinkSync(path.join(LOG_DIR, f));
    }
  } catch {
    /* no logs yet */
  }
}
prune();
setInterval(prune, 6 * 3_600_000).unref();

function write(record) {
  try {
    mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(LOG_DIR, `chat-${istDay()}.jsonl`);
    // A flood of requests must not be able to fill the disk.
    try {
      if (statSync(file).size > config.logMaxBytesPerDay) return;
    } catch {
      /* first line of the day */
    }
    appendFile(file, JSON.stringify(record) + "\n", { mode: 0o600 }, (e) => {
      if (e) console.error("[trace] write failed:", e.code);
    });
  } catch (e) {
    console.error("[trace] write failed:", e.code); // logging must never break chat
  }
}

/**
 * Start a trace. Fill in fields on the returned object, then call end(status)
 * once; later calls are ignored.
 */
export function startTrace({ visitorHash }) {
  const t0 = Date.now();
  let done = false;
  const trace = {
    id: randomUUID(),
    timestamp: new Date(t0).toISOString(),
    // Same visitor on the same day gets the same id; it cannot be linked across days.
    visitor: createHash("sha256").update(`${istDay()}:${visitorHash}`).digest("hex").slice(0, 12),
    status: null,
    question: "",
    history: [],
    retrieval: null,
    generation: null,
    answer: "",
    error: null,
    latencyMs: {},
  };
  return {
    data: trace,
    elapsed: () => Date.now() - t0,
    end(status) {
      if (done || !config.logChats) return;
      done = true;
      trace.status = status;
      trace.latencyMs.total = Date.now() - t0;
      const { id, timestamp, visitor, ...rest } = trace;
      const record = { id, timestamp, visitor, ...redactDeep(rest) };
      write(record);
      exportTrace(record); // Langfuse, if configured; gets the redacted copy only
    },
  };
}
