// Desi Monopoly — Redis-backed game engine (with in-memory fallback for tests)
import {
  BOARD,
  COLOR_GROUPS,
  RAILROADS,
  UTILITIES,
  STATION_UPGRADES,
  SERVICE_UPGRADES,
  KISMAT_CARDS,
  CHANDA_CARDS,
  TOKENS,
  AI_PERSONAS,
  STARTING_CASH,
  GO_SALARY,
  JAIL_INDEX,
  GO_TO_JAIL_INDEX,
  FREE_PARKING_INDEX,
  JAIL_FINE,
  MAX_PLAYERS,
  MAX_HOUSES,
  formatRupees,
} from "./board-data.js";
import { logEvent, hrNow, msSince } from "../../utils/event-log.js";
import { recordGameResult } from "../../utils/leaderboard.js";

export const MAX_BUILD_LEVEL = 8; // Color places: 1-4 = Houses, 5-8 = 1-4 Hotels
export const MAX_SPECIAL_UPGRADE = 4; // Stations & Services: 1-4 upgrades

export function getUpgradeTier(tileIndex, targetLevel) {
  const tile = BOARD[tileIndex];
  if (!tile) return null;
  if (tile.type === "railroad") return STATION_UPGRADES[targetLevel - 1] || null;
  if (tile.type === "utility") return (SERVICE_UPGRADES[tileIndex] || SERVICE_UPGRADES[12])[targetLevel - 1] || null;
  return null;
}

export function formatBuildingLevel(level, tileIndex = null) {
  const lvl = Number(level) || 0;
  if (lvl <= 0) return "No upgrades";
  const tile = tileIndex !== null ? BOARD[tileIndex] : null;
  if (tile && (tile.type === "railroad" || tile.type === "utility")) {
    const tier = getUpgradeTier(tileIndex, lvl);
    return tier ? `${tier.name} (${lvl}/4)` : `Upgrade ${lvl}/4`;
  }
  if (lvl <= 4) return `${lvl} ${lvl === 1 ? "House" : "Houses"}`;
  const hotels = lvl - 4;
  return `${hotels} ${hotels === 1 ? "Hotel" : "Hotels"}`;
}

const GAME_TTL_SECONDS = 60 * 60 * 24 * 3; // 3 days
const memoryStore = new Map();

