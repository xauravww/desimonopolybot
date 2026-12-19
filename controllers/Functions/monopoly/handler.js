// Desi Monopoly — Telegram command & inline button handler (GramJS)
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { Button } = require("telegram/tl/custom/button.js");
const { CustomFile } = require("telegram/client/uploads.js");

import { client } from "../../../client-init.js";
import { BOARD, JAIL_FINE, formatRupees } from "./board-data.js";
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
  getToken,
} from "./engine.js";
import {
  renderBoard,
  renderLobbyBanner,
  renderEventCard,
  renderPropertyCard,
} from "./renderer.js";
import {
  shouldAiPayJail,
  decideAiBuy,
  chooseAiBuilds,
  generateAiQuip,
} from "./ai-player.js";

const chatLocks = new Set();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getChatKey(event) {
  const peer = event?.message?.peerId || event?.query?.peer;
  if (!peer) return null;
  if (peer.userId) return `u_${peer.userId.toString()}`;
  if (peer.chatId) return `c_${peer.chatId.toString()}`;
  if (peer.channelId) return `ch_${peer.channelId.toString()}`;
  return null;
}

function displayName(sender) {
  if (!sender) return "Player";
  return (sender.firstName || sender.username || "Player").trim().slice(0, 18);
}

function escapeHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function sendPng(chat, buffer, fileName, caption, buttons = null, replyTo = null) {
  const file = new CustomFile(fileName, buffer.length, "", buffer);
  const opts = {
    file,
    caption,
    parseMode: "html",
    forceDocument: false,
  };
  if (buttons && buttons.length) opts.buttons = buttons;
  if (replyTo) opts.replyTo = replyTo;
  return client.sendFile(chat, opts);
}

function lobbyButtons() {
  return [
    [Button.inline("🙋 Join Game", Buffer.from("mp:join")), Button.inline("🤖 + AI Bot", Buffer.from("mp:addai"))],
    [Button.inline("🚀 Start Game", Buffer.from("mp:start")), Button.inline("❌ Cancel", Buffer.from("mp:cancel"))],
  ];
}

function turnButtons(game) {
  if (game.status === "finished") {
    return [[Button.inline("🔄 New Game", Buffer.from("mp:new"))]];
  }
  const cur = getCurrentPlayer(game);
  if (!cur || cur.isAi) return [];

  const rows = [];
  if (game.pendingBuy !== null) {
    const tile = BOARD[game.pendingBuy];
    rows.push([
      Button.inline(`🏠 Buy ${formatRupees(tile.price)}`, Buffer.from("mp:buy")),
      Button.inline("⏭ Skip", Buffer.from("mp:skip")),
    ]);
    rows.push([Button.inline("📄 Deed Card", Buffer.from(`mp:deed:${tile.index}`))]);
    return rows;
  }

  if (cur.inJail && !game.hasRolled) {
    const jr = [Button.inline("🎲 Roll Double", Buffer.from("mp:roll"))];
    if (cur.cash >= JAIL_FINE) jr.push(Button.inline(`💸 Pay ${formatRupees(JAIL_FINE)}`, Buffer.from("mp:jailpay")));
    rows.push(jr);
    if (cur.jailCards > 0) rows.push([Button.inline("🎟 Use VIP Pass", Buffer.from("mp:jailcard"))]);
  } else if (!game.hasRolled || game.canRollAgain) {
    rows.push([Button.inline(game.canRollAgain ? "🎲 Bonus Roll!" : "🎲 Roll Dice", Buffer.from("mp:roll"))]);
  } else {
    rows.push([Button.inline("✅ End Turn", Buffer.from("mp:end"))]);
  }

  const tools = [];
  if (getBuildableTiles(game, cur.id).length > 0) tools.push(Button.inline("🏗️ Build", Buffer.from("mp:menu_build")));
  if (getMortgageableTiles(game, cur.id).length > 0 || getSellableHouseTiles(game, cur.id).length > 0) {
    tools.push(Button.inline("🏦 Sell/Mort", Buffer.from("mp:menu_cash")));
  }
  tools.push(Button.inline("📊 Assets", Buffer.from("mp:assets")));
  rows.push(tools);
  return rows;
}

function buildCaption(game, extraLine = "") {
  const cur = getCurrentPlayer(game);
  const recent = game.lastLog.slice(0, 3).map((l) => `• ${escapeHtml(l)}`).join("\n");
  const head = game.status === "finished"
    ? `🏆 <b>GAME OVER!</b> Winner: <b>${escapeHtml(getPlayerById(game, game.winnerId)?.name || "—")}</b>`
    : `🎲 <b>Desi Monopoly</b> • Turn ${game.turnNumber} • <b>${escapeHtml(cur?.name || "—")}</b>${cur?.isAi ? " 🤖" : ""}`;
  return [head, extraLine ? `<i>${escapeHtml(extraLine)}</i>` : "", recent].filter(Boolean).join("\n\n");
}

