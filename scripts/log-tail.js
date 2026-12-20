// Print the Desi Monopoly event log.
// Usage:
//   npm run logs                      -> last 100 lines of today
//   npm run logs -- --type money      -> only money in / money out
//   npm run logs -- --chat ROOM --ms  -> also show the gap since the line before
//   npm run logs -- --day 2026-12-20  -> another day
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = process.env.LOG_DIR || path.resolve(__dirname, "../logs");

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "true";
}

const day = arg("day", new Date().toISOString().slice(0, 10));
const type = arg("type", "");
const chat = arg("chat", "");
const limit = Number(arg("limit", "100")) || 100;
const showMs = process.argv.includes("--ms");

const file = path.join(LOG_DIR, `events-${day}.jsonl`);
if (!fs.existsSync(file)) {
  console.log(`No log for ${day} at ${file}`);
  process.exit(1);
}

const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
const rows = [];
for (const line of lines) {
  let e;
  try { e = JSON.parse(line); } catch { continue; }
  if (type && !String(e.type).startsWith(type)) continue;
  if (chat && String(e.chatId || "") !== chat) continue;
  rows.push(e);
}

const tail = rows.slice(-limit);
if (!tail.length) {
  console.log("No lines match that filter.");
  process.exit(0);
}

function detail(e) {
  const skip = new Set(["ts", "time", "seq", "type", "chatId"]);
  const parts = [];
  for (const [k, v] of Object.entries(e)) {
    if (skip.has(k)) continue;
    if (v === null || v === undefined || v === "") continue;
    parts.push(`${k}=${typeof v === "object" ? JSON.stringify(v) : v}`);
  }
  return parts.join(" ");
}

let prevTs = 0;
for (const e of tail) {
  const time = new Date(e.ts).toISOString().slice(11, 23);
  const gap = showMs && prevTs ? `+${String(e.ts - prevTs).padStart(5)}ms ` : "";
  prevTs = e.ts;
  console.log(`${time} ${gap}${String(e.type).padEnd(22)} ${detail(e)}`);
}
console.log(`\n${tail.length} shown of ${rows.length} lines for ${day}. File: ${file}`);
