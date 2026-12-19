// Desi Monopoly — Standalone Official Telegram Bot API runner (grammy)
// Requires only BOT_TOKEN (no API_KEY, API_HASH, or SESSION_STRING needed!)
import dotenv from "dotenv";
dotenv.config();

import { Bot, InlineKeyboard, InputFile } from "grammy";
import { BOARD, JAIL_FINE, formatRupees } from "./controllers/Functions/monopoly/board-data.js";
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
} from "./controllers/Functions/monopoly/engine.js";
import {
  renderBoard,
  renderBoardAnimation,
  renderLobbyBanner,
  renderEventCard,
  renderPropertyCard,
} from "./controllers/Functions/monopoly/renderer.js";
import {
  shouldAiPayJail,
  decideAiBuy,
  chooseAiBuilds,
  generateAiQuip,
} from "./controllers/Functions/monopoly/ai-player.js";
import { startMiniAppServer } from "./miniapp/server.js";

const MINIAPP_URL = (process.env.MINIAPP_URL || "").trim().replace(/\/+$/, "");

function miniAppUrlFor(chatId) {
  if (!MINIAPP_URL) return "";
  return `${MINIAPP_URL}/?chat=${encodeURIComponent(String(chatId))}`;
}

const token = (process.env.BOT_TOKEN || "").trim();
if (!token) {
  console.error("[DesiMonopoly] Missing BOT_TOKEN in .env — get one from @BotFather and set BOT_TOKEN=...");
  process.exit(1);
}

const bot = new Bot(token);
const chatLocks = new Set();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function escapeHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function userDisplayName(from) {
  if (!from) return "Player";
  return (from.first_name || from.username || "Player").trim().slice(0, 18);
}

function lobbyKeyboard(chatId) {
  const safeCode = String(chatId).replace(/[^a-zA-Z0-9_-]/g, "");
  const uname = bot.botInfo?.username || process.env.BOT_USERNAME || "DesiMonopolyGameBot";
  const shareUrl = `https://t.me/${uname}?start=${encodeURIComponent(`join_${safeCode}`)}`;
  const shareText = encodeURIComponent("Join my Desi Monopoly game! Tap Play to jump into the table.");
  const kb = new InlineKeyboard()
    .text("🙋 Join Game", "mp:join")
    .text("🤖 + AI Bot", "mp:addai")
    .row()
    .text("🚀 Start Game", "mp:start")
    .text("❌ Cancel", "mp:cancel")
    .row()
    .url("📨 Invite Friend", `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${shareText}`);
  const url = miniAppUrlFor(chatId);
  if (url) kb.row().webApp("🎮 Open Live Mini App", url);
  return kb;
}

function turnKeyboard(game, chatId) {
  const kb = new InlineKeyboard();
  if (game.status === "finished") {
    kb.text("🔄 New Game", "mp:new");
    const url = miniAppUrlFor(chatId);
    if (url) kb.row().webApp("🎮 Open Mini App", url);
    return kb;
  }
  const cur = getCurrentPlayer(game);
  if (!cur || cur.isAi) return undefined;

  if (game.pendingBuy !== null) {
    const tile = BOARD[game.pendingBuy];
    kb.text(`🏠 Buy ${formatRupees(tile.price)}`, "mp:buy")
      .text("⏭ Skip", "mp:skip")
      .row()
      .text("ℹ️ Property Info", `mp:deed:${tile.index}`);
    const url = miniAppUrlFor(chatId);
    if (url) kb.text("🎮 Mini App", url);
    return kb;
  }

  if (cur.inJail && !game.hasRolled) {
    kb.text("🎲 Roll Double", "mp:roll");
    if (cur.cash >= JAIL_FINE) kb.text(`💸 Pay ${formatRupees(JAIL_FINE)}`, "mp:jailpay");
    if (cur.jailCards > 0) kb.row().text("🎟 Use VIP Pass", "mp:jailcard");
  } else if (!game.hasRolled || game.canRollAgain) {
    kb.text(game.canRollAgain ? "🎲 Bonus Roll!" : "🎲 Roll Dice", "mp:roll");
  } else {
    kb.text("✅ End Turn", "mp:end");
  }

  kb.row();
  if (getBuildableTiles(game, cur.id).length > 0) kb.text("🏗️ Build", "mp:menu_build");
  if (getMortgageableTiles(game, cur.id).length > 0 || getSellableHouseTiles(game, cur.id).length > 0) {
    kb.text("💰 Cash", "mp:menu_cash");
  }
  kb.text("📊 Assets", "mp:assets");
  const url = miniAppUrlFor(chatId);
  if (url) kb.row().webApp("🎮 Open Live Mini App", url);
  return kb;
}