function keyFor(chatId) {
  return `desimonopoly:game:${chatId}`;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function rollDie() {
  return 1 + Math.floor(Math.random() * 6);
}

// Lazy Redis lookup so unit tests don't require live Redis connection
let redisModPromise = null;
async function getRedis() {
  if (process.env.MONOPOLY_MEMORY_ONLY === "1") return null;
  if (!redisModPromise) {
    redisModPromise = import("../../utils/redis.js")
      .then((m) => m.redisClient)
      .catch(() => null);
  }
  const client = await redisModPromise;
  if (client && client.isOpen) return client;
  return null;
}

export async function loadGame(chatId) {
  const k = keyFor(chatId);
  const r = await getRedis();
  if (r) {
    try {
      const raw = await r.get(k);
      return raw ? JSON.parse(raw) : null;
    } catch {
      // fall through
    }
  }
  return memoryStore.has(k) ? JSON.parse(memoryStore.get(k)) : null;
}

export async function saveGame(game) {
  const k = keyFor(game.chatId);
  game.updatedAt = Date.now();
  // A finished match goes to the global leaderboard once. The flag is saved
  // with the game, so a poll or a repeat save never counts the same win again.
  if (game.status === "finished" && !game.resultRecorded) {
    game.resultRecorded = true;
    try {
      await recordGameResult({
        players: game.players.map((p) => ({
          id: p.id,
          name: p.name,
          isAi: Boolean(p.isAi),
          netWorth: getNetWorth(game, p),
          winner: Boolean(game.winnerId) && String(p.id) === String(game.winnerId),
        })),
      });
    } catch (err) {
      logEvent("leaderboard_error", { chatId: game.chatId, error: String(err?.message || err) });
    }
  }
  const raw = JSON.stringify(game);
  const start = hrNow();
  const r = await getRedis();
  if (r) {
    try {
      await r.set(k, raw, { EX: GAME_TTL_SECONDS });
      logEvent("save", { chatId: game.chatId, store: "redis", ms: msSince(start), bytes: raw.length });
      return game;
    } catch {
      // fall through
    }
  }
  memoryStore.set(k, raw);
  logEvent("save", { chatId: game.chatId, store: "memory", ms: msSince(start), bytes: raw.length });
  return game;
}

export async function deleteGame(chatId) {
  const k = keyFor(chatId);
  const r = await getRedis();
  if (r) {
    try { await r.del(k); } catch {}
  }
  memoryStore.delete(k);
}

export function createGameState(chatId, creatorId, creatorName) {
  const token = TOKENS[0];
  return {
    chatId: String(chatId),
    status: "lobby", // lobby | playing | finished
    turnNumber: 1,
    currentIndex: 0,
    pot: 0,
    doublesCount: 0,
    hasRolled: false,
    canRollAgain: false,
    pendingBuy: null, // tile index waiting for Buy/Skip
    pendingDebt: null, // a shortfall the player must settle before play continues
    pendingTrade: null, // { id, fromId, toId, giveCash, getCash, giveProp, getProp }
    lastDice: null, // [d1, d2]
    lastCard: null, // { deck: 'kismat'|'chanda', title, text, playerId }
    lastMove: null, // { playerId, fromPos, toPos, teleport }
    lastRentEvent: null,
    lastTaxEvent: null,
    lastJackpotEvent: false,
    lastPassedGo: false,
    lastHighlight: 0,
    lastLog: [`🎲 ${creatorName} opened a Desi Monopoly lobby! Join now or add an AI bot.`],
    chatMessages: [],
    winnerId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    kismatDeck: shuffle(KISMAT_CARDS.map((c) => c.id)),
    chandaDeck: shuffle(CHANDA_CARDS.map((c) => c.id)),
    // tileIndex -> { ownerId, houses (0-4, 5=hotel), mortgaged }
    properties: {},
    players: [
      {
        id: String(creatorId),
        name: creatorName.slice(0, 18),
        isAi: false,
        persona: null,
        tokenId: token.id,
        cash: STARTING_CASH,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        jailCards: 0,
        bankrupt: false,
      },
    ],
  };
}

export function getToken(tokenId) {
  return TOKENS.find((t) => t.id === tokenId) || TOKENS[0];
}

export function getCurrentPlayer(game) {
  return game.players[game.currentIndex] || null;
}

export function getPlayerById(game, playerId) {
  return game.players.find((p) => p.id === String(playerId)) || null;
}

export function activePlayers(game) {
  return game.players.filter((p) => !p.bankrupt);
}

export function addLog(game, msg) {
  game.lastLog.unshift(msg);
  if (game.lastLog.length > 8) game.lastLog.length = 8;
  // Same line also goes to the event log, so every event has a timestamp.
  logEvent("log", { chatId: game.chatId, turn: game.turnNumber, msg: String(msg).slice(0, 200) });
}

// One place to record every rupee that moves, with the reason and the
// cash left after the move.
function noteMoney(game, player, delta, reason, extra = {}) {
  logEvent("money", {
    chatId: game.chatId,
    reason,
    playerId: player?.id || null,
    player: player?.name || null,
    delta: Math.round(Number(delta) || 0),
    cash: player ? Math.round(player.cash) : null,
    pot: Math.round(game.pot || 0),
    ...extra,
  });
}

function whoseTurn(name) {
  if (name === "You") return "Your turn!";
  return `${name}'s turn!`;
}

export function joinGame(game, userId, userName) {
  if (game.status !== "lobby") return { ok: false, error: "Game already started." };
  if (getPlayerById(game, userId)) return { ok: false, error: "You're already in the lobby." };
  if (game.players.length >= MAX_PLAYERS) return { ok: false, error: `Lobby full (${MAX_PLAYERS} max).` };
  const token = TOKENS[game.players.length % TOKENS.length];
  game.players.push({
    id: String(userId),
    name: (userName || "Player").slice(0, 18),
    isAi: false,
    persona: null,
    tokenId: token.id,
    cash: STARTING_CASH,
    pos: 0,
    inJail: false,
    jailTurns: 0,
    jailCards: 0,
    bankrupt: false,
  });
  addLog(game, `${token.emoji} ${userName} joined the table!`);
  return { ok: true };
}

export function addAiPlayer(game) {
  if (game.status !== "lobby") return { ok: false, error: "Game already started." };
  if (game.players.length >= MAX_PLAYERS) return { ok: false, error: `Lobby full (${MAX_PLAYERS} max).` };
  const usedNames = new Set(game.players.map((p) => p.name));
  const persona = AI_PERSONAS.find((p) => !usedNames.has(p.name)) || AI_PERSONAS[game.players.length % AI_PERSONAS.length];
  const token = TOKENS[game.players.length % TOKENS.length];
  const aiId = `ai_${Date.now().toString(36)}_${game.players.length}`;
  game.players.push({
    id: aiId,
    name: persona.name,
    isAi: true,
    persona: persona.style,
    tokenId: token.id,
    cash: STARTING_CASH,
    pos: 0,
    inJail: false,
    jailTurns: 0,
    jailCards: 0,
    bankrupt: false,
  });
  addLog(game, `🤖 ${persona.name} (${token.label}) pulled up a chair!`);
  return { ok: true, aiName: persona.name };
}

export function startGame(game) {
  if (game.status !== "lobby") return { ok: false, error: "Already started." };
  if (game.players.length < 2) return { ok: false, error: "Need at least 2 players (or add an AI bot!)." };
  game.status = "playing";
  game.currentIndex = 0;
  game.hasRolled = false;
  game.canRollAgain = false;
  game.pendingBuy = null;
  game.lastHighlight = 0;
  addLog(game, `🚀 Game ON! ${game.players[0].name} rolls first.`);
  return { ok: true };
}

export function ownsFullGroup(game, playerId, groupKey) {
  const grp = COLOR_GROUPS[groupKey];
  if (!grp) return false;
  return grp.members.every((idx) => {
    const st = game.properties[idx];
    return st && st.ownerId === playerId && !st.mortgaged;
  });
}

export function groupHasHouses(game, groupKey) {
  const grp = COLOR_GROUPS[groupKey];
  if (!grp) return false;
  return grp.members.some((idx) => (game.properties[idx]?.houses || 0) > 0);
}

export function calculateRent(game, tileIndex, diceSum = 7) {
  const tile = BOARD[tileIndex];
  const st = game.properties[tileIndex];
  if (!tile || !st || st.mortgaged) return 0;

  if (tile.type === "property") {
    const level = st.houses || 0;
    if (level >= 5) {
      const extraHotels = level - 5;
      return tile.rent[5] + extraHotels * Math.round(tile.rent[5] * 0.4);
    }
    if (level > 0) return tile.rent[level];
    const base = tile.rent[0];
    return ownsFullGroup(game, st.ownerId, tile.group) ? base * 2 : base;
  }

  if (tile.type === "railroad") {
    const count = RAILROADS.filter((idx) => game.properties[idx]?.ownerId === st.ownerId && !game.properties[idx]?.mortgaged).length;
    const base = 250 * Math.pow(2, Math.max(0, count - 1)); // 250, 500, 1000, 2000
    const tier = st.houses > 0 ? getUpgradeTier(tileIndex, Math.min(st.houses, MAX_SPECIAL_UPGRADE)) : null;
    return base + (tier?.rentBonus || 0);
  }

  if (tile.type === "utility") {
    const count = UTILITIES.filter((idx) => game.properties[idx]?.ownerId === st.ownerId && !game.properties[idx]?.mortgaged).length;
    const baseMult = count >= 2 ? 100 : 40;
    const tier = st.houses > 0 ? getUpgradeTier(tileIndex, Math.min(st.houses, MAX_SPECIAL_UPGRADE)) : null;
    return diceSum * (baseMult + (tier?.multBonus || 0));
  }

  return 0;
}

export function getPlayerAssets(game, playerId) {
  const props = [];
  for (const [idxStr, st] of Object.entries(game.properties)) {
    if (st.ownerId === playerId) props.push({ index: Number(idxStr), ...st, tile: BOARD[Number(idxStr)] });
  }
  return props.sort((a, b) => a.index - b.index);
}

export function getNetWorth(game, player) {
  let worth = player.cash;
  for (const p of getPlayerAssets(game, player.id)) {
    if (p.mortgaged) {
      worth += p.tile.mortgage || Math.floor(p.tile.price / 2);
    } else {
      worth += p.tile.price;
      if (p.houses && p.tile.group) {
        worth += p.houses * COLOR_GROUPS[p.tile.group].houseCost;
      } else if (p.houses && (p.tile.type === "railroad" || p.tile.type === "utility")) {
        for (let lv = 1; lv <= Math.min(p.houses, MAX_SPECIAL_UPGRADE); lv++) {
          worth += getUpgradeTier(p.index, lv)?.cost || 0;
        }
      }
    }
  }
  return worth;
}

export function addChatMessage(game, senderId, senderName, text, isAi = false) {
  const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (!clean) return null;
  if (!Array.isArray(game.chatMessages)) game.chatMessages = [];
  const msg = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    senderId: String(senderId),
    name: String(senderName || "Player").slice(0, 18),
    text: clean,
    isAi: Boolean(isAi),
    ts: Date.now(),
  };
  game.chatMessages.push(msg);
  if (game.chatMessages.length > 30) {
    game.chatMessages = game.chatMessages.slice(-30);
  }
  return msg;
}

