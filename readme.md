<div align="center">

<img src="docs/screenshots/lobby.png" alt="Desi Monopoly Lobby Banner" width="100%" />

<br />

<img src="assets/monopoly/bot-avatar.png" alt="Desi Monopoly Bot Avatar" width="132" />

# 🎲 Desi Monopoly Bot (`@DesiMonopolyGameBot`)

**Indian Edition Monopoly for Telegram** — play inside any chat **or** launch the full **Telegram Mini App** with real sound effects, free neural English TTS voices, animated token hops, live table chat, an automatic AI Banker, and smart AI players.

[![Telegram Bot](https://img.shields.io/badge/Telegram-%40DesiMonopolyGameBot-26A5E4?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/DesiMonopolyGameBot)
[![Mini App](https://img.shields.io/badge/Live_Mini_App-desi--monopoly.bysaurav.com-D4A037?style=for-the-badge)](https://desi-monopoly.bysaurav.com)
[![Node](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](package.json)

</div>

---

## 🖼️ Visual Showcase

### Live Animated Turn Movement & Active Beacon
<p align="center">
  <img src="docs/screenshots/gameplay.gif" alt="Desi Monopoly Animated Move" width="420" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/board.png" alt="Desi Monopoly Live Board" width="420" />
</p>

### Illustrated Event Cards & Property Info
<p align="center">
  <img src="docs/screenshots/card-kismat.png" alt="Kismat Lucky Card" width="38%" />
  <img src="docs/screenshots/card-chanda.png" alt="Chanda Bonus Card" width="38%" />
  <img src="docs/screenshots/property-card.png" alt="Antilia Lane Property Info Card" width="21%" />
</p>

---

## ✨ Features

### 🎮 Two Ways to Play (Same Live Redis Game State)
- **Interactive Telegram Mini App (`miniapp/`):**
  - Clean mobile-first **11×11 board** with unique mini hint icons on all 40 squares, houses/multi-hotel badges (`H2`–`H4`), owner dots, and bespoke artwork.
  - **Synced animations** (`1.5s` live poll) with spinning dice and hopping tokens across every player's phone/PC.
  - **Web Audio SFX** — dice rattle, pawn hops, pass-Chalo chime, cash register, rent drop, build hammer, Lucky/Bonus chimes, Thana siren, and winner fanfare.
  - **Synced Free Neural TTS** — `node-edge-tts` Indian English voices (with automatic free Google `en-IN` fallback) decoded directly through Web Audio API so **every player** hears moves, landings, cards, and AI reactions live.
  - **Live Table Chat (`💬`)** with 1-tap reaction chips, unread indicator, and natural pure-English AI replies.
  - **AI Banker (`🏦`)** showing Chai Tapri pot, cash in play, places sold, houses, hotels, station/service upgrade levels, and paused-rent places.
  - **1-tap Private Room Invites** (`📨 Invite Friend` → `https://t.me/DesiMonopolyGameBot?start=join_<roomCode>`) that auto-create the room in Redis and drop friends straight into your lobby.
- **In-Chat Telegram Bot (`bot.js`, official Bot API via `grammy`):**
  - Requires only `BOT_TOKEN` from `@BotFather`.
  - Sends looping **H.264 MP4** board animations, **Property Info**, **Kismat**, and **Chanda** cards right inside any group or DM.

### 🇮🇳 Indian Edition Board & Upgrade Rules
- **40 Desi Squares:** `CHALO` (`+₹2,000`), `Chandni Chowk` → `Antilia Lane`, `THANA` (Jail), `CHAI TAPRI` (Free Parking pot), `KISMAT` (Lucky Cards), `CHANDA` (Bonus Cards), 4 Trains, and 2 Services.
- **Indian "Business" Land-to-Build Rule:** Build or upgrade **only** when you land on your own place after rolling (no full-color-set wait required):
  - **Color Places:** `1–4 Houses` → `1–4 Hotels` (each extra hotel adds `+40%` rent).
  - **Trains (`Mumbai Local`, `Delhi Metro`, `Vande Bharat`, `Howrah Express`):** `Platform` (`+₹250`) → `AC Lounge` (`+₹600`) → `Express Line` (`+₹1,100`) → `Bullet Hub` (`+₹1,800`).
  - **Tata Power (`₹750` / level, `+20× dice` each):** `Substation` → `Solar Plant` → `Smart Grid` → `Power Hub`.
  - **Jio Fiber (`₹750` / level, `+20× dice` each):** `WiFi Node` → `Fiber Hub` → `5G Tower` → `Cloud Core`.
- **Plain-English Cash Loans:** Pause rent on an owned place to get `50%` cash instantly; restore rent later for loan `+10%`.

### 🤖 Smart AI Opponents
Fill open seats with **`ChachaJi`**, **`StartupBro`**, **`AuntyJi`**, or **`JugaadKing`** — powered by any OpenAI-compatible server (`CUSTOM_OPENAI_BASE_URL`) with clean pure-English banter and automatic deterministic fallback.

---

## 🛠️ Setup & Run

```bash
git clone git@github.com:xauravww/desimonopolybot.git
cd desimonopolybot
npm install
cp .env.example .env   # add BOT_TOKEN (+ optional AI key)
```

Start locally or with PM2:

```bash
# Direct
npm start

# Production (PM2)
pm2 start bot.js --name desi-monopoly-bot --time
pm2 save
```

*(Requires a running Redis instance at `REDIS_HOST:REDIS_PORT` and `ffmpeg` in `PATH` for MP4 board animations in chat.)*

---

## 🎮 Bot Commands

| Command | Action |
|---|---|
| `/monopoly` or `/m` | Open a new lobby or show the live board |
| `/join` | Join the current lobby |
| `/ai` | Add an AI bot opponent |
| `/board` | Re-send the live animated board |
| `/app` | Open the interactive Mini App with SFX & TTS |
| `/reset` | Clear the current game |
| `/help` | Show commands & rules |

---

## 📁 Structure

```text
bot.js                              # Official Telegram Bot API runner (grammy)
assets/monopoly/                    # Custom board centerpiece, lobby & card artwork
controllers/
  Functions/monopoly/
    board-data.js                   # 40 Desi squares, decks, upgrade tiers, AI personas
    engine.js                       # Redis-backed game engine & land-to-build rules
    ai-player.js                    # OpenAI-compatible AI decisions & chat replies
    renderer.js                     # @napi-rs/canvas + ffmpeg MP4/PNG renderer
  utils/redis.js                    # Shared Redis client
  utils/leaderboard.js              # Global Top 50 (all-time and this week)
miniapp/
  server.js                         # Express API, Telegram initData auth, TTS failover
  public/
    index.html                      # Mobile-first Telegram Mini App shell
    styles.css                      # Royal teal & parchment tabletop theme
    sfx.js                          # Web Audio SFX + MP3 TTS queue engine
    app.js                          # Live 11x11 board, chat, AI Banker, room invites
docs/screenshots/                   # README showcase renders & animated GIF
logs/                               # Event log, one JSON line per event (not in git)
scripts/log-tail.js                 # Read and filter the event log
```

---

## 🕵️ Event Log

Every action, dice roll, move, card, turn change and rupee in or out is
written to `logs/events-YYYY-MM-DD.jsonl`. Each line has `ts` (ms), `time`
(ISO), `seq` and `type`. This lets you see how slow a move was and which two
events fought each other.

Types: `action` (who asked what, status, ms), `ai_step` (bot turn, ms),
`dice`, `move`, `turn`, `money`, `log` (game log line), `save` (Redis write,
ms), `conflict` (two actions on one room at the same time), `error`, and
`client:*` from the phone (`sound`, `sound_dropped`, `state`).

```bash
npm run logs                        # last 100 lines of today
npm run logs -- --type money        # only money in / money out
npm run logs -- --type action --ms  # with the gap since the line before
npm run logs -- --chat ROOM --limit 300
npm run logs -- --day 2026-12-20
```

Live view over HTTP: `GET /api/log?chat=ROOM&type=money&limit=200`. It only
answers on the server itself (`127.0.0.1`). Set `LOG_KEY` in `.env` and add
`&key=...` to open it from another machine. Phones post their own lines to
`POST /api/clientlog`. Set `LOG_DIR` to move the files.

---

## 🏆 Global Leaderboard

Every finished match writes its players to a global Redis leaderboard. The
rank is wins first, then best net worth. Open **🏆 Top 50** in the lobby or
**⋯ → Global Top 50** at any table. Switch between **This Week** (Monday to
Sunday) and **All Time**. Each row shows the player name, wins, games and
best net worth. AI bots share one row per bot name and carry an **AI** badge.

API: `GET /api/leaderboard?period=week` or `?period=all`. It returns the top
50 with `rank`, `name`, `isAi`, `wins`, `games` and `bestNetWorth`.

---

## 📄 License
ISC