function lobbyCaption(game) {
  const list = game.players
    .map((p, i) => {
      const tok = getToken(p.tokenId);
      return `${i + 1}. ${tok.emoji} <b>${escapeHtml(p.name)}</b>${p.isAi ? " 🤖" : ""} (${tok.label})`;
    })
    .join("\n");
  return `🎲 <b>DESI MONOPOLY — Indian Edition</b>\n\n<b>Players (${game.players.length}/6):</b>\n${list}\n\nStart with ₹15,000 each • Mumbai, Delhi, Bengaluru • Kismat &amp; Chanda cards • Chai Tapri pot • AI bots!`;
}

function boardCaption(game, extraLine = "") {
  const cur = getCurrentPlayer(game);
  // Show newest 4 entries in natural chronological order (oldest -> newest)
  const recent = game.lastLog.slice(0, 4).reverse().map((l) => `• ${escapeHtml(l)}`).join("\n");
  const head =
    game.status === "finished"
      ? `🏆 <b>GAME OVER!</b> Winner: <b>${escapeHtml(getPlayerById(game, game.winnerId)?.name || "—")}</b>`
      : `🎲 <b>Desi Monopoly</b> • Turn ${game.turnNumber} • <b>${escapeHtml(cur?.name || "—")}</b>${cur?.isAi ? " 🤖" : ""}`;

  let hint = "";
  if (game.status === "playing" && cur && !cur.isAi) {
    if (game.pendingBuy !== null) {
      const tile = BOARD[game.pendingBuy];
      hint = `👉 <b>${escapeHtml(tile.name)}</b> is unowned. Tap <b>Buy</b> to collect rent here or <b>Skip</b> to save cash.`;
    } else if (cur.inJail && !game.hasRolled) {
      hint = `👉 You're in THANA. Roll doubles, pay ₹${JAIL_FINE}, or use a VIP Pass.`;
    } else if (!game.hasRolled || game.canRollAgain) {
      hint = game.canRollAgain ? `👉 Doubles! Tap <b>Bonus Roll</b>.` : `👉 Tap <b>Roll Dice</b> below for your move.`;
    } else {
      hint = `👉 Build/manage cash if you want, or tap <b>End Turn</b>.`;
    }
  }

  return [head, extraLine ? `💬 <i>${escapeHtml(extraLine)}</i>` : "", recent, hint].filter(Boolean).join("\n\n");
}

async function sendGameState(chatId, game, extraLine = "", showCard = true, replyToMessageId = undefined) {
  if (showCard && game.lastCard) {
    const p = getPlayerById(game, game.lastCard.playerId);
    const cardPng = await renderEventCard(game.lastCard, p);
    const title = game.lastCard.deck === "kismat" ? "✨ KISMAT CARD" : "🎁 CHANDA CARD";
    await bot.api.sendPhoto(chatId, new InputFile(cardPng, "card.png"), {
      caption: `<b>${title}</b> — ${escapeHtml(game.lastCard.title)}`,
      parse_mode: "HTML",
    });
  }

  if (showCard && game.pendingBuy !== null && !getCurrentPlayer(game)?.isAi) {
    const tile = BOARD[game.pendingBuy];
    const deedPng = await renderPropertyCard(game.pendingBuy, game);
    await bot.api.sendPhoto(chatId, new InputFile(deedPng, "deed.png"), {
      caption: `🏷️ <b>${escapeHtml(tile.name)}</b> is available for <b>${formatRupees(tile.price)}</b>!`,
      parse_mode: "HTML",
    });
  }

  const opts = {
    caption: boardCaption(game, extraLine),
    parse_mode: "HTML",
  };
  const kb = turnKeyboard(game, chatId);
  if (kb) opts.reply_markup = kb;
  if (replyToMessageId) opts.reply_parameters = { message_id: replyToMessageId };

  // Send crisp looping animation highlighting the player's move & current square
  if (game.status === "playing") {
    try {
      const animBuf = await renderBoardAnimation(game);
      if (animBuf && animBuf.length > 0) {
        await bot.api.sendAnimation(chatId, new InputFile(animBuf, "turn.mp4"), opts);
        return;
      }
    } catch (err) {
      console.warn("[DesiMonopoly] Animation fallback to PNG:", err?.message);
    }
  }

  const boardPng = await renderBoard(game);
  await bot.api.sendPhoto(chatId, new InputFile(boardPng, "board.png"), opts);
}