export function getBuildableTiles(game, playerId) {
  const out = [];
  const player = getPlayerById(game, playerId);
  const current = getCurrentPlayer(game);
  if (!player || player.bankrupt) return out;
  // Indian "Business" house rule: only build/upgrade on the owned place you are currently standing on after rolling
  if (!current || String(current.id) !== String(playerId) || !game.hasRolled) return out;
  const st = game.properties?.[player.pos];
  const tile = BOARD[player.pos];
  if (!st || !tile || String(st.ownerId) !== String(playerId) || st.mortgaged) return out;

  const lvl = st.houses || 0;
  if (tile.type === "property" && tile.group) {
    const grp = COLOR_GROUPS[tile.group];
    if (lvl < MAX_BUILD_LEVEL && player.cash >= grp.houseCost) {
      const nextLvl = lvl + 1;
      out.push({
        index: tile.index,
        name: tile.name,
        icon: tile.icon || "",
        group: tile.group,
        color: grp.hex,
        cost: grp.houseCost,
        houses: lvl,
        kind: "property",
        currentLabel: formatBuildingLevel(lvl, tile.index),
        nextLabel: nextLvl <= 4 ? `House #${nextLvl}` : `Hotel #${nextLvl - 4}`,
      });
    }
  } else if (tile.type === "railroad" || tile.type === "utility") {
    if (lvl < MAX_SPECIAL_UPGRADE) {
      const tier = getUpgradeTier(tile.index, lvl + 1);
      if (tier && player.cash >= tier.cost) {
        out.push({
          index: tile.index,
          name: tile.name,
          icon: tile.icon || "",
          group: null,
          color: tile.type === "railroad" ? "#334155" : "#1d4ed8",
          cost: tier.cost,
          houses: lvl,
          kind: tile.type,
          currentLabel: formatBuildingLevel(lvl, tile.index),
          nextLabel: tier.name,
        });
      }
    }
  }
  return out;
}

export function getMortgageableTiles(game, playerId) {
  return getPlayerAssets(game, playerId).filter((p) => {
    if (p.mortgaged) return false;
    if (p.tile.group && groupHasHouses(game, p.tile.group)) return false;
    return true;
  });
}

export function getSellableHouseTiles(game, playerId) {
  const out = [];
  for (const p of getPlayerAssets(game, playerId)) {
    if (!p.houses || p.houses <= 0) continue;
    if (p.tile.type === "property" && p.tile.group) {
      out.push({
        index: p.index,
        name: p.tile.name,
        refund: Math.floor(COLOR_GROUPS[p.tile.group].houseCost / 2),
        houses: p.houses,
        label: formatBuildingLevel(p.houses, p.index),
      });
    } else if (p.tile.type === "railroad" || p.tile.type === "utility") {
      const tier = getUpgradeTier(p.index, p.houses);
      if (tier) {
        out.push({
          index: p.index,
          name: p.tile.name,
          refund: Math.floor(tier.cost / 2),
          houses: p.houses,
          label: tier.name,
        });
      }
    }
  }
  return out;
}

