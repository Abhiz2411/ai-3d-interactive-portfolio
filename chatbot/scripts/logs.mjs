// Read chat traces.
//   node scripts/logs.mjs                  last 20 questions with answers
//   node scripts/logs.mjs --limit 100      more of them
//   node scripts/logs.mjs --days 30        look further back (default 7)
//   node scripts/logs.mjs --search rag     only entries mentioning "rag"
//   node scripts/logs.mjs --id 1a2b3c4d    full trace (prompt, chunks, tokens)
//   node scripts/logs.mjs --stats          counts per day and status
//   node scripts/logs.mjs --json           raw JSON lines (for export)
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { LOG_DIR, istDay } from "../server/trace.js";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

const id = value("id");
const days = id ? 3650 : Number(value("days", 7));
const since = istDay(new Date(Date.now() - (days - 1) * 86_400_000));

let rows = [];
try {
  for (const f of readdirSync(LOG_DIR).sort()) {
    const m = f.match(/^chat-(\d{4}-\d{2}-\d{2})\.jsonl$/);
    if (!m || m[1] < since) continue;
    for (const line of readFileSync(path.join(LOG_DIR, f), "utf8").split("\n")) {
      try {
        if (line) rows.push(JSON.parse(line));
      } catch {
        /* half-written line */
      }
    }
  }
} catch {
  /* no log directory yet */
}

// Visitor text is untrusted: strip control characters so it cannot drive the terminal.
const clean = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
const when = (iso) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });

const search = value("search")?.toLowerCase();
if (search) rows = rows.filter((r) => `${r.question} ${r.answer}`.toLowerCase().includes(search));

if (id) {
  const row = rows.find((r) => r.id.startsWith(id));
  console.log(row ? clean(JSON.stringify(row, null, 2)) : "No trace with that id.");
} else if (flag("json")) {
  for (const r of rows) console.log(JSON.stringify(r));
} else if (flag("stats")) {
  const t = {};
  for (const r of rows) {
    const d = istDay(new Date(r.timestamp));
    t[d] ??= { requests: 0, visitors: new Set() };
    t[d].requests++;
    t[d].visitors.add(r.visitor);
    t[d][r.status] = (t[d][r.status] || 0) + 1;
  }
  for (const [d, { visitors, ...c }] of Object.entries(t)) console.log(d, { ...c, visitors: visitors.size });
  if (!rows.length) console.log("No chats logged yet.");
} else {
  const shown = rows.slice(-Number(value("limit", 20)));
  for (const r of shown) {
    console.log(`\n${when(r.timestamp)}  ${r.status}  visitor ${r.visitor}  id ${r.id.slice(0, 8)}  ${r.latencyMs.total} ms`);
    console.log(`Q: ${clean(r.question)}`);
    if (r.answer) console.log(`A: ${clean(r.answer)}`);
    if (r.error) console.log(`Error: ${clean(r.error)}`);
  }
  console.log(`\n${shown.length} of ${rows.length} entries (last ${days} days).`);
}