async function sendLobby(chatId, game, replyToMessageId = undefined, roomKey = null) {
  const png = await renderLobbyBanner(game);
  const opts = {
    caption: lobbyCaption(game),
    parse_mode: "HTML",
    reply_markup: lobbyKeyboard(roomKey || chatId),
  };
  if (replyToMessageId) opts.reply_parameters = { message_id: replyToMessageId };
  await bot.api.sendPhoto(chatId, new InputFile(png, "lobby.png"), opts);
}

async function runAiTurnsIfNeeded(chatId, chatKey) {
  for (let safety = 0; safety < 6; safety++) {
    const game = await loadGame(chatKey);
    if (!game || game.status !== "playing") return;
    const ai = getCurrentPlayer(game);
    if (!ai || !ai.isAi || ai.bankrupt) return;

    await sleep(900);
    let quip = "";

    if (ai.inJail && !game.hasRolled) {
      const action = shouldAiPayJail(game, ai);
      if (action === "card") useJailCard(game, ai.id);
      else if (action === "pay") payJailFine(game, ai.id);
    }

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

    for (const idx of chooseAiBuilds(game, ai)) {
      buildHouse(game, ai.id, idx);
    }

    if (!quip && game.lastLog[0]) {
      quip = await generateAiQuip(game, ai, game.lastLog[0]);
    }

    const cardToShow = game.lastCard;
    if (game.status === "playing") {
      endTurn(game, ai.id);
      if (cardToShow) game.lastCard = cardToShow;
    }

    await saveGame(game);
    await sendGameState(chatId, game, quip ? `${ai.name}: "${quip}"` : "", Boolean(cardToShow));
    if (cardToShow) {
      game.lastCard = null;
      await saveGame(game);
    }
  }
}

async function handleMonopolyEntry(ctx, sub = "", overrideChatKey = null) {
  const chatId = ctx.chat.id;
  const chatKey = overrideChatKey || String(chatId);
  const userId = String(ctx.from.id);
  const userName = userDisplayName(ctx.from);
  const replyId = ctx.message?.message_id;

  if (sub === "help") {
    return ctx.reply(
      [
        "🎲 <b>Desi Monopoly — Commands</b>",
        "",
        "<code>/monopoly</code> or <code>/m</code> — Open lobby or show live board",
        "<code>/join</code> — Join the current lobby",
        "<code>/ai</code> — Add an AI opponent (port 3010)",
        "<code>/board</code> — Re-send the current board",
        "<code>/reset</code> — Clear the current game",
        "",
        "Roll, Buy, Build, Cash Loans, and Property Info all work via inline buttons!",
      ].join("\n"),
      { parse_mode: "HTML" }
    );
  }

  if (sub === "reset" || sub === "end") {
    await deleteGame(chatKey);
    return ctx.reply("🗑️ Desi Monopoly game cleared. Send <code>/monopoly</code> to start a fresh table!", {
      parse_mode: "HTML",
    });
  }

  let game = await loadGame(chatKey);

  if (sub === "join" && game) {
    const res = joinGame(game, userId, userName);
    if (!res.ok) return ctx.reply(`⚠️ ${res.error}`);
    await saveGame(game);
    return sendLobby(chatId, game, replyId, chatKey);
  }

  if (sub === "ai" && game) {
    const res = addAiPlayer(game);
    if (!res.ok) return ctx.reply(`⚠️ ${res.error}`);
    await saveGame(game);
    return sendLobby(chatId, game, replyId, chatKey);
  }

  if (sub === "start" && game) {
    const res = startGame(game);
    if (!res.ok) return ctx.reply(`⚠️ ${res.error}`);
    await saveGame(game);
    await sendGameState(chatId, game, "", false, replyId);
    await runAiTurnsIfNeeded(chatId, chatKey);
    return;
  }

  if (sub === "board" && game && game.status !== "lobby") {
    return sendGameState(chatId, game, "", false, replyId);
  }

  if (!game || game.status === "finished") {
    game = createGameState(chatKey, userId, userName);
    await saveGame(game);
    return sendLobby(chatId, game, replyId, chatKey);
  }

  if (game.status === "lobby") {
    return sendLobby(chatId, game, replyId, chatKey);
  }

  return sendGameState(chatId, game, "", false, replyId);
}