function sendToJail(game, player) {
  const fromPos = player.pos;
  player.pos = JAIL_INDEX;
  player.inJail = true;
  player.jailTurns = 0;
  game.doublesCount = 0;
  game.canRollAgain = false;
  game.pendingBuy = null;
  game.lastHighlight = JAIL_INDEX;
  game.lastMove = { playerId: player.id, fromPos, toPos: JAIL_INDEX, teleport: true };
  logEvent("move", { chatId: game.chatId, turn: game.turnNumber, playerId: player.id, player: player.name, from: fromPos, to: JAIL_INDEX, kind: "jail" });
  addLog(game, `🚓 ${player.name} landed in THANA!`);
}

function checkWinner(game) {
  const alive = activePlayers(game);
  if (alive.length === 1) {
    game.status = "finished";
    game.winnerId = alive[0].id;
    addLog(game, `🏆 ${alive[0].name} WINS Desi Monopoly with ${formatRupees(getNetWorth(game, alive[0]))} net worth!`);
  } else if (alive.length === 0 && game.status === "playing") {
    game.status = "finished";
    game.winnerId = null;
    addLog(game, "🏁 Everyone left the table — no winner this time.");
  }
}

export const DEBT_GRACE_MS = 60000; // how long a player may pick what to sell

function chargePlayer(game, payer, amount, receiver = null, toPot = false, reason = "charge") {
  // Absolute guard: a player can never pay rent to themselves
  if (receiver && String(receiver.id) === String(payer.id)) {
    logEvent("money_skip", { chatId: game.chatId, reason, player: payer.name, amount });
    return;
  }
  payer.cash -= amount;
  if (receiver) {
    receiver.cash += amount;
  } else if (toPot) {
    game.pot += amount;
  }
  noteMoney(game, payer, -amount, reason, { to: receiver ? receiver.name : toPot ? "pot" : "bank" });
  if (receiver) noteMoney(game, receiver, amount, `${reason}:in`, { from: payer.name });
  if (payer.cash < 0) handleShortfall(game, payer, receiver, toPot);
}

function ownedAssets(game, player) {
  const sellable = getSellableHouseTiles(game, player.id);
  const mortgageable = getMortgageableTiles(game, player.id);
  return sellable.length > 0 || mortgageable.length > 0;
}

// Cash is negative after a payment. Humans decide what to sell, AI bots
// liquidate on their own, and a player with nothing left goes bankrupt.
function handleShortfall(game, payer, receiver, toPot) {
  if (payer.isAi) {
    autoRescueCash(game, payer);
    if (payer.cash < 0) settleBankruptcy(game, payer, receiver);
    return;
  }
  if (!ownedAssets(game, payer)) {
    settleBankruptcy(game, payer, receiver);
    return;
  }
  const need = Math.ceil(-payer.cash);
  game.pendingDebt = {
    playerId: payer.id,
    playerName: payer.name,
    amount: need,
    creditorId: receiver ? receiver.id : null,
    creditorName: receiver ? receiver.name : null,
    toPot: Boolean(toPot),
    deadline: Date.now() + DEBT_GRACE_MS,
  };
  addLog(game, `🧾 ${payer.name} is short by ${formatRupees(need)}. Sell a building or pause rent to pay it.`);
}

function settleBankruptcy(game, payer, receiver) {
  payer.bankrupt = true;
  const leftover = Math.max(0, payer.cash);
  for (const [idxStr, st] of Object.entries(game.properties)) {
    if (st.ownerId === payer.id) {
      if (receiver) {
        st.ownerId = receiver.id;
        st.houses = 0;
      } else {
        delete game.properties[idxStr];
      }
    }
  }
  if (receiver && payer.cash < 0) {
    // receiver only keeps what payer actually had
    receiver.cash = Math.max(0, receiver.cash + payer.cash);
  }
  noteMoney(game, payer, -leftover, "bankrupt:settle");
  payer.cash = 0;
  if (game.pendingDebt && String(game.pendingDebt.playerId) === String(payer.id)) game.pendingDebt = null;
  addLog(game, `💸 ${payer.name} went BANKRUPT${receiver ? ` to ${receiver.name}` : ""}! (${formatRupees(leftover)} settled)`);
  checkWinner(game);
}

// Paying by selling brings cash back to zero or more — then play resumes.
function clearDebtIfPaid(game) {
  const debt = game.pendingDebt;
  if (!debt) return;
  const payer = getPlayerById(game, debt.playerId);
  if (!payer) {
    game.pendingDebt = null;
    return;
  }
  if (payer.cash >= 0) {
    game.pendingDebt = null;
    addLog(game, `✅ ${payer.name} settled the debt. Play continues.`);
  } else if (!ownedAssets(game, payer)) {
    // Nothing left to sell — the debt ends in bankruptcy
    const receiver = debt.creditorId ? getPlayerById(game, debt.creditorId) : null;
    game.pendingDebt = null;
    settleBankruptcy(game, payer, receiver);
  }
}

function debtBlock(game, playerId) {
  const debt = game.pendingDebt;
  if (!debt) return null;
  if (String(debt.playerId) === String(playerId)) {
    return { ok: false, error: "Settle your debt first: sell a building, pause rent or declare bankruptcy." };
  }
  return { ok: false, error: `Waiting for ${debt.playerName} to settle a debt.` };
}

