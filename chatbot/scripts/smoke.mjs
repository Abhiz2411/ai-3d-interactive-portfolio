// End-to-end smoke test: starts the server on port 3099 with a temp state dir and
// walks the cache, confidential, playful and off-topic paths. Spends a few Gemini
// calls. Run: npm run smoke
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const dir = mkdtempSync(path.join(tmpdir(), "smoke-"));
const env = { ...process.env, PORT: "3099", DEV_OPEN: "1", STATE_DIR: dir, LIMIT_PER_IP_PER_MIN: "50", OWNER_TOKEN: "", SHOW_STATS: "1" };
const srv = spawn("node", ["server/server.js"], { env, stdio: ["ignore", "pipe", "pipe"] });
srv.stdout.on("data", (d) => process.stdout.write("[srv] " + d));
srv.stderr.on("data", (d) => process.stdout.write("[srv-err] " + d));
await new Promise((r) => setTimeout(r, 2500));
async function ask(q, history = []) {
  const t0 = Date.now();
  const res = await fetch("http://127.0.0.1:3099/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [...history, { role: "user", content: q }] }) });
  if (res.status !== 200) return { status: res.status, body: await res.text(), ms: Date.now() - t0 };
  const text = await res.text();
  let answer = "";
  for (const l of text.split("\n")) if (l.startsWith("data:")) { const e = JSON.parse(l.slice(5)); if (e.t === "token") answer += e.v; }
  return { status: 200, answer, ms: Date.now() - t0 };
}
const show = (label, r) => console.log(`\n== ${label}  (${r.ms} ms, http ${r.status})\n${(r.answer ?? r.body).replace(/\s+/g, " ").slice(0, 230)}`);
show("1 first ask (generates)", await ask("What is his tech stack?"));
show("2 identical (exact cache)", await ask("What is his tech stack?"));
show("3 same, different case/punctuation (exact cache)", await ask("what's HIS tech stack"));
show("4 paraphrase (semantic or miss)", await ask("Tell me about his RAG projects."));
show("5 near-paraphrase", await ask("What RAG projects has he built?"));
show("6 confidential name", await ask("Tell me about the Braco Electricals project"));
show("7 playful", await ask("How tall is Abhijit?"));
show("8 off topic", await ask("What is the capital of France?"));
show("9 follow-up (multi-turn, never cached)", await ask("and his education?", [{ role: "user", content: "What is his tech stack?" }, { role: "assistant", content: "He uses Python." }]));
console.log("\nstats:", JSON.stringify(await (await fetch("http://127.0.0.1:3099/api/_stats")).json()));
await new Promise((r) => setTimeout(r, 300));
const logDir = path.join(dir, "logs");
for (const f of readdirSync(logDir)) for (const l of readFileSync(path.join(logDir, f), "utf8").split("\n").filter(Boolean)) {
  const r = JSON.parse(l); console.log(`${r.status.padEnd(20)} ${String(r.latencyMs.total).padStart(5)}ms  cache=${JSON.stringify(r.cache ?? null)?.slice(0, 120)}  Q: ${r.question.slice(0, 50)}`);
}
srv.kill();
process.exit(0);