// Commands (supports deep-link invites: /start join_<roomCode>)
bot.command("start", async (ctx) => {
  const payload = String(ctx.match || "").trim();
  if (payload.startsWith("join_")) {
    const roomCode = payload.slice(5).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    console.log(`[DesiMonopoly] Deep-link join attempt: payload="${payload}" -> roomCode="${roomCode}" from=${ctx.from?.id}`);
    if (roomCode) {
      const game = await loadGame(roomCode);
      const userId = String(ctx.from.id);
      const userName = userDisplayName(ctx.from);
      if (game && game.status === "lobby") {
        const alreadyIn = game.players.some((p) => p.id === userId);
        if (!alreadyIn) {
          joinGame(game, userId, userName);
          await saveGame(game);
        }
        const url = miniAppUrlFor(roomCode);
        const kb = new InlineKeyboard();
        if (url) kb.webApp("🎮 Open Live Mini App", url);
        return ctx.reply(
          `🎉 <b>You joined the Desi Monopoly table!</b>\nRoom: <code>${roomCode}</code>\nPlayers: <b>${game.players.length}/6</b>\n\nTap below to open the live board with sound effects and AI voices!`,
          { parse_mode: "HTML", reply_markup: url ? kb : lobbyKeyboard(roomCode) }
        );
      }
      if (game && game.status === "playing") {
        const url = miniAppUrlFor(roomCode);
        return ctx.reply(
          `🎲 This game (<code>${roomCode}</code>) has already started!`,
          {
            parse_mode: "HTML",
            reply_markup: url ? new InlineKeyboard().webApp("👀 Open Live Board", url) : undefined,
          }
        );
      }
      // Show helpful recovery button if the link is stale or the host hadn't opened the table yet
      const url = miniAppUrlFor(roomCode);
      const kb = new InlineKeyboard();
      if (url) kb.webApp("🎲 Create This Room", url);
      return ctx.reply(
        `⚠️ Room <code>${roomCode}</code> hasn't been created yet or was already closed.\n\nAsk the host to tap <b>Open New Table</b> first, or tap below to start fresh!`,
        { parse_mode: "HTML", reply_markup: url ? kb : undefined }
      );
    }
  }
  return handleMonopolyEntry(ctx);
});
bot.command("monopoly", (ctx) => handleMonopolyEntry(ctx, (ctx.match || "").trim().toLowerCase().split(/\s+/)[0] || ""));
bot.command("m", (ctx) => handleMonopolyEntry(ctx, (ctx.match || "").trim().toLowerCase().split(/\s+/)[0] || ""));
bot.command("join", (ctx) => handleMonopolyEntry(ctx, "join"));
bot.command("ai", (ctx) => handleMonopolyEntry(ctx, "ai"));
bot.command("board", (ctx) => handleMonopolyEntry(ctx, "board"));
bot.command("reset", (ctx) => handleMonopolyEntry(ctx, "reset"));
bot.command("help", (ctx) => handleMonopolyEntry(ctx, "help"));
bot.command("app", async (ctx) => {
  const url = miniAppUrlFor(ctx.chat.id);
  if (!url) {
    return ctx.reply(
      "🎮 Mini App server is live locally on port <code>3025</code>.\n\nSet <code>MINIAPP_URL=https://your-subdomain</code> in <code>.env</code> (pointed via Cloudflare Tunnel/nginx to <code>http://127.0.0.1:3025</code>) and restart to enable the Telegram Mini App button!",
      { parse_mode: "HTML" }
    );
  }
  return ctx.reply("🎮 <b>Open Desi Monopoly Live Mini App</b> (interactive board + sound effects + AI bots):", {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard().webApp("🚀 Play Desi Monopoly", url),
  });
});