function lobbyCaption(game) {
  const list = game.players.map((p, i) => {
    const tok = getToken(p.tokenId);
    return `${i + 1}. ${tok.emoji} <b>${escapeHtml(p.name)}</b>${p.isAi ? " 🤖" : ""} (${tok.label})`;
  }).join("\n");
  return `🎲 <b>DESI MONOPOLY — Indian Edition</b>\n\n<b>Players (${game.players.length}/6):</b>\n${list}\n\nStart with ₹15,000 each • Mumbai, Delhi, Bengaluru • Kismat &amp; Chanda cards • Chai Tapri pot • AI bots!`;
}

async function sendGameState(chat, game, extraLine = "", showCard = true, replyTo = null) {
  // Send Kismat/Chanda card image first when freshly drawn
  if (showCard && game.lastCard) {
    const p = getPlayerById(game, game.lastCard.playerId);
    const cardPng = await renderEventCard(game.lastCard, p);
    const title = game.lastCard.deck === "kismat" ? "✨ KISMAT CARD" : "🎁 CHANDA CARD";
    await sendPng(chat, cardPng, "card.png", `<b>${title}</b> — ${escapeHtml(game.lastCard.title)}`);
  }

  // Show property deed card if player landed on unowned buyable square
  if (showCard && game.pendingBuy !== null && !getCurrentPlayer(game)?.isAi) {
    const deedPng = await renderPropertyCard(game.pendingBuy, game);
    const tile = BOARD[game.pendingBuy];
    await sendPng(chat, deedPng, "deed.png", `🏷️ <b>${escapeHtml(tile.name)}</b> is available for <b>${formatRupees(tile.price)}</b>!`);
  }

  const boardPng = await renderBoard(game);
  await sendPng(chat, boardPng, "board.png", buildCaption(game, extraLine), turnButtons(game), replyTo);
}

async function runAiTurnsIfNeeded(chat, chatKey) {
  for (let safety = 0; safety < 6; safety++) {
    const game = await loadGame(chatKey);
    if (!game || game.status !== "playing") return;
    const ai = getCurrentPlayer(game);
    if (!ai || !ai.isAi || ai.bankrupt) return;

    await sleep(900);
    let quip = "";

    // Jail decision
    if (ai.inJail && !game.hasRolled) {
      const action = shouldAiPayJail(game, ai);
      if (action === "card") useJailCard(game, ai.id);
      else if (action === "pay") payJailFine(game, ai.id);
    }

    // Roll (handle doubles up to 3 rolls)
    for (let r = 0; r < 3; r++) {
      if (game.status !== "playing") break;
      const rollRes = rollDice(game, ai.id);
      if (!rollRes.ok) break;

      if (game.pendingBuy !== null) {
        const tile = BOARD[game.pendingBuy];
        const decision = await decideAiBuy(game, ai, tile);
        if (decision.buy) buyProperty(game, ai.id);
        else declineProperty(game, ai.id);
        quip = decision.quip;
      }

      if (!game.canRollAgain || ai.bankrupt || ai.inJail) break;
    }

    // Build if advantageous
    const buildTargets = chooseAiBuilds(game, ai);
    for (const idx of buildTargets) {
      buildHouse(game, ai.id, idx);
    }

    if (!quip && game.lastLog[0]) {
      quip = await generateAiQuip(game, ai, game.lastLog[0]);
    }

    const cardToShow = game.lastCard;
    if (game.status === "playing") {
      endTurn(game, ai.id);
      // preserve lastCard just for visual display before clearing next turn
      if (cardToShow) game.lastCard = cardToShow;
    }

    await saveGame(game);
    await sendGameState(chat, game, quip ? `${ai.name}: "${quip}"` : "", Boolean(cardToShow));
    if (cardToShow) {
      game.lastCard = null;
      await saveGame(game);
    }
  }
}