export function declareBankrupt(game, playerId) {
  const debt = game.pendingDebt;
  if (!debt) return { ok: false, error: "You have no debt to settle." };
  if (String(debt.playerId) !== String(playerId)) return { ok: false, error: "Only the player in debt can do that." };
  const payer = getPlayerById(game, debt.playerId);
  if (!payer) return { ok: false, error: "Player not found." };
  const receiver = debt.creditorId ? getPlayerById(game, debt.creditorId) : null;
  game.pendingDebt = null;
  settleBankruptcy(game, payer, receiver);
  return { ok: true };
}

// Grace period over: the bank settles the debt automatically.
export function enforceDebtTimeout(game) {
  const debt = game && game.pendingDebt;
  if (!debt || Date.now() < debt.deadline) return false;
  const payer = getPlayerById(game, debt.playerId);
  if (!payer) {
    game.pendingDebt = null;
    return true;
  }
  const receiver = debt.creditorId ? getPlayerById(game, debt.creditorId) : null;
  autoRescueCash(game, payer);
  if (payer.cash < 0) {
    game.pendingDebt = null;
    settleBankruptcy(game, payer, receiver);
  } else {
    game.pendingDebt = null;
    addLog(game, `⏳ ${payer.name} ran out of time. The bank sold assets to cover the debt.`);
  }
  return true;
}

function autoRescueCash(game, player) {
  // Sell houses first, then mortgage properties automatically to stay alive
  while (player.cash < 0) {
    const sellable = getSellableHouseTiles(game, player.id);
    if (sellable.length > 0) {
      const target = sellable[0];
      game.properties[target.index].houses -= 1;
      player.cash += target.refund;
      noteMoney(game, player, target.refund, "auto:sellHouse", { tile: target.name });
      addLog(game, `🔨 Auto-sold house on ${target.name} (+${formatRupees(target.refund)})`);
      continue;
    }
    const mort = getMortgageableTiles(game, player.id);
    if (mort.length > 0) {
      const target = mort[0];
      const val = target.tile.mortgage || Math.floor(target.tile.price / 2);
      game.properties[target.index].mortgaged = true;
      player.cash += val;
      noteMoney(game, player, val, "auto:mortgage", { tile: target.name });
      addLog(game, `💸 Auto-paused ${target.name} for cash loan (+${formatRupees(val)})`);
      continue;
    }
    break;
  }
}

function drawCard(game, deckType) {
  const isKismat = deckType === "kismat";
  const deckKey = isKismat ? "kismatDeck" : "chandaDeck";
  const pool = isKismat ? KISMAT_CARDS : CHANDA_CARDS;
  if (!game[deckKey] || game[deckKey].length === 0) {
    game[deckKey] = shuffle(pool.map((c) => c.id));
  }
  const id = game[deckKey].shift();
  game[deckKey].push(id);
  return pool.find((c) => c.id === id) || pool[0];
}

function movePlayerTo(game, player, target, collectGo = true) {
  const fromPos = player.pos;
  const passedGo = collectGo && target < player.pos;
  player.pos = target;
  game.lastHighlight = target;
  game.lastMove = { playerId: player.id, fromPos, toPos: target, teleport: false };
  logEvent("move", { chatId: game.chatId, turn: game.turnNumber, playerId: player.id, player: player.name, from: fromPos, to: target, kind: "card" });
  if (passedGo) {
    player.cash += GO_SALARY;
    game.lastPassedGo = true;
    noteMoney(game, player, GO_SALARY, "go:passed");
    addLog(game, `🟢 ${player.name} passed CHALO (+${formatRupees(GO_SALARY)})!`);
  }
}

function resolveLanding(game, player, diceSum, allowRecursive = true) {
  const tile = BOARD[player.pos];
  game.lastHighlight = tile.index;
  game.pendingBuy = null;

  if (tile.type === "go") {
    addLog(game, `🟢 ${player.name} landed right on CHALO!`);
    return;
  }

  if (tile.type === "jail") {
    addLog(game, `👀 ${player.name} is just visiting THANA.`);
    return;
  }

  if (tile.type === "gotojail") {
    sendToJail(game, player);
    return;
  }

  if (tile.type === "parking") {
    if (game.pot > 0) {
      const won = game.pot;
      player.cash += won;
      game.pot = 0;
      game.lastJackpotEvent = won;
      noteMoney(game, player, won, "pot:won");
      addLog(game, `☕ ${player.name} scooped the Chai Tapri pot: ${formatRupees(won)}!!`);
    } else {
      addLog(game, `☕ ${player.name} is chilling at Chai Tapri.`);
    }
    return;
  }

  if (tile.type === "tax") {
    game.lastTaxEvent = { amount: tile.amount, tileName: tile.name };
    addLog(game, `🧾 ${player.name} paid ${tile.name}: ${formatRupees(tile.amount)} → Chai Tapri pot.`);
    chargePlayer(game, player, tile.amount, null, true, "tax");
    return;
  }

  if ((tile.type === "kismat" || tile.type === "chanda") && allowRecursive) {
    const card = drawCard(game, tile.type);
    game.lastCard = { deck: tile.type, title: card.title, text: card.text, playerId: player.id };
    addLog(game, `${tile.type === "kismat" ? "✨" : "🎁"} ${player.name} drew ${tile.name}: ${card.title}`);
    applyCard(game, player, card, diceSum);
    return;
  }

  if (tile.type === "property" || tile.type === "railroad" || tile.type === "utility") {
    const st = game.properties[tile.index];
    if (!st) {
      if (player.cash >= tile.price) {
        game.pendingBuy = tile.index;
        addLog(game, `🏷️ ${player.name} landed on ${tile.name} (${formatRupees(tile.price)})!`);
      } else {
        addLog(game, `😮 ${player.name} can't afford ${tile.name} (${formatRupees(tile.price)}).`);
      }
      return;
    }
    if (String(st.ownerId) === String(player.id)) {
      addLog(game, `🏠 ${player.name} visited their own ${tile.name}.`);
      return;
    }
    const owner = getPlayerById(game, st.ownerId);
    if (!owner || owner.bankrupt || st.mortgaged) {
      addLog(game, `😌 ${tile.name} is ${st.mortgaged ? "mortgaged" : "vacant"} — no rent!`);
      return;
    }
    const rent = calculateRent(game, tile.index, diceSum);
    game.lastRentEvent = {
      payerId: player.id,
      payerName: player.name,
      ownerId: owner.id,
      ownerName: owner.name,
      amount: rent,
      tileName: tile.name,
    };
    addLog(game, `💸 ${player.name} paid ${formatRupees(rent)} rent to ${owner.name} (${tile.name})!`);
    chargePlayer(game, player, rent, owner, false, "rent");
  }
}