// Inline button callbacks
bot.callbackQuery(/^mp:/, async (ctx) => {
  const data = ctx.callbackQuery.data;
  const chatId = ctx.chat?.id;
  if (!chatId) return ctx.answerCallbackQuery({ text: "Unknown chat.", show_alert: true });
  const chatKey = String(chatId);

  if (chatLocks.has(chatKey)) {
    return ctx.answerCallbackQuery({ text: "Hold on, processing move..." });
  }
  chatLocks.add(chatKey);

  try {
    const userId = String(ctx.from.id);
    const userName = userDisplayName(ctx.from);
    let game = await loadGame(chatKey);

    if (data === "mp:new") {
      game = createGameState(chatKey, userId, userName);
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "New lobby created!" });
      return sendLobby(chatId, game);
    }

    if (!game) {
      return ctx.answerCallbackQuery({ text: "No active game. Send /monopoly!", show_alert: true });
    }

    if (data === "mp:cancel") {
      await deleteGame(chatKey);
      await ctx.answerCallbackQuery({ text: "Lobby cancelled." });
      return bot.api.sendMessage(chatId, "🛑 Desi Monopoly lobby cancelled.");
    }

    if (data === "mp:join") {
      const res = joinGame(game, userId, userName);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "You joined!" });
      return sendLobby(chatId, game);
    }

    if (data === "mp:addai") {
      const res = addAiPlayer(game);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: `${res.aiName} joined!` });
      return sendLobby(chatId, game);
    }

    if (data === "mp:start") {
      const res = startGame(game);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "Game ON!" });
      await sendGameState(chatId, game, "", false);
      await runAiTurnsIfNeeded(chatId, chatKey);
      return;
    }

    if (data.startsWith("mp:deed:")) {
      const idx = Number(data.split(":")[2]);
      const png = await renderPropertyCard(idx, game);
      await ctx.answerCallbackQuery({ text: BOARD[idx]?.name || "Deed" });
      return bot.api.sendPhoto(chatId, new InputFile(png, "deed.png"), {
        caption: `ℹ️ Property Info — <b>${escapeHtml(BOARD[idx]?.name || "")}</b>`,
        parse_mode: "HTML",
      });
    }

    if (data === "mp:assets") {
      const p = getPlayerById(game, userId);
      if (!p) return ctx.answerCallbackQuery({ text: "You're not in this game.", show_alert: true });
      const assets = getPlayerAssets(game, userId);
      const lines = assets.length
        ? assets
            .map(
              (a) =>
                `• ${escapeHtml(a.tile.name)}${
                  a.mortgaged ? " <i>(rent paused)</i>" : a.houses === 5 ? " 🏨" : a.houses > 0 ? ` (${a.houses}🏠)` : ""
                }`
            )
            .join("\n")
        : "<i>No properties yet.</i>";
      await ctx.answerCallbackQuery({ text: `${assets.length} properties` });
      return bot.api.sendMessage(
        chatId,
        `📊 <b>${escapeHtml(p.name)}'s Portfolio</b>\nCash: <b>${formatRupees(p.cash)}</b> | Total Value: <b>${formatRupees(
          getNetWorth(game, p)
        )}</b>${p.jailCards ? ` | VIP Pass: ${p.jailCards}` : ""}\n\n${lines}`,
        { parse_mode: "HTML" }
      );
    }

    if (data === "mp:menu_build") {
      const options = getBuildableTiles(game, userId);
      if (!options.length) {
        return ctx.answerCallbackQuery({ text: "No properties ready to build (need full color set).", show_alert: true });
      }
      const kb = new InlineKeyboard();
      options.slice(0, 6).forEach((o) => {
        kb.text(`🏗️ ${o.name} (${formatRupees(o.cost)})`, `mp:bld:${o.index}`).row();
      });
      await ctx.answerCallbackQuery({ text: "Pick a property" });
      return bot.api.sendMessage(chatId, "🏗️ <b>Choose where to build:</b>", {
        reply_markup: kb,
        parse_mode: "HTML",
      });
    }

    if (data.startsWith("mp:bld:")) {
      const res = buildHouse(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: res.level === 5 ? "Hotel built!" : "House built!" });
      return sendGameState(chatId, game, "", false);
    }

    if (data === "mp:menu_cash") {
      const sellable = getSellableHouseTiles(game, userId);
      const mort = getMortgageableTiles(game, userId);
      const mortgaged = getPlayerAssets(game, userId).filter((a) => a.mortgaged);
      const kb = new InlineKeyboard();
      let count = 0;
      sellable.slice(0, 3).forEach((s) => {
        kb.text(`🔨 Sell House ${s.name} (+${formatRupees(s.refund)})`, `mp:sh:${s.index}`).row();
        count++;
      });
      mort.slice(0, 3).forEach((m) => {
        kb.text(`💸 Pause & Get Cash ${m.tile.name} (+${formatRupees(m.tile.mortgage)})`, `mp:mt:${m.index}`).row();
        count++;
      });
      mortgaged.slice(0, 2).forEach((m) => {
        const cost = Math.ceil((m.tile.mortgage || Math.floor(m.tile.price / 2)) * 1.1);
        kb.text(`✅ Restore Rent ${m.tile.name} (-${formatRupees(cost)})`, `mp:um:${m.index}`).row();
        count++;
      });
      if (!count) {
        return ctx.answerCallbackQuery({ text: "Nothing to sell, pause, or restore right now.", show_alert: true });
      }
      await ctx.answerCallbackQuery({ text: "Cash options" });
      return bot.api.sendMessage(chatId, "💰 <b>Raise Cash or Restore Rent:</b>", {
        reply_markup: kb,
        parse_mode: "HTML",
      });
    }

    if (data.startsWith("mp:sh:")) {
      const res = sellHouse(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "House sold!" });
      return sendGameState(chatId, game, "", false);
    }

    if (data.startsWith("mp:mt:")) {
      const res = mortgageProperty(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: `Got cash loan (+${formatRupees(res.amount)})` });
      return sendGameState(chatId, game, "", false);
    }

    if (data.startsWith("mp:um:")) {
      const res = unmortgageProperty(game, userId, Number(data.split(":")[2]));
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "Rent restored!" });
      return sendGameState(chatId, game, "", false);
    }

    if (data === "mp:roll") {
      const res = rollDice(game, userId);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: `Rolled ${res.dice[0]} + ${res.dice[1]}!` });
      return sendGameState(chatId, game, "", true);
    }

    if (data === "mp:jailpay") {
      const res = payJailFine(game, userId);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "Bail paid — roll now!" });
      return sendGameState(chatId, game, "", false);
    }

    if (data === "mp:jailcard") {
      const res = useJailCard(game, userId);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "Free from THANA!" });
      return sendGameState(chatId, game, "", false);
    }

    if (data === "mp:buy") {
      const res = buyProperty(game, userId);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: `Bought ${res.tile.name}!` });
      return sendGameState(chatId, game, "", false);
    }

    if (data === "mp:skip") {
      const res = declineProperty(game, userId);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "Skipped." });
      return sendGameState(chatId, game, "", false);
    }

    if (data === "mp:end") {
      const res = endTurn(game, userId);
      if (!res.ok) return ctx.answerCallbackQuery({ text: res.error, show_alert: true });
      await saveGame(game);
      await ctx.answerCallbackQuery({ text: "Turn ended!" });
      const next = getCurrentPlayer(game);
      if (next?.isAi && game.status === "playing") {
        // Run AI turn immediately and send ONE clean summary message instead of 2 noisy boards
        await runAiTurnsIfNeeded(chatId, chatKey);
      } else {
        await sendGameState(chatId, game, "", false);
      }
      return;
    }

    await ctx.answerCallbackQuery({ text: "Unknown action." });
  } catch (err) {
    console.error("[DesiMonopoly] Callback error:", err);
    try { await ctx.answerCallbackQuery({ text: "Error processing move.", show_alert: true }); } catch {}
  } finally {
    chatLocks.delete(chatKey);
  }
});

