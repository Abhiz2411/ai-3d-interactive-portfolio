// Helps choose CACHE_SEM_THRESHOLD: embeds question pairs with the real model and
// prints cosine similarity plus top-chunk overlap, for pairs that SHOULD share an
// answer and pairs that must NOT. Spends ~2 embedding calls per pair.
// Run: node scripts/cache-tune.mjs
import { config } from "../server/config.js";
import { loadIndex, retrieve } from "../server/retrieval.js";

loadIndex();
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

const SAME = [
  ["What is his tech stack?", "Which technologies does Abhijit use?"],
  ["Tell me about his RAG projects.", "What RAG projects has he built?"],
  ["What does Abhijit do at Pure Billion?", "What is his role at Pure Billion Technologies?"],
  ["Where did he study his PG?", "Which college did Abhijit do his postgraduate degree from?"],
  ["What awards has he won?", "Has Abhijit received any awards or prizes?"],
];
const DIFFERENT = [
  ["What does Abhijit do at Pure Billion?", "What did Abhijit do at StarAgile?"],
  ["What is his tech stack?", "What is his education?"],
  ["Tell me about his RAG projects.", "Tell me about his DevOps projects."],
  ["Where did he study his PG?", "Where did he do his B.Tech?"],
  ["What awards has he won?", "What talks has he given?"],
];

async function probe(q) {
  const r = await retrieve(q);
  return { q, emb: r.embedding, top: r.hits.slice(0, 3).map((h) => h.id) };
}

console.log(`threshold=${config.cacheSemThreshold} minChunkOverlap=${config.cacheMinChunkOverlap}\n`);
let wouldHit = 0;
let wouldFalseHit = 0;
for (const [label, pairs] of [["SHOULD HIT", SAME], ["MUST NOT HIT", DIFFERENT]]) {
  console.log(label);
  for (const [a, b] of pairs) {
    const [pa, pb] = [await probe(a), await probe(b)];
    const sim = dot(pa.emb, pb.emb);
    const ov = pa.top.filter((x) => pb.top.includes(x)).length;
    const hit =
      (sim >= config.cacheSemThreshold && ov >= config.cacheMinChunkOverlap) || (sim >= config.cacheSemFloor && ov === 3);
    if (label === "SHOULD HIT" && hit) wouldHit++;
    if (label === "MUST NOT HIT" && hit) wouldFalseHit++;
    console.log(`  sim=${sim.toFixed(3)} overlap=${ov}/3 ${hit ? "HIT " : "miss"}  "${a}"  vs  "${b}"`);
  }
}
console.log(`\ncorrect hits: ${wouldHit}/${SAME.length}   false hits: ${wouldFalseHit}/${DIFFERENT.length}`);
