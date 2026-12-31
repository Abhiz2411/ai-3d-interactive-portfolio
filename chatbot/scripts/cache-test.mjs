// Offline unit tests for the answer cache (no network, no API key needed).
// Run: npm run test:cache
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "cache-test-"));
process.env.STATE_DIR = dir;
process.env.CACHE_MAX_ENTRIES = "3";
process.env.CACHE_SEM_THRESHOLD = "0.93";
process.env.CACHE_SEM_FLOOR = "0.78";
process.env.CACHE_MIN_CHUNK_OVERLAP = "2";
process.env.LOG_CHATS = "0";

const { initCache, getExact, getSemantic, put, normalize, cacheStats } = await import("../server/cache.js");

let failed = 0;
const t = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failed++;
};
const unit = (v) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
const ans = "Abhijit is a Lead AI Engineer working on agentic AI and GenAI.";
const base = { corpus: "c1", prompt: "p1", model: "m1" };

initCache(base);
t("normalize ignores case, punctuation, spacing", normalize("  What is HIS tech-stack??  ") === normalize("what is his tech stack"));
t("normalize expands what's to what is", normalize("What's his tech stack?") === normalize("what is his tech stack"));

const e1 = unit([1, 0, 0, 0]);
t("put stores a normal answer", put({ question: "What is his tech stack?", embedding: e1, topIds: ["a", "b", "c"], answer: ans, sources: [{ n: 1 }] }));
t("exact hit ignores case and punctuation", getExact("what is his TECH stack")?.answer === ans);
t("exact miss for a different question", getExact("What is his education?") === null);

// semantic: close vector + same chunks
const close = unit([1, 0.2, 0, 0]); // cosine ~0.98
let s = getSemantic(close, ["a", "b", "c"]);
t("semantic hit: high similarity and same chunks", !!s.entry && s.similarity > 0.93);
s = getSemantic(close, ["a", "b", "z"]);
t("semantic hit: 2 of 3 chunks is enough", !!s.entry);
s = getSemantic(close, ["a", "y", "z"]);
t("semantic miss: similar text but different chunks", s.entry === null && s.overlap === 1);
s = getSemantic(unit([1, 1, 0, 0]), ["a", "b", "c"]);
t("semantic miss: same chunks but low similarity", s.entry === null && s.similarity < 0.78);
s = getSemantic(unit([1, 0.7, 0, 0]), ["c", "a", "b"]); // cosine ~0.82
t("semantic hit: all 3 chunks identical lowers the bar to 0.78", !!s.entry && s.similarity < 0.93 && s.similarity >= 0.78);
s = getSemantic(unit([1, 0.7, 0, 0]), ["a", "b", "z"]);
t("semantic miss: mid similarity with only 2 shared chunks", s.entry === null);
t("semantic miss without an embedding", getSemantic(null, ["a"]).entry === null);

// privacy and quality gates
t("refuses to store a question with an email", !put({ question: "email me at a.b@example.com about him", embedding: e1, topIds: ["a"], answer: ans }));
t("refuses to store a phone number", !put({ question: "call 98765 43210 for him please", embedding: e1, topIds: ["a"], answer: ans }));
t("refuses to store a too-short answer", !put({ question: "short answer question", embedding: e1, topIds: ["a"], answer: "no" }));

// LRU: max 3 entries
put({ question: "question two here", embedding: unit([0, 1, 0, 0]), topIds: ["d"], answer: ans });
put({ question: "question three here", embedding: unit([0, 0, 1, 0]), topIds: ["e"], answer: ans });
getExact("What is his tech stack?"); // refresh the oldest
put({ question: "question four here", embedding: unit([0, 0, 0, 1]), topIds: ["f"], answer: ans });
t("LRU keeps the recently used entry", getExact("What is his tech stack?") !== null);
t("LRU evicts the least recently used entry", getExact("question two here") === null);
t("entry count is capped", cacheStats().entries === 3);

// persistence, version bust, expiry
await new Promise((r) => setTimeout(r, 50));
process.emit("exit"); // flush
const file = path.join(dir, "cache.json");
const saved = JSON.parse(readFileSync(file, "utf8"));
t("cache file is written", saved.entries.length === 3);
initCache(base);
t("reload with the same version keeps entries", cacheStats().entries === 3);
initCache({ ...base, corpus: "c2" });
t("new corpus version empties the cache", cacheStats().entries === 0);
initCache({ ...base, prompt: "p2" });
t("new prompt version empties the cache", cacheStats().entries === 0);

saved.entries[0].expires = Date.now() - 1000;
writeFileSync(file, JSON.stringify(saved));
initCache(base);
t("expired entries are dropped on load", cacheStats().entries === 2);

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