bot.catch((err) => {
  console.error("[DesiMonopoly] Bot error:", err.error || err);
});

process.once("SIGINT", () => bot.stop());
process.once("SIGTERM", () => bot.stop());

await bot.api.setMyCommands([
  { command: "monopoly", description: "Start or view Desi Monopoly" },
  { command: "join", description: "Join the current lobby" },
  { command: "ai", description: "Add an AI bot opponent" },
  { command: "board", description: "Show the live board" },
  { command: "app", description: "Open Mini App (interactive + SFX)" },
  { command: "reset", description: "Reset the current game" },
  { command: "help", description: "Game commands & rules" },
]).catch(() => {});

if (MINIAPP_URL.startsWith("https://")) {
  await bot.api.setChatMenuButton({
    menu_button: {
      type: "web_app",
      text: "Play Monopoly",
      web_app: { url: MINIAPP_URL },
    },
  }).catch((err) => console.warn("[DesiMonopoly] Menu button skipped:", err?.message));
}

startMiniAppServer(Number(process.env.MINIAPP_PORT) || 3025);

console.log("[DesiMonopoly] Starting official Telegram Bot API polling (grammy)...");
await bot.start({
  onStart: (info) => {
    process.env.BOT_USERNAME = info.username;
    console.log(`[DesiMonopoly] Live as @${info.username}!`);
  },
});