function applyCard(game, player, card, diceSum) {
  switch (card.action) {
    case "cash":
      player.cash += card.amount;
      noteMoney(game, player, card.amount, "card:cash");
      break;
    case "pot":
      chargePlayer(game, player, card.amount, null, true, "card:pot");
      break;
    case "jail":
      sendToJail(game, player);
      break;
    case "jailCard":
      player.jailCards += 1;
      break;
    case "move":
      movePlayerTo(game, player, card.target, card.collectGo);
      resolveLanding(game, player, diceSum, false);
      break;
    case "back": {
      const fromPos = player.pos;
      const next = (player.pos - card.steps + 40) % 40;
      player.pos = next;
      game.lastMove = { playerId: player.id, fromPos, toPos: next, teleport: true };
      logEvent("move", { chatId: game.chatId, turn: game.turnNumber, playerId: player.id, player: player.name, from: fromPos, to: next, kind: "cardBack" });
      resolveLanding(game, player, diceSum, false);
      break;
    }
    case "repairs": {
      let total = 0;
      for (const p of getPlayerAssets(game, player.id)) {
        if (p.houses === 5) total += card.hotel;
        else if (p.houses > 0) total += p.houses * card.house;
      }
      if (total > 0) {
        addLog(game, `🔧 ${player.name} paid ${formatRupees(total)} repair bill.`);
        chargePlayer(game, player, total, null, true, "repairs");
      }
      break;
    }
    case "payAll": {
      const others = activePlayers(game).filter((p) => p.id !== player.id);
      for (const o of others) {
        if (!player.bankrupt) chargePlayer(game, player, card.amount, o, false, "card:payAll");
      }
      break;
    }
    case "collectAll": {
      const others = activePlayers(game).filter((p) => p.id !== player.id);
      for (const o of others) {
        chargePlayer(game, o, card.amount, player, false, "card:collectAll");
      }
      break;
    }
  }
}

export function rollDice(game, playerId) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getCurrentPlayer(game);
  if (game.status !== "playing") return { ok: false, error: "Game is not active." };
  if (!player || player.id !== String(playerId)) return { ok: false, error: "Not your turn." };
  if (game.pendingBuy !== null) return { ok: false, error: "Buy or skip the current property first." };
  if (game.hasRolled && !game.canRollAgain) return { ok: false, error: "You already rolled. End your turn!" };

  game.lastCard = null;
  game.lastRentEvent = null;
  game.lastTaxEvent = null;
  game.lastJackpotEvent = false;
  game.lastPassedGo = false;
  const d1 = rollDie();
  const d2 = rollDie();
  const sum = d1 + d2;
  const isDouble = d1 === d2;
  game.lastDice = [d1, d2];
  game.hasRolled = true;

  if (player.inJail) {
    if (isDouble) {
      player.inJail = false;
      player.jailTurns = 0;
      addLog(game, `🎲 ${player.name} rolled double ${d1}s and walked out of THANA!`);
      game.canRollAgain = false;
      moveAndLand(game, player, sum);
    } else {
      player.jailTurns += 1;
      game.canRollAgain = false;
      if (player.jailTurns >= 3) {
        player.inJail = false;
        player.jailTurns = 0;
        addLog(game, `🚓 ${player.name} paid bail ${formatRupees(JAIL_FINE)} after 3 turns & moved ${sum}!`);
        chargePlayer(game, player, JAIL_FINE, null, true, "jail:autoBail");
        if (!player.bankrupt) moveAndLand(game, player, sum);
      } else {
        addLog(game, `🔒 ${player.name} rolled ${d1}+${d2} — still stuck in THANA (${player.jailTurns}/3).`);
      }
    }
    return { ok: true, dice: [d1, d2], isDouble };
  }

  if (isDouble) {
    game.doublesCount += 1;
    if (game.doublesCount >= 3) {
      addLog(game, `🎲🎲🎲 Three doubles in a row! ${player.name} got busted to THANA!`);
      sendToJail(game, player);
      return { ok: true, dice: [d1, d2], isDouble, jailed: true };
    }
    game.canRollAgain = true;
    addLog(game, `🎲 ${player.name} rolled DOUBLE ${d1}+${d2} (${sum})! Bonus roll!`);
  } else {
    game.doublesCount = 0;
    game.canRollAgain = false;
    addLog(game, `🎲 ${player.name} rolled ${d1}+${d2} (${sum}).`);
    logEvent("dice", { chatId: game.chatId, turn: game.turnNumber, playerId: player.id, player: player.name, dice: [d1, d2], sum, isDouble: false });
  }

  moveAndLand(game, player, sum);
  return { ok: true, dice: [d1, d2], isDouble };
}

