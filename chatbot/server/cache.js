// Answer cache with two layers, both safe by construction:
//
//  1. Exact: the normalised question (lower-case, punctuation and spacing
//     removed) is looked up before anything else runs, so a hit costs no
//     embedding call and no model call.
//  2. Semantic: after retrieval (which already embedded the question) the new
//     question is compared with cached ones. A hit needs BOTH a high cosine
//     similarity AND the same top retrieved chunks, because the answer is a
//     function of the question plus those chunks. A similarity score alone
//     produces false hits ("role at X" vs "role at Y"); the chunk check is the
//     cheap second gate that removes most of them.
//
// Entries are keyed on corpus + prompt + model version, so changing the data,
// the prompt or the model empties the cache. Only single-turn, complete answers
// are stored, never questions containing an email or phone number. Expiry has
// random jitter so entries do not all expire at once. Least-recently-used
// entries are evicted past CACHE_MAX_ENTRIES. The file is owner-only (0600).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { redact } from "./trace.js";

const FILE = path.join(config.stateDir, "cache.json");
const entries = new Map(); // key -> entry; Map order doubles as LRU order
const counters = { exact: 0, semantic: 0, miss: 0, stored: 0 };
let version = "";
let dirty = false;

export const normalize = (q) =>
  String(q)
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\b(what|who|where|when|how|that|there|he|she|it)['’]s\b/g, "$1 is") // what's -> what is
    .replace(/['’`]/g, "") // abhijit's -> abhijits
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const keyOf = (norm) => createHash("sha256").update(`${version}\n${norm}`).digest("hex");

const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

export function initCache({ corpus, prompt, model }) {
  version = `${corpus}|${prompt}|${model}`;
  entries.clear();
  try {
    const saved = JSON.parse(readFileSync(FILE, "utf8"));
    if (saved.version === version) {
      const now = Date.now();
      for (const e of saved.entries) if (e.expires > now) entries.set(e.key, e);
    }
  } catch {
    /* first run, or unreadable file: start empty */
  }
  return { entries: entries.size, version };
}

function persist() {
  if (!dirty) return;
  try {
    mkdirSync(config.stateDir, { recursive: true });
    const tmp = FILE + ".tmp";
    writeFileSync(tmp, JSON.stringify({ version, entries: [...entries.values()] }), { mode: 0o600 });
    renameSync(tmp, FILE);
    dirty = false;
  } catch {
    /* disk problems must never break chat */
  }
}
setInterval(persist, 10_000).unref();
for (const sig of ["SIGINT", "SIGTERM", "exit"]) process.on(sig, persist);

const fresh = (e) => e.expires > Date.now();
const touchLru = (e) => {
  entries.delete(e.key);
  entries.set(e.key, e);
};

/** Exact lookup by normalised question. Returns the entry or null. */
export function getExact(question) {
  if (!config.cacheEnabled) return null;
  const e = entries.get(keyOf(normalize(question)));
  if (!e || !fresh(e)) {
    if (e) entries.delete(e.key);
    return null;
  }
  e.hits++;
  touchLru(e);
  counters.exact++;
  dirty = true;
  return e;
}

const overlap = (a, b) => a.filter((x) => b.includes(x)).length;

/**
 * Semantic lookup. `embedding` is the question's query embedding and `topIds`
 * the ids of its top retrieved chunks. Returns { entry, similarity, overlap }
 * on a hit, or { entry: null, similarity, overlap } describing the nearest miss.
 */
export function getSemantic(embedding, topIds) {
  if (!config.cacheEnabled || !embedding || !topIds?.length) return { entry: null, similarity: 0, overlap: 0 };
  let best = null;
  let bestSim = 0;
  for (const e of entries.values()) {
    if (!e.emb || !fresh(e)) continue;
    const sim = dot(embedding, e.emb);
    if (sim > bestSim) {
      bestSim = sim;
      best = e;
    }
  }
  if (!best) {
    counters.miss++;
    return { entry: null, similarity: 0, overlap: 0 };
  }
  const ov = overlap(topIds, best.top);
  const need = Math.min(config.cacheMinChunkOverlap, best.top.length, topIds.length);
  const strong = bestSim >= config.cacheSemThreshold && ov >= need;
  const sameChunks = bestSim >= config.cacheSemFloor && best.top.length === 3 && topIds.length === 3 && ov === 3;
  if (strong || sameChunks) {
    best.hits++;
    touchLru(best);
    counters.semantic++;
    dirty = true;
    return { entry: best, similarity: bestSim, overlap: ov };
  }
  counters.miss++;
  return { entry: null, similarity: bestSim, overlap: ov };
}

/** Store a finished answer. Returns true if it was stored. */
export function put({ question, embedding, topIds, answer, sources }) {
  if (!config.cacheEnabled) return false;
  if (redact(question) !== question) return false; // never keep text with contact details
  const norm = normalize(question);
  if (norm.length < 3 || !answer || answer.length < 20 || answer.length > 4000) return false;
  const key = keyOf(norm);
  const now = Date.now();
  const ttl = config.cacheTtlDays * 86_400_000 + Math.random() * 6 * 3_600_000;
  entries.delete(key);
  entries.set(key, {
    key,
    q: question,
    norm,
    emb: embedding ? Array.from(embedding, (x) => Math.round(x * 1e4) / 1e4) : null,
    top: topIds || [],
    answer,
    sources: sources || [],
    created: now,
    expires: now + ttl,
    hits: 0,
  });
  while (entries.size > config.cacheMaxEntries) entries.delete(entries.keys().next().value);
  counters.stored++;
  dirty = true;
  return true;
}

export const cacheStats = () => ({ entries: entries.size, version, ...counters });

/** Test helper: drop everything (memory only). */
export const _clear = () => {
  entries.clear();
  dirty = false;
};
