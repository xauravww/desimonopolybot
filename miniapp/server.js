// Desi Monopoly — Telegram Mini App Express server (shares Redis engine & AI bots with bot.js)
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import express from "express";
import { fileURLToPath } from "url";
import { EdgeTTS } from "node-edge-tts";

import {
  BOARD,
  COLOR_GROUPS,
  TOKENS,
  STATION_UPGRADES,
  SERVICE_UPGRADES,
  JAIL_FINE,
  formatRupees,
} from "../controllers/Functions/monopoly/board-data.js";
import {
  loadGame,
  saveGame,
  deleteGame,
  createGameState,
  joinGame,
  addAiPlayer,
  startGame,
  rollDice,
  buyProperty,
  declineProperty,
  leaveGame,
  declareBankrupt,
  enforceDebtTimeout,
  payJailFine,
  useJailCard,
  buildHouse,
  sellHouse,
  mortgageProperty,
  unmortgageProperty,
  endTurn,
  getCurrentPlayer,
  getPlayerById,
  getBuildableTiles,
  getMortgageableTiles,
  getSellableHouseTiles,
  getPlayerAssets,
  getNetWorth,
  addChatMessage,
  formatBuildingLevel,
  MAX_BUILD_LEVEL,
  MAX_SPECIAL_UPGRADE,
} from "../controllers/Functions/monopoly/engine.js";
import { logEvent, readTail, logStats, hrNow, msSince } from "../controllers/utils/event-log.js";
import { topPlayers } from "../controllers/utils/leaderboard.js";
import {
  shouldAiPayJail,
  decideAiBuy,
  chooseAiBuilds,
  generateAiQuip,
  replyToChat,
} from "../controllers/Functions/monopoly/ai-player.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");
const ASSETS_DIR = path.resolve(__dirname, "../assets/monopoly");

const activeLocks = new Set();
const ttsCache = new Map(); // key -> Buffer (capped at 60 clips)

const VOICE_MAP = {
  ChachaJi:   { voice: "en-IN-PrabhatNeural", lang: "en-IN", pitch: "-8%", rate: "-4%" },
  StartupBro: { voice: "en-IN-PrabhatNeural", lang: "en-IN", pitch: "+5%", rate: "+10%" },
  AuntyJi:    { voice: "en-IN-NeerjaNeural",  lang: "en-IN", pitch: "+2%", rate: "+2%" },
  JugaadKing: { voice: "en-IN-PrabhatNeural", lang: "en-IN", pitch: "+12%", rate: "+13%" },
  narrator:   { voice: "en-IN-NeerjaNeural",  lang: "en-IN", pitch: "+0%", rate: "+4%" },
};