function moveAndLand(game, player, sum) {
  const fromPos = player.pos;
  const next = (player.pos + sum) % 40;
  if (next < player.pos) {
    player.cash += GO_SALARY;
    game.lastPassedGo = true;
    noteMoney(game, player, GO_SALARY, "go:crossed");
    addLog(game, `🟢 ${player.name} crossed CHALO (+${formatRupees(GO_SALARY)})!`);
  }
  player.pos = next;
  game.lastMove = { playerId: player.id, fromPos, toPos: next, teleport: false };
  logEvent("move", { chatId: game.chatId, turn: game.turnNumber, playerId: player.id, player: player.name, from: player.pos, to: next, steps: sum, kind: "dice" });
  resolveLanding(game, player, sum, true);
}

export function payJailFine(game, playerId) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getCurrentPlayer(game);
  if (!player || player.id !== String(playerId)) return { ok: false, error: "Not your turn." };
  if (!player.inJail) return { ok: false, error: "You're not in THANA." };
  if (player.cash < JAIL_FINE) return { ok: false, error: `Need ${formatRupees(JAIL_FINE)}.` };
  player.inJail = false;
  player.jailTurns = 0;
  chargePlayer(game, player, JAIL_FINE, null, true, "jail:bail");
  addLog(game, `💸 ${player.name} bribed—uh, paid ${formatRupees(JAIL_FINE)} bail and left THANA!`);
  return { ok: true };
}

export function useJailCard(game, playerId) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getCurrentPlayer(game);
  if (!player || player.id !== String(playerId)) return { ok: false, error: "Not your turn." };
  if (!player.inJail || player.jailCards <= 0) return { ok: false, error: "No VIP Jugaad Pass available." };
  player.jailCards -= 1;
  player.inJail = false;
  player.jailTurns = 0;
  addLog(game, `🎟 ${player.name} flashed their VIP Jugaad Pass and walked out!`);
  return { ok: true };
}

export function buyProperty(game, playerId) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getCurrentPlayer(game);
  if (!player || player.id !== String(playerId)) return { ok: false, error: "Not your turn." };
  if (game.pendingBuy === null) return { ok: false, error: "Nothing to buy right now." };
  const tile = BOARD[game.pendingBuy];
  if (game.properties[tile.index]) return { ok: false, error: "Already owned." };
  if (player.cash < tile.price) return { ok: false, error: `Need ${formatRupees(tile.price)}.` };
  player.cash -= tile.price;
  noteMoney(game, player, -tile.price, "buy", { tile: tile.name });
  game.properties[tile.index] = { ownerId: player.id, houses: 0, mortgaged: false };
  game.pendingBuy = null;
  addLog(game, `🏷️ ${player.name} bought ${tile.name} for ${formatRupees(tile.price)}!`);
  if (tile.group && ownsFullGroup(game, player.id, tile.group)) {
    addLog(game, `🔥 ${player.name} now holds the ${COLOR_GROUPS[tile.group].label} MONOPOLY!`);
  }
  return { ok: true, tile };
}

export function declineProperty(game, playerId) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getCurrentPlayer(game);
  if (!player || player.id !== String(playerId)) return { ok: false, error: "Not your turn." };
  if (game.pendingBuy === null) return { ok: false, error: "Nothing to skip." };
  const tile = BOARD[game.pendingBuy];
  game.pendingBuy = null;
  addLog(game, `⏭ ${player.name} passed on ${tile.name}.`);
  return { ok: true };
}

export function buildHouse(game, playerId, tileIndex) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getPlayerById(game, playerId);
  if (!player || player.bankrupt) return { ok: false, error: "Invalid player." };
  const buildable = getBuildableTiles(game, playerId);
  const match = buildable.find((b) => b.index === Number(tileIndex));
  if (!match) return { ok: false, error: "Land on your own place after rolling (with enough cash & rent active) to build or upgrade." };
  player.cash -= match.cost;
  noteMoney(game, player, -match.cost, "build", { tile: match.name });
  game.properties[match.index].houses = (game.properties[match.index].houses || 0) + 1;
  const lvl = game.properties[match.index].houses;
  const tile = BOARD[match.index];
  if (tile.type === "railroad" || tile.type === "utility") {
    addLog(game, `${tile.icon || "⬆️"} ${player.name} upgraded ${match.name} to ${formatBuildingLevel(lvl, match.index)} (-${formatRupees(match.cost)}).`);
  } else {
    addLog(game, lvl >= 5
      ? `🏨 ${player.name} now has ${formatBuildingLevel(lvl, match.index)} on ${match.name}!`
      : `🏗️ ${player.name} built ${formatBuildingLevel(lvl, match.index)} on ${match.name} (-${formatRupees(match.cost)}).`);
  }
  return { ok: true, level: lvl };
}

