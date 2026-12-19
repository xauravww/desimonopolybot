# 🎲 Desi Monopoly Bot (`@funwalabot`)

**Indian Edition Monopoly** built for Telegram — playable right inside any group/DM **and** as a full interactive **Telegram Mini App** with real sound effects, free neural English TTS voices, animated tokens, live table chat, an automatic AI Banker, and AI opponents!

- **Telegram Bot:** [`@funwalabot`](https://t.me/funwalabot) (`https://t.me/funwalabot`)
- **Live Mini App:** [`https://funwalabot.bysaurav.com`](https://funwalabot.bysaurav.com)
- **Repository:** `xauravww/desimonopolybot` *(formerly `xauravww/xauravww-tg-userbot`)*

---

## ✨ Features

### 🎮 Two Ways to Play (Same Live Redis Game State)
1. **Telegram Mini App (`miniapp/`):**
   - Full mobile-first **11×11 interactive board** with unique mini hint icons on all 40 squares, houses/multi-hotel badges, owner dots, and custom generated art assets (`assets/monopoly/`).
   - **Animated dice & hopping tokens** synced across all players every `1.5s`.
   - **Synthesized Web Audio SFX** (dice rattle, pawn hops, pass-Chalo chime, cash register, rent drop, build hammer, Lucky/Bonus chimes, Thana siren, winner fanfare).
   - **Free Neural Indian English TTS** (`node-edge-tts` + automatic free Google `en-IN` backup), played through Web Audio API so **every player at the table** hears every move, landing, card, and AI reaction live.
   - **Live Player & AI Table Chat** (`💬`) with quick reaction chips, unread badge, and AI replies.
   - **AI Banker** (`🏦`) tracking Chai Tapri pot, cash in play, places sold, houses, hotels, station/service levels, and paused-rent places.
   - **1-tap Private Room Invites** (`📨 Invite Friend` → `https://t.me/funwalabot?start=join_<roomCode>`) that auto-create the room in Redis and drop friends straight into your lobby.
2. **In-Chat Telegram Bot (`bot.js`, official Bot API via `grammy`):**
   - Works in any DM or group chat with just a `BOT_TOKEN` (no MTProto `API_KEY`/`API_HASH`/`SESSION_STRING` needed).
   - Sends **looping H.264 MP4 board animations** showing the active token hopping with a golden trail and pulsing `<NAME> HERE` beacon, plus **Property Info**, **Kismat**, and **Chanda** cards.

### 🇮🇳 Indian Edition Board & Rules
- **40 Desi Squares:** `CHALO` (`+₹2,000`), `Chandni Chowk` → `Antilia Lane`, `THANA` (Jail), `CHAI TAPRI` (Free Parking pot collecting taxes/fines), `KISMAT` (Lucky Cards), `CHANDA` (Bonus Cards), 4 Train Stations (`Mumbai Local`, `Delhi Metro`, `Vande Bharat`, `Howrah Express`), and 2 Services (`Tata Power`, `Jio Fiber`).
- **Indian "Business" Land-to-Build Rule:** You can **only** build or upgrade when you land on your own place after rolling (no full-color-set wait required).
  - **Color Places:** `1–4 Houses` → `1–4 Hotels` (each extra hotel adds `+40%` rent).
  - **Trains / Stations:** `Platform` (`+₹250`) → `AC Lounge` (`+₹600`) → `Express Line` (`+₹1,100`) → `Bullet Hub` (`+₹1,800`).
  - **Tata Power:** `Substation` → `Solar Plant` → `Smart Grid` → `Power Hub` (`+20× dice` each).
  - **Jio Fiber:** `WiFi Node` → `Fiber Hub` → `5G Tower` → `Cloud Core` (`+20× dice` each).
- **Cash Loans (plain-English UI):** Pause rent on any owned place to get 50% cash immediately; pay back `+10%` later to restore rent.

### 🤖 Smart AI Players
- Add `ChachaJi`, `StartupBro`, `AuntyJi`, or `JugaadKing` to fill any open seat.
- Powered by any **OpenAI-compatible server** (`CUSTOM_OPENAI_BASE_URL`, e.g., local `opencode-wrapper` on port `3010`) with clean pure-English first-person chat, natural TTS voices, and deterministic fallback if offline.

---

## 🛠️ Setup & Run

### 1. Install
```bash
git clone git@github.com:xauravww/desimonopolybot.git
cd desimonopolybot
npm install
```

### 2. Configure `.env`
```env
# Official Telegram Bot API (grammy / bot.js)
BOT_TOKEN=your_botfather_token
MINIAPP_PORT=3025
MINIAPP_URL=https://funwalabot.bysaurav.com

# Local Redis (required for live multiplayer state)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_USERNAME=
REDIS_PASSWORD=

# OpenAI-compatible AI server (optional — falls back to smart heuristics)
CUSTOM_OPENAI_BASE_URL=http://127.0.0.1:3010
CUSTOM_OPENAI_API_KEY=your_key
CUSTOM_OPENAI_MODEL=deepseek/deepseek-v4.1-flash:free
```

### 3. Run (or with PM2)
```bash
# Direct
npm run bot

# Production via PM2
pm2 start bot.js --name funwalabot --time
pm2 save
```

> **Note:** Legacy GramJS userbot (`server.js`) is still kept in the repo for reference, but **`bot.js` (`@funwalabot`)** is the recommended official Bot API entrypoint.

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

## 📁 Project Structure
```text
bot.js                              # Official Telegram Bot API runner (grammy)
assets/monopoly/                    # Custom board centerpiece, lobby & card art
controllers/Functions/monopoly/
  board-data.js                     # 40 Desi squares, decks, upgrade tiers, personas
  engine.js                         # Redis-backed game engine & land-to-build rules
  ai-player.js                      # OpenAI-compatible AI decisions & pure-English chat
  renderer.js                       # @napi-rs/canvas + ffmpeg MP4/PNG renderer
  handler.js                        # Legacy GramJS command/callback adapter
miniapp/
  server.js                         # Express API, initData HMAC auth, TTS cache/failover
  public/
    index.html                      # Mobile-first Telegram Mini App shell
    styles.css                      # Royal teal & parchment tabletop theme
    sfx.js                          # Web Audio API SFX + MP3 TTS queue engine
    app.js                          # Live 11x11 board, chat, AI Banker, room invites
```

---

## 📄 License
ISC