let ttsQueue = Promise.resolve();
let lastTtsAt = 0;

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchEdgeTts(clean, cfg) {
  const tmp = path.join(os.tmpdir(), `dm-tts-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
  try {
    const tts = new EdgeTTS({
      voice: cfg.voice,
      lang: cfg.lang,
      outputFormat: "audio-24khz-48kbitrate-mono-mp3",
      pitch: cfg.pitch,
      rate: cfg.rate,
      timeout: 8000,
    });
    await tts.ttsPromise(clean, tmp);
    return fs.readFileSync(tmp);
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

async function fetchGoogleTtsBackup(clean) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en-IN&q=${encodeURIComponent(clean)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}`);
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

async function synthesizeTts(text, persona = "narrator") {
  // Normalize currency & shorthand so English neural TTS pronounces naturally
  const clean = String(text || "")
    .replace(/₹\s*([\d,]+)/g, "$1 rupees")
    .replace(/\b(\d+)k\b/gi, "$1 thousand")
    .replace(/,/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  if (!clean) return null;
  const cfg = VOICE_MAP[persona] || VOICE_MAP.narrator;
  const cacheKey = `${persona}:${clean}`;
  if (ttsCache.has(cacheKey)) return ttsCache.get(cacheKey);

  // Serialize requests & space them slightly to avoid Edge TTS 429 burst limits
  const job = ttsQueue.then(async () => {
    if (ttsCache.has(cacheKey)) return ttsCache.get(cacheKey);
    const wait = Math.max(0, 420 - (Date.now() - lastTtsAt));
    if (wait > 0) await sleepMs(wait);

    let buf = null;
    try {
      lastTtsAt = Date.now();
      buf = await fetchEdgeTts(clean, cfg);
    } catch (edgeErr) {
      // Instant seamless fallback to free Google en-IN TTS when Edge rate-limits (429)
      try {
        buf = await fetchGoogleTtsBackup(clean);
      } catch {
        throw edgeErr;
      }
    }

    if (buf && buf.length > 0) {
      if (ttsCache.size >= 80) {
        const oldest = ttsCache.keys().next().value;
        ttsCache.delete(oldest);
      }
      ttsCache.set(cacheKey, buf);
    }
    return buf;
  });

  // Keep queue healthy even if one synthesis fails
  ttsQueue = job.catch(() => null);
  return job;
}

function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const pairs = [];
    for (const [k, v] of [...params.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      pairs.push(`${k}=${v}`);
    }
    const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
    const expected = crypto.createHmac("sha256", secret).update(pairs.join("\n")).digest("hex");
    const ok = crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(expected, "hex"));
    if (!ok) return null;
    const userRaw = params.get("user");
    const user = userRaw ? JSON.parse(userRaw) : null;
    return user ? { id: String(user.id), name: (user.first_name || user.username || "Player").slice(0, 18), verified: true } : null;
  } catch {
    return null;
  }
}

function displayName(req) {
  // Cosmetic only — identity always comes from the verified id / guest id below
  const raw = String(req.headers["x-player-name"] || req.body?.playerName || "").trim().replace(/\s+/g, " ");
  return raw.length >= 2 ? raw.slice(0, 18) : "";
}