export function sellHouse(game, playerId, tileIndex) {
  const player = getPlayerById(game, playerId);
  if (!player || player.bankrupt) return { ok: false, error: "Invalid player." };
  const sellable = getSellableHouseTiles(game, playerId);
  const match = sellable.find((s) => s.index === Number(tileIndex));
  if (!match) return { ok: false, error: "No sellable house on that square." };
  game.properties[match.index].houses -= 1;
  player.cash += match.refund;
  noteMoney(game, player, match.refund, "sellHouse", { tile: match.name });
  addLog(game, `🔨 ${player.name} sold a house on ${match.name} (+${formatRupees(match.refund)}).`);
  clearDebtIfPaid(game);
  return { ok: true };
}

export function mortgageProperty(game, playerId, tileIndex) {
  const player = getPlayerById(game, playerId);
  const st = game.properties[tileIndex];
  const tile = BOARD[tileIndex];
  if (!player || !st || st.ownerId !== player.id || !tile) return { ok: false, error: "Not your property." };
  if (st.mortgaged) return { ok: false, error: "Rent is already paused on this place." };
  if (tile.group && groupHasHouses(game, tile.group)) return { ok: false, error: "Sell houses in this color group first." };
  const val = tile.mortgage || Math.floor(tile.price / 2);
  st.mortgaged = true;
  player.cash += val;
  noteMoney(game, player, val, "mortgage", { tile: tile.name });
  addLog(game, `💸 ${player.name} paused ${tile.name} for cash (+${formatRupees(val)}).`);
  clearDebtIfPaid(game);
  return { ok: true, amount: val };
}

export function unmortgageProperty(game, playerId, tileIndex) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getPlayerById(game, playerId);
  const st = game.properties[tileIndex];
  const tile = BOARD[tileIndex];
  if (!player || !st || st.ownerId !== player.id || !tile) return { ok: false, error: "Not your property." };
  if (!st.mortgaged) return { ok: false, error: "Rent is already active on this place." };
  const cost = Math.ceil((tile.mortgage || Math.floor(tile.price / 2)) * 1.1);
  if (player.cash < cost) return { ok: false, error: `Need ${formatRupees(cost)}.` };
  st.mortgaged = false;
  player.cash -= cost;
  noteMoney(game, player, -cost, "unmortgage", { tile: tile.name });
  addLog(game, `✅ ${player.name} restored rent on ${tile.name} (-${formatRupees(cost)}).`);
  return { ok: true, cost };
}

function advanceTurn(game) {
  game.lastCard = null;
  game.lastRentEvent = null;
  game.lastTaxEvent = null;
  game.lastJackpotEvent = false;
  game.lastPassedGo = false;
  game.hasRolled = false;
  game.canRollAgain = false;
  game.doublesCount = 0;
  game.pendingBuy = null;

  const total = game.players.length;
  for (let i = 1; i <= total; i++) {
    const idx = (game.currentIndex + i) % total;
    if (!game.players[idx].bankrupt) {
      if (idx <= game.currentIndex) game.turnNumber += 1;
      game.currentIndex = idx;
      break;
    }
  }
  const next = getCurrentPlayer(game);
  if (next) {
    game.lastHighlight = next.pos;
    game.lastMove = { playerId: next.id, fromPos: next.pos, toPos: next.pos, teleport: true };
    logEvent("turn", { chatId: game.chatId, turn: game.turnNumber, playerId: next.id, player: next.name, isAi: Boolean(next.isAi) });
    addLog(game, `➡️ ${whoseTurn(next.name)}`);
  }
  return next;
}

export function endTurn(game, playerId) {
  const blocked = debtBlock(game, playerId);
  if (blocked) return blocked;
  const player = getCurrentPlayer(game);
  if (game.status !== "playing") return { ok: false, error: "Game not active." };
  if (!player || player.id !== String(playerId)) return { ok: false, error: "Not your turn." };
  if (!player.bankrupt) {
    if (!game.hasRolled) return { ok: false, error: "Roll the dice first!" };
    if (game.pendingBuy !== null) return { ok: false, error: "Buy or skip the property first!" };
    if (game.canRollAgain) return { ok: false, error: "You rolled doubles — roll again!" };
  }

  const next = advanceTurn(game);
  checkWinner(game);
  return { ok: true, nextPlayer: next };
}

// Voluntary exit. Lobby = give the seat back; mid-match = you're out and your
// places return to the bank, so the last player standing wins automatically.
export function leaveGame(game, playerId) {
  const player = getPlayerById(game, playerId);
  if (!player) return { ok: false, error: "You're not at this table." };
  if (game.status === "finished") return { ok: false, error: "This match is already over." };

  if (game.status === "lobby") {
    game.players = game.players.filter((p) => p.id !== player.id);
    game.currentIndex = Math.min(game.currentIndex, Math.max(0, game.players.length - 1));
    addLog(game, `👋 ${player.name} left the lobby.`);
    return { ok: true, left: true, empty: game.players.length === 0 };
  }

  if (player.bankrupt) return { ok: false, error: "You're already out of this match." };

  player.bankrupt = true;
  player.cash = 0;
  if (game.pendingDebt && String(game.pendingDebt.playerId) === String(player.id)) game.pendingDebt = null;
  for (const [idxStr, st] of Object.entries(game.properties || {})) {
    if (String(st.ownerId) === String(player.id)) delete game.properties[idxStr];
  }
  addLog(game, `👋 ${player.name} left the match. Their places are back on the market.`);

  const wasTheirTurn = getCurrentPlayer(game)?.id === player.id;
  if (wasTheirTurn) advanceTurn(game);
  checkWinner(game);
  return { ok: true, left: true, winnerId: game.winnerId || null };
}