export async function handleMonopolyCommand(chat, msgId, text, sender, event) {
  const chatKey = getChatKey(event);
  if (!chatKey) return;
  const userId = sender?.id?.toString();
  const userName = displayName(sender);
  const parts = text.trim().split(/\s+/);
  const sub = (parts[1] || "").toLowerCase();

  if (sub === "help") {
    const msg = [
      "🎲 <b>Desi Monopoly Commands</b>",
      "",
      "<code>/monopoly</code> or <code>/m</code> — Open lobby or show current board",
      "<code>/m join</code> — Join the lobby",
      "<code>/m ai</code> — Add an AI opponent (port 3010)",
      "<code>/m start</code> — Start the game",
      "<code>/m board</code> — Re-send the live board image",
      "<code>/m reset</code> — End & clear the current game",
      "",
      "Everything else (Roll, Buy, Build, Mortgage, Deed Cards) works with inline buttons!",
    ].join("\n");
    return client.sendMessage(chat, { message: msg, replyTo: msgId, parseMode: "html" });
  }

  if (sub === "reset" || sub === "end") {
    await deleteGame(chatKey);
    return client.sendMessage(chat, { message: "🗑️ Desi Monopoly game cleared. Send <code>/monopoly</code> to start a fresh table!", replyTo: msgId, parseMode: "html" });
  }

  let game = await loadGame(chatKey);

  if (sub === "join" && game) {
    const res = joinGame(game, userId, userName);
    if (!res.ok) return client.sendMessage(chat, { message: `⚠️ ${res.error}`, replyTo: msgId });
    await saveGame(game);
    const png = await renderLobbyBanner(game);
    return sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons(), msgId);
  }

  if (sub === "ai" && game) {
    const res = addAiPlayer(game);
    if (!res.ok) return client.sendMessage(chat, { message: `⚠️ ${res.error}`, replyTo: msgId });
    await saveGame(game);
    const png = await renderLobbyBanner(game);
    return sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons(), msgId);
  }

  if (sub === "start" && game) {
    const res = startGame(game);
    if (!res.ok) return client.sendMessage(chat, { message: `⚠️ ${res.error}`, replyTo: msgId });
    await saveGame(game);
    await sendGameState(chat, game, "", false, msgId);
    await runAiTurnsIfNeeded(chat, chatKey);
    return;
  }

  if (sub === "board" && game && game.status !== "lobby") {
    return sendGameState(chat, game, "", false, msgId);
  }

  // Default: create lobby if none exists, else show current state
  if (!game || game.status === "finished") {
    game = createGameState(chatKey, userId, userName);
    await saveGame(game);
    const png = await renderLobbyBanner(game);
    return sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons(), msgId);
  }

  if (game.status === "lobby") {
    const png = await renderLobbyBanner(game);
    return sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons(), msgId);
  }

  return sendGameState(chat, game, "", false, msgId);
}

