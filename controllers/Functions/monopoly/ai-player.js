// Desi Monopoly — Natural first-person AI brain (port 3010 OpenAI-compatible)
// Produces casual WhatsApp-style reactions about what the AI itself just did.
import axios from "axios";
import {
  BOARD,
  COLOR_GROUPS,
  JAIL_FINE,
  formatRupees,
} from "./board-data.js";
import { getBuildableTiles, getPlayerById } from "./engine.js";

function getOpenAIConfig() {
  const base = (process.env.CUSTOM_OPENAI_BASE_URL || "http://127.0.0.1:3010").replace(/\/+$/, "");
  const key = (process.env.CUSTOM_OPENAI_API_KEY || "").trim();
  const model = (process.env.CUSTOM_OPENAI_MODEL || "deepseek/deepseek-v4.1-flash:free").trim();
  return { url: `${base}/v1/chat/completions`, key, model };
}

async function askLLM(systemPrompt, userPrompt, maxTokens = 65) {
  const { url, key, model } = getOpenAIConfig();
  if (!key) return null;
  try {
    const res = await axios.post(
      url,
      {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: maxTokens,
        temperature: 0.72,
      },
      {
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        timeout: 6500,
      }
    );
    const text = res.data?.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch (err) {
    console.warn("[DesiMonopoly AI] LLM fallback:", err?.response?.status || err?.message);
    return null;
  }
}

// The model writes prose only. Any figure it invents is rejected outright so a
// line can never contradict the real cash/price shown on the board.
const CLAIMED_FIGURE = /[0-9]|₹|\b(?:thousand|lakh|lakhs|crore|hundred|rupees|paisa|rs)\b/i;

function cleanQuip(text) {
  if (!text) return "";
  let s = String(text)
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/[*_#`]/g, "")
    .trim();
  // Reject choppy comma-spam lines or leaked Hindi words so English TTS stays crystal clear
  const commaCount = (s.match(/,/g) || []).length;
  const hasHindiLeak = /\b(arre|arey|beta|yaar|accha|achha|bhai|paisa|vasool|chalta|hai|ek|nahi|kya|abhi|bahut|baap)\b/i.test(s);
  if (commaCount >= 3 || hasHindiLeak || s.length < 4) return "";
  if (CLAIMED_FIGURE.test(s)) return "";
  if (s.length > 120) s = s.slice(0, 117).trim() + "...";
  return s;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function naturalFallback(player, kind, ctx = {}) {
  const tile = ctx.tileName || "this square";
  const price = ctx.price ? formatRupees(ctx.price) : "";
  const lines = {
    buy: {
      ChachaJi: [
        `Locking in ${tile} for ${price}. Solid long term spot.`,
        `Taking ${tile}. Good property at a fair price.`,
      ],
      StartupBro: [
        `Acquired ${tile} for ${price}. Easy win.`,
        `${tile} is mine now. Rent income loading.`,
      ],
      AuntyJi: [
        `Grabbed ${tile} for ${price}. Worth every rupee.`,
        `Nobody else gets ${tile} today. Mine now.`,
      ],
      JugaadKing: [
        `Scooped up ${tile} for ${price}. Smart move.`,
        `${tile} added to the collection. Let the rent roll in.`,
      ],
    },
    skip: {
      ChachaJi: [
        `Passing on ${tile} for now. Keeping cash ready.`,
        `Leaving ${tile} alone. Better deals ahead.`,
      ],
      StartupBro: [
        `Skipping ${tile} to protect my runway.`,
        `Not feeling ${tile} right now. Saving cash.`,
      ],
      AuntyJi: [
        `Too pricey right now. Passing on ${tile}.`,
        `Saving my money instead of buying ${tile}.`,
      ],
      JugaadKing: [
        `Skipping ${tile}. Holding cash for a cleaner set.`,
        `I'll pass on ${tile} this round.`,
      ],
    },
    rent: [
      `Ouch that rent hurt a bit.`,
      `Paying up this round. Next turn I bounce back.`,
      `Fair enough. You got me on that square.`,
    ],
    own: {
      ChachaJi: [
        `Back on my own place. Time to sit and plan.`,
        `My own square. No rent either way. Let me think.`,
      ],
      StartupBro: [
        `Standing on my own turf. Planning the next move.`,
        `My own property. Good spot to build next time.`,
      ],
      AuntyJi: [
        `Home ground dear. Nobody pays me here but I am happy.`,
        `My own place. Safe stop for this turn.`,
      ],
      JugaadKing: [
        `My own square. Time to work out a smarter play.`,
        `On my own ground. No rent here. Thinking ahead.`,
      ],
    },
    generic: [
      `Interesting turn. Let's see how the board shakes out.`,
      `Staying patient and watching the board.`,
      `Playing it cool for now.`,
    ],
  };

  if (kind === "buy" || kind === "skip" || kind === "own") {
    const group = lines[kind][player.name] || lines[kind].ChachaJi;
    return pick(group);
  }
  return pick(lines[kind] || lines.generic);
}

function buildPersonaSystemPrompt(player) {
  return `You are ${player.name} (${player.persona}) playing Monopoly with friends.
Write ONE casual first-person line reacting to what JUST happened to YOU.
Strict rules:
- Use 100% PURE, clear English ONLY. NO Hindi words at all so text-to-speech pronounces every word cleanly.
- Sound like a real friendly person chatting on WhatsApp.
- Avoid commas! Use at most 1 comma total or none at all. Write short crisp sentences.
- NEVER mention money amounts or any numbers. No digits and no number words like thousand lakh or rupees. Talk about the feeling or the plan instead.
- NEVER tell someone else to buy a property that YOU just landed on.
- If you landed on your OWN place, nobody pays you rent and you pay nothing. Never talk about rent or collecting money there.
- Max 13 words. Output ONLY the line with no quotes and no markdown.`;
}

export function shouldAiPayJail(game, player) {
  if (player.jailCards > 0) return "card";
  if (game.turnNumber <= 8 && player.cash >= JAIL_FINE + 2500) return "pay";
  return "roll";
}

export async function decideAiBuy(game, player, tile) {
  const ownedInGroup = tile.group
    ? COLOR_GROUPS[tile.group].members.filter((i) => game.properties[i]?.ownerId === player.id).length
    : 0;
  const reserve = player.cash - tile.price;

  // Smart deterministic Monopoly heuristic
  let buy = reserve >= 1200;
  if (ownedInGroup > 0 && reserve >= 400) buy = true;
  if (tile.type === "railroad" && reserve >= 800) buy = true;
  if (game.turnNumber <= 4 && player.cash >= tile.price) buy = true;

  // First-person reaction written AFTER the decision is locked
  const eventFact = buy
    ? `You decided to BUY ${tile.name} for ${formatRupees(tile.price)}. You have ${formatRupees(reserve)} left.`
    : `You decided to SKIP buying ${tile.name} (${formatRupees(tile.price)}) so you can save your ${formatRupees(player.cash)}.`;

  const raw = await askLLM(buildPersonaSystemPrompt(player), eventFact, 50);
  const quip = cleanQuip(raw) || naturalFallback(player, buy ? "buy" : "skip", { tileName: tile.name, price: tile.price });
  return { buy, quip };
}

export function chooseAiBuilds(game, player) {
  const options = getBuildableTiles(game, player.id);
  const affordable = options.filter((o) => player.cash - o.cost >= 2000);
  if (affordable.length === 0) return [];
  affordable.sort((a, b) => BOARD[b.index].price - BOARD[a.index].price);
  return [affordable[0].index];
}

export async function generateAiQuip(game, player, summaryText) {
  const owner = getPlayerById(game, player.id) || player;
  // Convert third-person log text into clear first-person framing for the LLM
  const normalized = String(summaryText || "")
    .replace(new RegExp(`^[^a-zA-Z0-9]*${owner.name}\\s+`, "i"), "You ")
    .replace(/You's/gi, "your");
  // Landing on your own place means no rent either way — the model gets told so
  const ownPlace = /visited their own|your own/i.test(normalized);
  const fact = ownPlace
    ? `${normalized} Nobody pays you rent and you pay nothing here.`
    : normalized;
  const raw = await askLLM(buildPersonaSystemPrompt(owner), `What just happened: ${fact}`, 48);
  let quip = cleanQuip(raw);
  // Drop any line that still claims rent on an own-place stop
  if (ownPlace && quip && /\b(rent|collect|collecting|charge|charged|paid|pay|income)\b/i.test(quip)) quip = "";
  const kind = ownPlace ? "own" : /rent/i.test(normalized) ? "rent" : "generic";
  return quip || naturalFallback(owner, kind);
}

export async function replyToChat(game, aiPlayer, userName, userText) {
  const sys = `You are ${aiPlayer.name} (${aiPlayer.persona}) chatting with friends inside a live Monopoly game.
Reply directly to ${userName}'s message in ONE short casual sentence.
Rules:
- Use 100% PURE English only (zero Hindi words so text-to-speech reads cleanly).
- Avoid commas! Max 1 comma or none. Max 13 words.
- Sound like a real friendly player teasing or reacting naturally.
- NEVER mention money amounts or any numbers. No digits and no number words like thousand lakh or rupees.
- Output ONLY your reply line, no quotes.`;
  const usr = `${userName} said in table chat: "${String(userText || "").slice(0, 120)}". Reply to that.`;
  const raw = await askLLM(sys, usr, 48);
  return cleanQuip(raw) || `Good one ${userName}. Let the dice decide this round.`;
}