function resolveUser(req) {
  const initData = req.headers["x-tg-init-data"] || "";
  const verified = verifyTelegramInitData(initData, (process.env.BOT_TOKEN || "").trim());
  const renamed = displayName(req);
  if (verified) return renamed ? { ...verified, name: renamed } : verified;

  // Allow non-sensitive local/browser demo play using client-provided guest id
  const guestId = String(req.headers["x-player-id"] || req.body?.playerId || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "guest";
  return { id: guestId, name: renamed || "Player", verified: false };
}

function resolveChatId(req) {
  const raw = String(req.query.chat || req.body?.chatId || "demo").trim();
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  return safe || "demo";
}

function buildAnnouncement(game, action, actorName, prevPendingBuy = null, prevWasFinished = false) {
  const actor = actorName === "You" ? "You" : actorName;
  if (game.status === "finished" && !prevWasFinished) {
    const w = game.players.find((p) => p.id === game.winnerId);
    return w ? `${w.name} wins Desi Monopoly!` : null;
  }
  if (action === "start") {
    const first = getCurrentPlayer(game);
    return first ? `Game started! ${first.name} rolls first.` : "Game started!";
  }
  if (action === "roll" || action === "ai_step") {
    const landedTile = game.lastMove ? BOARD[game.lastMove.toPos] : null;
    const parts = [];
    // Use structured per-turn event flags ONLY (never grep stale lastLog lines!)
    if (game.lastPassedGo) parts.push(`${actor} passed Chalo and collected 2000 rupees.`);
    if (game.lastCard) {
      const deckWord = game.lastCard.deck === "kismat" ? "Lucky card" : "Bonus card";
      parts.push(`${actor} drew a ${deckWord}. ${game.lastCard.title}`);
    } else if (game.lastJackpotEvent) {
      parts.push(`${actor} won the Chai Tapri jackpot of ${formatRupees(game.lastJackpotEvent)}!`);
    } else if (game.lastRentEvent && String(game.lastRentEvent.payerId) !== String(game.lastRentEvent.ownerId)) {
      const r = game.lastRentEvent;
      parts.push(`${r.payerName} paid ${formatRupees(r.amount)} rent to ${r.ownerName} on ${r.tileName}.`);
    } else if (game.lastTaxEvent) {
      parts.push(`${actor} paid ${formatRupees(game.lastTaxEvent.amount)} tax on ${game.lastTaxEvent.tileName}.`);
    } else if (game.lastMove && game.lastMove.toPos === 10 && game.lastMove.teleport) {
      parts.push(`${actor} was sent to Thana.`);
    } else if (landedTile && action === "roll") {
      const st = game.properties?.[landedTile.index];
      if (game.pendingBuy === landedTile.index) {
        parts.push(`${actor} landed on ${landedTile.name}. For sale for ${formatRupees(landedTile.price)}.`);
      } else if (st && st.ownerId && String(st.ownerId) === String(game.lastMove?.playerId)) {
        parts.push(`${actor} landed on their own ${landedTile.name}.`);
      } else {
        parts.push(`${actor} landed on ${landedTile.name}.`);
      }
    }
    return parts.length ? parts.join(" ") : null;
  }
  if (action === "buy" && prevPendingBuy !== null) {
    const t = BOARD[prevPendingBuy];
    return t ? `${actor} bought ${t.name} for ${formatRupees(t.price)}.` : null;
  }
  if (action === "skip" && prevPendingBuy !== null) {
    const t = BOARD[prevPendingBuy];
    return t ? `${actor} skipped ${t.name}.` : null;
  }
  if (action === "build") {
    const top = game.lastLog?.[0] || "";
    const upg = top.match(/upgraded\s+(.+?)\s+to\s+([^(]+)/i);
    if (upg) return `${actor} upgraded ${upg[1].trim()} to ${upg[2].trim()}.`;
    const match = top.match(/(?:now has|built)\s+([0-9]+\s+(?:House|Houses|Hotel|Hotels))/i);
    return match ? `${actor} now has ${match[1]}.` : `${actor} upgraded their property.`;
  }
  if (action === "sellhouse") return `${actor} sold a building.`;
  if (action === "mortgage") return `${actor} paused rent for a cash loan.`;
  if (action === "unmortgage") return `${actor} paid back the loan. Rent is active again.`;
  if (action === "declarebankrupt") return `${actor} declared bankruptcy.`;
  if (action === "leave") return `${actor} left the table.`;
  if (action === "jailpay") return `${actor} paid bail and left Thana.`;
  if (action === "jailcard") return `${actor} used a VIP pass and left Thana.`;
  return null;
}

function setAnnouncement(game, text, persona = "narrator") {
  if (!text) return;
  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    text: String(text).slice(0, 160),
    persona,
  };
  game.lastAnnouncement = entry;
  if (!Array.isArray(game.recentAnnouncements)) game.recentAnnouncements = [];
  game.recentAnnouncements.push(entry);
  if (game.recentAnnouncements.length > 4) {
    game.recentAnnouncements = game.recentAnnouncements.slice(-4);
  }
}

function computeBankStats(game) {
  const buyable = BOARD.filter((t) => t.price);
  let sold = 0;
  let houses = 0;
  let hotels = 0;
  let upgrades = 0;
  let paused = 0;
  for (const [idxStr, st] of Object.entries(game.properties || {})) {
    sold += 1;
    if (st.mortgaged) paused += 1;
    const t = BOARD[Number(idxStr)];
    if (t && (t.type === "railroad" || t.type === "utility")) {
      if (st.houses > 0) upgrades += st.houses;
    } else if (st.houses >= 5) {
      hotels += st.houses - 4;
    } else if (st.houses > 0) {
      houses += st.houses;
    }
  }
  const cashInPlay = game.players.reduce((s, p) => s + (p.bankrupt ? 0 : p.cash), 0);
  return {
    bankerName: "AI Banker",
    totalPlaces: buyable.length,
    soldPlaces: sold,
    unsoldPlaces: Math.max(0, buyable.length - sold),
    housesBuilt: houses,
    hotelsBuilt: hotels,
    upgradesBuilt: upgrades,
    pausedPlaces: paused,
    cashInPlay,
    pot: game.pot || 0,
  };
}

function serializeState(game, userId) {
  if (!game) return { exists: false };
  const cur = getCurrentPlayer(game);
  const enrichedPlayers = game.players.map((p) => ({
    ...p,
    propCount: getPlayerAssets(game, p.id).length,
    netWorth: getNetWorth(game, p),
  }));
  const isMyTurn = Boolean(cur && cur.id === userId && game.status === "playing");
  const myOwned = getPlayerAssets(game, userId);
  const nonBuildableOwned = [];
  const maxedOwned = myOwned
    .filter((a) => {
      const cap = a.tile.type === "property" ? MAX_BUILD_LEVEL : MAX_SPECIAL_UPGRADE;
      return (a.houses || 0) >= cap;
    })
    .map((a) => ({
      index: a.index,
      name: a.tile.name,
      icon: a.tile.icon || "",
      label: formatBuildingLevel(a.houses, a.index),
    }));
  return {
    exists: true,
    chatId: game.chatId,
    status: game.status,
    turnNumber: game.turnNumber,
    currentIndex: game.currentIndex,
    currentPlayerId: cur?.id || null,
    isMyTurn,
    pot: game.pot,
    hasRolled: game.hasRolled,
    canRollAgain: game.canRollAgain,
    pendingBuy: game.pendingBuy,
    pendingDebt: (() => {
      const debt = game.pendingDebt;
      if (!debt) return null;
      const debtor = getPlayerById(game, debt.playerId);
      return {
        playerId: debt.playerId,
        playerName: debt.playerName,
        amount: Math.max(0, Math.ceil(-(debtor?.cash || 0))),
        creditorName: debt.creditorName || null,
        deadline: debt.deadline,
        secondsLeft: Math.max(0, Math.ceil((debt.deadline - Date.now()) / 1000)),
        isMine: String(debt.playerId) === String(userId),
      };
    })(),
    lastDice: game.lastDice,
    lastCard: game.lastCard,
    lastMove: game.lastMove,
    lastHighlight: game.lastHighlight,
    lastLog: game.lastLog,
    lastQuip: game.lastQuip || null,
    lastAnnouncement: game.lastAnnouncement || null,
    recentAnnouncements: game.recentAnnouncements || (game.lastAnnouncement ? [game.lastAnnouncement] : []),
    chatMessages: game.chatMessages || [],
    bankStats: computeBankStats(game),
    winnerId: game.winnerId,
    updatedAt: game.updatedAt,
    properties: game.properties,
    players: enrichedPlayers,
    myActions: {
      buildable: getBuildableTiles(game, userId),
      maxedOwned,
      nonBuildableOwned,
      mortgageable: getMortgageableTiles(game, userId).map((m) => ({
        index: m.index,
        name: m.tile.name,
        mortgage: m.tile.mortgage || Math.floor(m.tile.price / 2),
      })),
      sellable: getSellableHouseTiles(game, userId),
      mortgaged: getPlayerAssets(game, userId)
        .filter((a) => a.mortgaged)
        .map((m) => ({
          index: m.index,
          name: m.tile.name,
          redeemCost: Math.ceil((m.tile.mortgage || Math.floor(m.tile.price / 2)) * 1.1),
        })),
    },
  };
}

async function runSingleAiStep(chatKey) {
  const started = hrNow();
  const game = await loadGame(chatKey);
  if (!game || game.status !== "playing") return null;
  const ai = getCurrentPlayer(game);
  if (!ai || !ai.isAi || ai.bankrupt) return null;

  let quip = "";
  if (ai.inJail && !game.hasRolled) {
    const action = shouldAiPayJail(game, ai);
    if (action === "card") useJailCard(game, ai.id);
    else if (action === "pay") payJailFine(game, ai.id);
  }

  const rollRes = rollDice(game, ai.id);
  if (rollRes.ok && game.pendingBuy !== null) {
    const tile = BOARD[game.pendingBuy];
    const decision = await decideAiBuy(game, ai, tile);
    if (decision.buy) buyProperty(game, ai.id);
    else declineProperty(game, ai.id);
    quip = decision.quip;
  }

  if (!game.canRollAgain || ai.bankrupt || ai.inJail) {
    for (const idx of chooseAiBuilds(game, ai)) {
      buildHouse(game, ai.id, idx);
    }
    if (!quip && game.lastLog[0]) {
      quip = await generateAiQuip(game, ai, game.lastLog[0]);
    }
    const cardSnapshot = game.lastCard;
    if (game.status === "playing") endTurn(game, ai.id);
    if (cardSnapshot) game.lastCard = cardSnapshot;
  }

  const prevWasFinished = game.status === "finished";
  game.lastQuip = quip ? { playerId: ai.id, name: ai.name, text: quip, ts: Date.now() } : null;
  const ann = buildAnnouncement(game, "ai_step", ai.name, null, prevWasFinished);
  if (ann) setAnnouncement(game, ann, "narrator");
  await saveGame(game);
  logEvent("ai_step", {
    chatId: chatKey,
    playerId: ai.id,
    player: ai.name,
    ms: msSince(started),
    dice: game.lastDice || null,
    turnedOver: getCurrentPlayer(game)?.id !== ai.id,
    logTop: game.lastLog[0] || "",
  });
  return game;
}

export function createMiniAppExpress() {
  const app = express();
  app.use(express.json({ limit: "256kb" }));
  app.use("/assets", express.static(ASSETS_DIR, { maxAge: "7d" }));
  app.use(express.static(PUBLIC_DIR, { maxAge: 0, etag: true }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "desi-monopoly-miniapp" });
  });

  app.get("/api/tts", async (req, res) => {
    try {
      const text = String(req.query.text || "").trim();
      const persona = String(req.query.persona || "narrator").trim();
      if (!text) return res.status(400).end();
      const buf = await synthesizeTts(text, persona);
      if (!buf || !buf.length) return res.status(502).end();
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      return res.send(buf);
    } catch (err) {
      console.warn("[MiniApp TTS] failed:", err?.message);
      return res.status(502).end();
    }
  });

  app.get("/api/config", (_req, res) => {
    res.json({
      board: BOARD,
      colorGroups: COLOR_GROUPS,
      tokens: TOKENS,
      stationUpgrades: STATION_UPGRADES,
      serviceUpgrades: SERVICE_UPGRADES,
      jailFine: JAIL_FINE,
      botUsername: process.env.BOT_USERNAME || "DesiMonopolyGameBot",
    });
  });

  // Event log viewer. It is open on the server itself, or with LOG_KEY.
  function logKeyOk(req) {
    const key = process.env.LOG_KEY;
    if (key) return String(req.query.key || req.headers["x-log-key"] || "") === key;
    const ip = String(req.ip || req.socket?.remoteAddress || "");
    return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1" || ip === "::ffff:7f00:1";
  }

  app.get("/api/log", (req, res) => {
    if (!logKeyOk(req)) {
      return res.status(403).json({ ok: false, error: "Log is locked. Set LOG_KEY and pass ?key=." });
    }
    res.json({
      ok: true,
      stats: logStats(),
      events: readTail({
        chatId: String(req.query.chat || ""),
        type: String(req.query.type || ""),
        limit: Number(req.query.limit) || 200,
      }),
    });
  });

  // Client-side events (sound plays, drops, animation time) from a phone.
  app.post("/api/clientlog", (req, res) => {
    const chatKey = resolveChatId(req);
    const user = resolveUser(req);
    const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 80) : [];
    let saved = 0;
    for (const e of events) {
      if (!e || typeof e !== "object") continue;
      const { type, ...rest } = e;
      logEvent(`client:${String(type || "event").slice(0, 24)}`, { chatId: chatKey, userId: user.id, ...rest });
      saved += 1;
    }
    res.json({ ok: true, saved });
  });

  // Global Top 50. period=week counts only this ISO week; period=all is
  // all-time. AI bots share one row per bot name and carry an AI badge.
  const lbCache = new Map();
  app.get("/api/leaderboard", async (req, res) => {
    try {
      const period = String(req.query.period || "all") === "week" ? "week" : "all";
      const cached = lbCache.get(period);
      if (cached && Date.now() - cached.at < 20000) {
        return res.json({ ok: true, ...cached.data });
      }
      const data = await topPlayers(period, 50);
      lbCache.set(period, { at: Date.now(), data });
      return res.json({ ok: true, ...data });
    } catch (err) {
      logEvent("leaderboard_error", { where: "api", error: String(err?.message || err) });
      return res.status(500).json({ ok: false, error: "Leaderboard is busy. Try again." });
    }
  });

  app.get("/api/state", async (req, res) => {
    const chatKey = resolveChatId(req);
    const user = resolveUser(req);
    let game = await loadGame(chatKey);
    // A debt nobody answered auto-settles once its grace period is over
    if (game && enforceDebtTimeout(game)) await saveGame(game);
    res.json({ user, state: serializeState(game, user.id) });
  });

  app.post("/api/action", async (req, res) => {
    const chatKey = resolveChatId(req);
    const user = resolveUser(req);
    const action = String(req.body?.action || "");
    const tileIndex = req.body?.tileIndex;
    const started = hrNow();
    const base = { chatId: chatKey, action, userId: user.id, userName: user.name, tile: tileIndex ?? null };

    if (activeLocks.has(chatKey)) {
      logEvent("conflict", { ...base, ms: msSince(started), why: "lock", note: "another action was still running" });
      return res.status(409).json({ ok: false, error: "Move in progress, try again." });
    }
    activeLocks.add(chatKey);
    // One line for every action: what, who, how long, and how it ended.
    res.on("finish", () => {
      logEvent("action", { ...base, status: res.statusCode, ms: msSince(started) });
    });

    try {
      let game = await loadGame(chatKey);
      let result = { ok: true };

      if (action === "create" || (action === "new")) {
        game = createGameState(chatKey, user.id, user.name);
        await saveGame(game);
        return res.json({ ok: true, state: serializeState(game, user.id) });
      }

      if (action === "cancel" || action === "reset") {
        await deleteGame(chatKey);
        return res.json({ ok: true, state: { exists: false } });
      }

      if (action === "ai_step") {
        const updated = await runSingleAiStep(chatKey);
        return res.json({ ok: Boolean(updated), state: serializeState(updated || game, user.id) });
      }

      if (action === "chat") {
        if (!game) return res.status(404).json({ ok: false, error: "No active game." });
        const text = String(req.body?.text || "").trim();
        if (!text) return res.status(400).json({ ok: false, error: "Empty message." });
        addChatMessage(game, user.id, user.name, text, false);
        await saveGame(game);

        // If an AI player is at the table, let them reply naturally in pure English!
        const aiList = game.players.filter((p) => p.isAi && !p.bankrupt);
        if (aiList.length > 0) {
          const responderId = aiList[Math.floor(Math.random() * aiList.length)].id;
          setTimeout(async () => {
            try {
              const latest = await loadGame(chatKey);
              if (!latest) return;
              // Re-read the AI from the fresh state so its cash/name aren't stale
              const liveAi = latest.players.find((p) => String(p.id) === String(responderId));
              if (!liveAi) return;
              const reply = await replyToChat(latest, liveAi, user.name, text);
              addChatMessage(latest, liveAi.id, liveAi.name, reply, true);
              latest.lastQuip = { playerId: liveAi.id, name: liveAi.name, text: reply, ts: Date.now() };
              await saveGame(latest);
            } catch (err) {
              console.warn("[MiniApp Chat AI] reply failed:", err?.message);
            }
          }, 250);
        }

        return res.json({ ok: true, state: serializeState(game, user.id) });
      }

      if (action === "rename") {
        const raw = String(req.body?.name || "").trim().replace(/\s+/g, " ");
        const name = (raw.length >= 2 ? raw.slice(0, 18) : "") || displayName(req);
        if (!name) return res.status(400).json({ ok: false, error: "Name needs at least 2 characters." });
        if (game) {
          const me = game.players.find((p) => String(p.id) === String(user.id) && !p.isAi);
          if (me && me.name !== name) {
            me.name = name;
            game.updatedAt = Date.now();
            await saveGame(game);
          }
        }
        return res.json({ ok: true, user: { ...user, name }, state: serializeState(game, user.id) });
      }

      if (!game) {
        return res.status(404).json({ ok: false, error: "No active game in this chat." });
      }

      // While someone settles a debt only that player's sell / mortgage /
      // bankrupt moves go through; everyone else waits.
      const debt = game.pendingDebt;
      if (debt && !["sellhouse", "mortgage", "declarebankrupt", "chat", "rename", "leave"].includes(action)) {
        const err = String(debt.playerId) === String(user.id)
          ? "Settle your debt first: sell a building, pause rent or declare bankruptcy."
          : `Waiting for ${debt.playerName} to settle a debt.`;
        return res.status(409).json({ ok: false, error: err, state: serializeState(game, user.id) });
      }

      const prevPendingBuy = game.pendingBuy;
      const prevWasFinished = game.status === "finished";

      switch (action) {
        case "declarebankrupt":
          result = declareBankrupt(game, user.id);
          break;
        case "join":
          result = joinGame(game, user.id, user.name);
          break;
        case "leave":
          result = leaveGame(game, user.id);
          break;
        case "addai":
          result = addAiPlayer(game);
          break;
        case "start":
          result = startGame(game);
          break;
        case "roll":
          result = rollDice(game, user.id);
          game.lastQuip = null;
          break;
        case "buy":
          result = buyProperty(game, user.id);
          break;
        case "skip":
          result = declineProperty(game, user.id);
          break;
        case "jailpay":
          result = payJailFine(game, user.id);
          break;
        case "jailcard":
          result = useJailCard(game, user.id);
          break;
        case "build":
          result = buildHouse(game, user.id, tileIndex);
          break;
        case "sellhouse":
          result = sellHouse(game, user.id, tileIndex);
          break;
        case "mortgage":
          result = mortgageProperty(game, user.id, tileIndex);
          break;
        case "unmortgage":
          result = unmortgageProperty(game, user.id, tileIndex);
          break;
        case "end":
          result = endTurn(game, user.id);
          break;
        default:
          return res.status(400).json({ ok: false, error: `Unknown action: ${action}` });
      }

      if (!result.ok) {
        return res.status(400).json({ ok: false, error: result.error, state: serializeState(game, user.id) });
      }

      // Last seat in the lobby gone? Drop the empty room entirely.
      if (action === "leave" && game.players.length === 0) {
        await deleteGame(chatKey);
        return res.json({ ok: true, result, state: { exists: false } });
      }

      const ann = buildAnnouncement(game, action, user.name, prevPendingBuy, prevWasFinished);
      if (ann) setAnnouncement(game, ann, "narrator");

      await saveGame(game);
      return res.json({ ok: true, result, state: serializeState(game, user.id) });
    } catch (err) {
      console.error("[MiniApp] Action error:", err);
      logEvent("error", { chatId: chatKey, action, userId: user.id, ms: msSince(started), error: String(err?.message || err) });
      return res.status(500).json({ ok: false, error: "Server error." });
    } finally {
      activeLocks.delete(chatKey);
    }
  });

  app.get("*", (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  });

  return app;
}

export function startMiniAppServer(port = Number(process.env.MINIAPP_PORT) || 3025) {
  const app = createMiniAppExpress();
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`[DesiMonopoly MiniApp] Serving on http://127.0.0.1:${port}`);
  });
  return server;
}
