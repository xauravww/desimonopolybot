// Append-only event log for Desi Monopoly.
// One JSON line per event, with a millisecond timestamp, so we can measure
// how fast or slow a move was and find two events that fight each other.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = process.env.LOG_DIR || path.resolve(__dirname, "../../logs");
const KEEP_LINES = Number(process.env.LOG_KEEP_LINES) || 600;
const DAY_FILE_MAX = 20 * 1024 * 1024; // 20 MB per day, then we stop writing

const tail = [];
let stream = null;
let streamDay = "";
let dayBytes = 0;
let seq = 0;
let writeErrors = 0;

function dayOf(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}

function openStream(day) {
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch {}
  const file = path.join(LOG_DIR, `events-${day}.jsonl`);
  let size = 0;
  try { size = fs.statSync(file).size; } catch {}
  dayBytes = size;
  streamDay = day;
  stream = fs.createWriteStream(file, { flags: "a" });
  stream.on("error", (err) => {
    writeErrors += 1;
    if (writeErrors < 3) console.warn("[event-log] write failed:", err?.message);
    stream = null;
  });
}

// Main entry. type is a short word: move, money, action, ai_step, save, log.
export function logEvent(type, data = {}) {
  const ts = Date.now();
  const entry = { ts, time: new Date(ts).toISOString(), seq: (seq += 1), type, ...data };
  tail.push(entry);
  if (tail.length > KEEP_LINES) tail.shift();

  try {
    const day = dayOf(ts);
    if (!stream || streamDay !== day) openStream(day);
    if (stream && dayBytes < DAY_FILE_MAX) {
      const line = `${JSON.stringify(entry)}\n`;
      dayBytes += Buffer.byteLength(line);
      stream.write(line);
    }
  } catch (err) {
    writeErrors += 1;
    if (writeErrors < 3) console.warn("[event-log] skipped:", err?.message);
  }
  return entry;
}

// Read the recent events kept in memory. Newest first.
export function readTail({ chatId = "", type = "", limit = 200 } = {}) {
  const max = Math.max(1, Math.min(Number(limit) || 200, KEEP_LINES));
  const out = [];
  for (let i = tail.length - 1; i >= 0 && out.length < max; i -= 1) {
    const e = tail[i];
    if (chatId && String(e.chatId || "") !== String(chatId)) continue;
    if (type && !String(e.type).startsWith(type)) continue;
    out.push(e);
  }
  return out;
}

export function logStats() {
  return { dir: LOG_DIR, day: streamDay || dayOf(Date.now()), kept: tail.length, writeErrors };
}

// Small helpers to time a block of code.
export function hrNow() {
  return process.hrtime.bigint();
}

export function msSince(startHr) {
  return Math.round(Number(process.hrtime.bigint() - startHr) / 1e5) / 10;
}