export async function handleMonopolyCallback(event) {
  const data = event.query.data.toString();
  const chatKey = getChatKey(event);
  if (!chatKey) return event.answer({ message: "Unknown chat.", alert: true });

  if (chatLocks.has(chatKey)) {
    return event.answer({ message: "Hold on, processing move..." });
  }
  chatLocks.add(chatKey);

  try {
    const chat = await event.getInputChat();
    const sender = await event.getSender();
    const userId = sender?.id?.toString();
    const userName = displayName(sender);

    let game = await loadGame(chatKey);

    if (data === "mp:new") {
      game = createGameState(chatKey, userId, userName);
      await saveGame(game);
      await event.answer({ message: "New lobby created!" });
      const png = await renderLobbyBanner(game);
      await sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons());
      return;
    }

    if (!game) {
      return event.answer({ message: "No active game. Send /monopoly!", alert: true });
    }

    if (data === "mp:cancel") {
      await deleteGame(chatKey);
      await event.answer({ message: "Lobby cancelled." });
      await client.sendMessage(chat, { message: "🛑 Desi Monopoly lobby cancelled." });
      return;
    }

    if (data === "mp:join") {
      const res = joinGame(game, userId, userName);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "You joined!" });
      const png = await renderLobbyBanner(game);
      await sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons());
      return;
    }

    if (data === "mp:addai") {
      const res = addAiPlayer(game);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: `${res.aiName} joined!` });
      const png = await renderLobbyBanner(game);
      await sendPng(chat, png, "lobby.png", lobbyCaption(game), lobbyButtons());
      return;
    }

    if (data === "mp:start") {
      const res = startGame(game);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "Game ON!" });
      await sendGameState(chat, game, "", false);
      await runAiTurnsIfNeeded(chat, chatKey);
      return;
    }

    if (data.startsWith("mp:deed:")) {
      const idx = Number(data.split(":")[2]);
      const png = await renderPropertyCard(idx, game);
      await event.answer({ message: BOARD[idx]?.name || "Deed" });
      await sendPng(chat, png, "deed.png", `📄 Title Deed — <b>${escapeHtml(BOARD[idx]?.name || "")}</b>`);
      return;
    }

    if (data === "mp:assets") {
      const p = getPlayerById(game, userId);
      if (!p) return event.answer({ message: "You're not in this game.", alert: true });
      const assets = getPlayerAssets(game, userId);
      const lines = assets.length
        ? assets.map((a) => `• ${escapeHtml(a.tile.name)}${a.mortgaged ? " <i>(mortgaged)</i>" : a.houses === 5 ? " 🏨" : a.houses > 0 ? ` (${a.houses}🏠)` : ""}`).join("\n")
        : "<i>No properties yet.</i>";
      await event.answer({ message: `${assets.length} properties` });
      await client.sendMessage(chat, {
        message: `📊 <b>${escapeHtml(p.name)}'s Portfolio</b>\nCash: <b>${formatRupees(p.cash)}</b> | Net Worth: <b>${formatRupees(getNetWorth(game, p))}</b>${p.jailCards ? ` | VIP Pass: ${p.jailCards}` : ""}\n\n${lines}`,
        parseMode: "html",
      });
      return;
    }

    if (data === "mp:menu_build") {
      const options = getBuildableTiles(game, userId);
      if (!options.length) return event.answer({ message: "No properties ready to build (need full color set).", alert: true });
      const rows = options.slice(0, 6).map((o) => [
        Button.inline(`🏗️ ${o.name} (${formatRupees(o.cost)})`, Buffer.from(`mp:bld:${o.index}`)),
      ]);
      await event.answer({ message: "Pick a property" });
      await client.sendMessage(chat, { message: "🏗️ <b>Choose where to build:</b>", buttons: rows, parseMode: "html" });
      return;
    }

    if (data.startsWith("mp:bld:")) {
      const idx = Number(data.split(":")[2]);
      const res = buildHouse(game, userId, idx);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: res.level === 5 ? "Hotel built!" : "House built!" });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data === "mp:menu_cash") {
      const sellable = getSellableHouseTiles(game, userId);
      const mort = getMortgageableTiles(game, userId);
      const mortgaged = getPlayerAssets(game, userId).filter((a) => a.mortgaged);
      const rows = [];
      sellable.slice(0, 3).forEach((s) => rows.push([Button.inline(`🔨 Sell House ${s.name} (+${formatRupees(s.refund)})`, Buffer.from(`mp:sh:${s.index}`))]));
      mort.slice(0, 3).forEach((m) => rows.push([Button.inline(`🏦 Mortgage ${m.tile.name} (+${formatRupees(m.tile.mortgage)})`, Buffer.from(`mp:mt:${m.index}`))]));
      mortgaged.slice(0, 2).forEach((m) => {
        const cost = Math.ceil((m.tile.mortgage || Math.floor(m.tile.price / 2)) * 1.1);
        rows.push([Button.inline(`🔓 Redeem ${m.tile.name} (-${formatRupees(cost)})`, Buffer.from(`mp:um:${m.index}`))]);
      });
      if (!rows.length) return event.answer({ message: "Nothing to sell, mortgage, or redeem.", alert: true });
      await event.answer({ message: "Asset manager" });
      await client.sendMessage(chat, { message: "🏦 <b>Manage Cash &amp; Properties:</b>", buttons: rows, parseMode: "html" });
      return;
    }

    if (data.startsWith("mp:sh:")) {
      const res = sellHouse(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "House sold!" });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data.startsWith("mp:mt:")) {
      const res = mortgageProperty(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: `Mortgaged (+${formatRupees(res.amount)})` });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data.startsWith("mp:um:")) {
      const res = unmortgageProperty(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "Unmortgaged!" });
      await sendGameState(chat, game, "", false);
      return;
    }

    // Active turn actions
    if (data === "mp:roll") {
      const res = rollDice(game, userId);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: `Rolled ${res.dice[0]} + ${res.dice[1]}!` });
      await sendGameState(chat, game, "", true);
      return;
    }

    if (data === "mp:jailpay") {
      const res = payJailFine(game, userId);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "Bail paid — roll now!" });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data === "mp:jailcard") {
      const res = useJailCard(game, userId);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "Free from THANA!" });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data === "mp:buy") {
      const res = buyProperty(game, userId);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: `Bought ${res.tile.name}!` });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data === "mp:skip") {
      const res = declineProperty(game, userId);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "Skipped." });
      await sendGameState(chat, game, "", false);
      return;
    }

    if (data === "mp:end") {
      const res = endTurn(game, userId);
      if (!res.ok) return event.answer({ message: res.error, alert: true });
      await saveGame(game);
      await event.answer({ message: "Turn ended!" });
      await sendGameState(chat, game, "", false);
      await runAiTurnsIfNeeded(chat, chatKey);
      return;
    }

    await event.answer({ message: "Unknown action." });
  } catch (err) {
    console.error("[DesiMonopoly] Callback error:", err);
    try { await event.answer({ message: "Error processing move.", alert: true }); } catch {}
  } finally {
    chatLocks.delete(chatKey);
  }
}
