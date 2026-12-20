// Desi Monopoly — Interactive Telegram Mini App Client
(function () {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor?.("#0c3b40"); tg.setBackgroundColor?.("#07262a"); } catch {}
  }

  const params = new URLSearchParams(location.search);
  let chatId = (params.get("chat") || "").trim();
  // Generate & persist a unique shareable private room code when opened without ?chat=
  if (!chatId) {
    chatId = localStorage.getItem("dm_room_code");
    if (!chatId) {
      chatId = "r_" + Math.random().toString(36).slice(2, 8);
      localStorage.setItem("dm_room_code", chatId);
    }
    try {
      const nextUrl = new URL(location.href);
      nextUrl.searchParams.set("chat", chatId);
      history.replaceState(null, "", nextUrl.toString());
    } catch {}
  }

  // Point this browser at another table (also resets the remembered room code)
  function setChatId(code) {
    chatId = code;
    localStorage.setItem("dm_room_code", code);
    try {
      const nextUrl = new URL(location.href);
      nextUrl.searchParams.set("chat", code);
      history.replaceState(null, "", nextUrl.toString());
    } catch {}
  }

  function parseInviteCode(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    // Accept plain codes, ?chat= links and t.me bot invite links (?start=join_CODE)
    const m = s.match(/[?&](?:start|chat)=([^&\s]+)/i);
    if (m) {
      try { s = decodeURIComponent(m[1]); } catch { s = m[1]; }
    }
    s = s.replace(/^join_/i, "");
    return s.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  }

  async function joinByCode(raw) {
    const code = parseInviteCode(raw);
    if (!code) {
      showToast("Enter an invite code first.");
      return;
    }
    if (code === chatId) {
      showToast("You're already at this table.");
      return;
    }
    const prevChat = chatId;
    const prevGame = state.game;
    setChatId(code);
    let data = null;
    try { data = await apiGet("/api/state"); } catch { data = null; }
    if (!data?.state?.exists) {
      // Bad code: stay exactly where the player was instead of stranding them
      setChatId(prevChat);
      state.game = prevGame;
      showToast("No table found for that code.");
      return;
    }
    const myId = data.user?.id || state.user?.id;
    const alreadyIn = (data.state.players || []).some((p) => String(p.id) === String(myId));
    if (data.user) state.user = data.user;
    state.game = null;
    state.lastChatCount = 0;
    state.seenAnnouncements = new Set();
    $("inputJoinCode").value = "";
    await applyState(data.state);
    if (alreadyIn) {
      showToast("Welcome back to the table!");
    } else if (data.state.status === "lobby" && (data.state.players?.length || 0) < 6) {
      await apiAction("join");
      showToast("Table found — you're in!");
    } else {
      showToast("That match already started — you can watch this one.");
    }
  }

  async function leaveTable() {
    if (!state.game?.exists) return;
    const res = await apiAction("leave");
    if (!res?.ok) return;
    state.chatOpen = false;
    $("sheetModal").classList.add("hidden");
    showToast("You left the table.");
    // Move to a fresh personal room so you aren't stuck on the table you left
    setChatId("r_" + Math.random().toString(36).slice(2, 8));
    state.game = null;
    state.lastChatCount = 0;
    state.seenAnnouncements = new Set();
    try {
      const data = await apiGet("/api/state");
      if (data.user) state.user = data.user;
      await applyState(data.state);
    } catch {}
  }

  // Two-tap leave button (native confirm() is blocked in some Telegram webviews)
  function leaveButton(cls) {
    let armed = false;
    let timer = null;
    let btn = null;
    const reset = () => {
      armed = false;
      if (btn) btn.textContent = "🚪 Leave Table";
    };
    btn = makeBtn("🚪 Leave Table", cls, () => {
      sfx()?.click();
      if (!armed) {
        armed = true;
        btn.textContent = "Tap again to leave";
        clearTimeout(timer);
        timer = setTimeout(reset, 4000);
        haptic("warning");
        return;
      }
      clearTimeout(timer);
      leaveTable();
    });
    return btn;
  }

  function inviteDeepLink() {
    const uname = state.config?.botUsername || "DesiMonopolyGameBot";
    return `https://t.me/${uname}?start=${encodeURIComponent(`join_${chatId}`)}`;
  }

  async function ensureRoomExists() {
    if (!state.game?.exists) {
      await apiAction("create");
    }
  }

  async function shareInvite() {
    await ensureRoomExists();
    const deep = inviteDeepLink();
    const msg = "Join my Desi Monopoly table! Tap the link to jump right in.";
    const tgShare = `https://t.me/share/url?url=${encodeURIComponent(deep)}&text=${encodeURIComponent(msg)}`;
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(tgShare);
    } else {
      window.open(tgShare, "_blank", "noopener");
    }
  }

  // Web players share a plain web link, Telegram players share the bot deep link
  function inviteShareableLink() {
    return tg?.initData ? inviteDeepLink() : `${location.origin}/?chat=${encodeURIComponent(chatId)}`;
  }

  async function copyInvite() {
    await ensureRoomExists();
    const link = inviteShareableLink();
    try {
      await navigator.clipboard.writeText(link);
      showToast("Invite link copied!");
    } catch {
      prompt("Share this invite link with your friend:", link);
    }
  }

  // Guest fallback identity when tested outside Telegram
  let guestId = localStorage.getItem("dm_guest_id");
  if (!guestId) {
    guestId = "g_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("dm_guest_id", guestId);
  }
  // Display name — web players set it themselves and can change it any time
  let playerName = (localStorage.getItem("dm_guest_name") || "").trim().slice(0, 18);
  if (playerName === "You") playerName = ""; // legacy default, never chosen

  function setPlayerName(raw) {
    const name = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 18);
    if (name.length < 2) return "";
    playerName = name;
    localStorage.setItem("dm_guest_name", name);
    return name;
  }

  function openNameModal(prefill = "") {
    const input = $("inputName");
    input.value = prefill || playerName || "";
    $("nameModal").classList.remove("hidden");
    setTimeout(() => {
      try { input.focus(); input.select(); } catch {}
    }, 80);
  }

  async function saveName() {
    const name = setPlayerName($("inputName").value);
    if (!name) {
      showToast("Name needs at least 2 characters.");
      return;
    }
    $("nameModal").classList.add("hidden");
    sfx()?.click();
    showToast(`You're playing as ${name}`);
    if (state.game?.exists) await apiAction("rename", { name });
  }

  const state = {
    config: null,
    user: null,
    game: null,
    busy: false,
    lastEventKey: null,
    lastQuipTs: 0,
    seenAnnouncements: new Set(),
    sfxAt: {},
    lastChatCount: 0,
    chatOpen: false,
    pollTimer: null,
    aiTimer: null,
    animating: false,
    diceSettleAt: 0,
    tileEls: new Map(),
    tokenEls: new Map(),
  };

  const DICE_SETTLE_MS = 900; // dice tumble first, then the token walks
  const MOVE_STEP_MS = 210; // time the token takes to travel one tile
  const MOVE_STEP_PAUSE_MS = 75; // little beat between hops

  const $ = (id) => document.getElementById(id);
  const sfx = () => window.dmSfx;

  function haptic(kind = "light") {
    try {
      if (!tg?.HapticFeedback) return;
      if (kind === "success" || kind === "warning" || kind === "error") {
        tg.HapticFeedback.notificationOccurred(kind);
      } else {
        tg.HapticFeedback.impactOccurred(kind);
      }
    } catch {}
  }

  function upgradeTier(tileIndex, targetLevel) {
    const tile = state.config?.board?.[tileIndex];
    if (!tile) return null;
    if (tile.type === "railroad") return state.config?.stationUpgrades?.[targetLevel - 1] || null;
    if (tile.type === "utility") return (state.config?.serviceUpgrades?.[tileIndex] || state.config?.serviceUpgrades?.[12])?.[targetLevel - 1] || null;
    return null;
  }

  function formatBuildingLevel(lvl, tileIndex = null) {
    const n = Number(lvl) || 0;
    if (n <= 0) return "No upgrades";
    const tile = tileIndex !== null ? state.config?.board?.[tileIndex] : null;
    if (tile && (tile.type === "railroad" || tile.type === "utility")) {
      const tier = upgradeTier(tileIndex, n);
      return tier ? `${tier.name} (${n}/4)` : `Upgrade ${n}/4`;
    }
    if (n <= 4) return `${n} ${n === 1 ? "House" : "Houses"}`;
    const h = n - 4;
    return `${h} ${h === 1 ? "Hotel" : "Hotels"}`;
  }

  function formatRupees(n) {
    const neg = n < 0;
    const s = String(Math.abs(Math.round(n)));
    const out = s.length > 3 ? `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${s.slice(-3)}` : s;
    return `${neg ? "-" : ""}₹${out}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2300);
  }

  function apiHeaders() {
    const h = { "Content-Type": "application/json" };
    if (tg?.initData) h["x-tg-init-data"] = tg.initData;
    h["x-player-id"] = guestId;
    h["x-player-name"] = playerName || "Player";
    return h;
  }

  async function apiGet(path) {
    const res = await fetch(`${path}${path.includes("?") ? "&" : "?"}chat=${encodeURIComponent(chatId)}`, {
      headers: apiHeaders(),
    });
    return res.json();
  }

  async function apiAction(action, extra = {}) {
    if (state.busy) return null;
    state.busy = true;
    try {
      const res = await fetch(`/api/action?chat=${encodeURIComponent(chatId)}`, {
        method: "POST",
        headers: apiHeaders(),
        body: JSON.stringify({ action, chatId, ...extra }),
      });
      const data = await res.json();
      if (!data.ok && data.error) {
        showToast(data.error);
        haptic("error");
      }
      if (data.state) await applyState(data.state, action);
      return data;
    } catch {
      showToast("Network error — retrying…");
      return null;
    } finally {
      state.busy = false;
    }
  }

  // Client log: what this phone did and when. It goes to the server in
  // small batches, so we can compare phone time with server time and see a
  // slow move or a sound that got dropped.
  const clientLogQueue = [];
  let clientLogLastFlush = 0;
  function clientLog(type, data = {}) {
    clientLogQueue.push({ type, at: Date.now(), ...data });
    if (clientLogQueue.length > 80) clientLogQueue.shift();
    if (clientLogQueue.length >= 12) flushClientLog();
  }
  function flushClientLog() {
    if (!clientLogQueue.length) return;
    if (Date.now() - clientLogLastFlush < 1500) return;
    clientLogLastFlush = Date.now();
    const events = clientLogQueue.splice(0, clientLogQueue.length);
    try {
      fetch(`/api/clientlog?chat=${encodeURIComponent(chatId)}`, {
        method: "POST",
        headers: apiHeaders(),
        body: JSON.stringify({ events }),
        keepalive: true,
      }).catch(() => {});
    } catch {}
  }
  setInterval(flushClientLog, 5000);

  // Exact 11x11 CSS Grid placement for each square 0..39
  function gridCoord(idx) {
    if (idx === 0) return { col: 11, row: 11, side: "corner" };
    if (idx >= 1 && idx <= 9) return { col: 11 - idx, row: 11, side: "bottom" };
    if (idx === 10) return { col: 1, row: 11, side: "corner" };
    if (idx >= 11 && idx <= 19) return { col: 1, row: 11 - (idx - 10), side: "left" };
    if (idx === 20) return { col: 1, row: 1, side: "corner" };
    if (idx >= 21 && idx <= 29) return { col: 1 + (idx - 20), row: 1, side: "top" };
    if (idx === 30) return { col: 11, row: 1, side: "corner" };
    return { col: 11, row: 1 + (idx - 30), side: "right" };
  }

  function buildBoardDom() {
    const board = $("board");
    const tokenLayer = $("tokenLayer");
    state.tileEls.clear();

    for (const tile of state.config.board) {
      const { col, row, side } = gridCoord(tile.index);
      const el = document.createElement("div");
      el.className = `tile side-${side} type-${tile.type}${side === "corner" ? " corner" : ""}`;
      el.style.gridColumn = String(col);
      el.style.gridRow = String(row);
      el.dataset.idx = String(tile.index);

      const grp = tile.group ? state.config.colorGroups[tile.group] : null;
      const barHtml = grp ? `<div class="color-bar" style="background:${grp.hex}"></div>` : "";
      let tagHtml = "";
      if (tile.type === "kismat") tagHtml = `<span class="tile-tag" style="background:#e67e22">?</span>`;
      else if (tile.type === "chanda") tagHtml = `<span class="tile-tag" style="background:#0f5c63">★</span>`;
      else if (tile.type === "railroad") tagHtml = `<span class="tile-tag" style="background:#334155">${tile.icon || "🚆"}</span>`;
      else if (tile.type === "utility") tagHtml = `<span class="tile-tag" style="background:#2563eb">${tile.icon || "⚡"}</span>`;
      else if (tile.type === "tax") tagHtml = `<span class="tile-tag" style="background:#c62828">${tile.icon || "₹"}</span>`;
      else if (tile.type === "property" && tile.icon) tagHtml = `<span class="tile-mini-icon">${tile.icon}</span>`;

      const short = tile.shortName.replace(/\n/g, "<br>");
      const cornerIcon = side === "corner" && tile.icon ? `<span class="corner-mini-icon">${tile.icon}</span>` : "";
      const price = tile.price ? formatRupees(tile.price) : tile.amount ? formatRupees(tile.amount) : tile.subtitle || "";
      el.innerHTML = `${barHtml}<div class="owner-dot hidden"></div><div class="tile-inner">${cornerIcon}${tagHtml}<div class="tile-label">${short}</div>${price ? `<div class="tile-price">${price}</div>` : ""}</div>`;
      el.addEventListener("click", () => {
        sfx()?.click();
        haptic("light");
        openTileSheet(tile.index);
      });
      board.insertBefore(el, tokenLayer);
      state.tileEls.set(tile.index, el);
    }
    buildDiePips($("die1"));
    buildDiePips($("die2"));
    // Paint the starting faces right away (no roll yet = plain empty boxes)
    setDie($("die1"), Number($("die1").dataset.val) || 1);
    setDie($("die2"), Number($("die2").dataset.val) || 6);
  }

  function buildDiePips(el) {
    el.innerHTML = "";
    for (let i = 0; i < 9; i++) {
      const pip = document.createElement("span");
      pip.className = "pip";
      el.appendChild(pip);
    }
  }

  const PIP_MAP = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };

  function setDie(el, val, spin = false) {
    // Pips are built once per die; the markup ships empty boxes
    if (el.childElementCount !== 9) {
      const pips = [];
      for (let i = 0; i < 9; i++) {
        const pip = document.createElement("span");
        pip.className = "pip";
        pips.push(pip);
      }
      el.replaceChildren(...pips);
    }
    el.dataset.val = String(val);
    el.setAttribute("aria-label", `Dice showing ${val}`);
    const on = new Set(PIP_MAP[val] || [4]);
    [...el.children].forEach((c, i) => c.classList.toggle("on", on.has(i)));
    if (board3dEnabled && board3d) {
      try {
        board3d.setDie(el === $("die1") ? 0 : 1, val, spin);
      } catch {}
    }
    if (spin) {
      el.classList.remove("rolling");
      void el.offsetWidth;
      el.classList.add("rolling");
      // Tokens wait for the dice to finish tumbling before they start moving
      state.diceSettleAt = Date.now() + DICE_SETTLE_MS;
    }
  }

  function waitForDice() {
    const wait = (state.diceSettleAt || 0) - Date.now();
    return wait > 0 ? new Promise((r) => setTimeout(r, wait)) : Promise.resolve();
  }

  function tokenInfo(tokenId) {
    return state.config.tokens.find((t) => t.id === tokenId) || state.config.tokens[0];
  }

  function tileCenterPercent(idx, slot = 0, total = 1) {
    const board = $("board");
    const tileEl = state.tileEls.get(idx);
    if (!board || !tileEl) return { left: 50, top: 50 };
    const b = board.getBoundingClientRect();
    const r = tileEl.getBoundingClientRect();
    if (!b.width || !b.height) return { left: 50, top: 50 };
    const spread = total > 1 ? ((slot - (total - 1) / 2) * 10) : 0;
    const cx = r.left - b.left + r.width / 2 + spread;
    const cy = r.top - b.top + r.height / 2 + (total > 1 && slot % 2 ? 5 : 0);
    return { left: (cx / b.width) * 100, top: (cy / b.height) * 100 };
  }

  function syncTokens(game, overridePos = null) {
    if (board3dEnabled && state.config?.board) {
      try {
        if (!board3d || !board3d.ready) {
          applyBoard3D(true);
        } else {
          // Keep the 3D token on the tile being hopped instead of racing ahead
          const b3Game = overridePos
            ? {
                ...game,
                players: game.players.map((p) =>
                  p.id === overridePos.playerId ? { ...p, pos: overridePos.pos } : p
                ),
              }
            : game;
          board3d.sync(b3Game, state.config.board, state.config.tokens);
        }
      } catch (err) {
        // Never let a 3D glitch freeze the rest of the UI
        console.error("3D sync failed:", err);
      }
    }
    const layer = $("tokenLayer");
    const alive = game.players.filter((p) => !p.bankrupt);
    const aliveIds = new Set(alive.map((p) => p.id));
    for (const [id, el] of state.tokenEls.entries()) {
      if (!aliveIds.has(id)) {
        el.remove();
        state.tokenEls.delete(id);
      }
    }

    const groups = new Map();
    alive.forEach((p) => {
      const pos = overridePos && overridePos.playerId === p.id ? overridePos.pos : p.pos;
      if (!groups.has(pos)) groups.set(pos, []);
      groups.get(pos).push(p);
    });

    for (const [pos, list] of groups.entries()) {
      list.forEach((p, idx) => {
        const tok = tokenInfo(p.tokenId);
        let el = state.tokenEls.get(p.id);
        if (!el) {
          el = document.createElement("div");
          el.className = "token";
          el.style.background = tok.color;
          el.textContent = tok.code;
          layer.appendChild(el);
          state.tokenEls.set(p.id, el);
        }
        el.classList.toggle("active-token", game.currentPlayerId === p.id && game.status === "playing");
        const pt = tileCenterPercent(pos, idx, list.length);
        el.style.left = `${pt.left}%`;
        el.style.top = `${pt.top}%`;
      });
    }
  }

  async function animateHop(game, move) {
    if (!move || move.teleport) {
      syncTokens(game);
      return;
    }
    const dist = (move.toPos - move.fromPos + 40) % 40;
    if (dist <= 0 || dist > 15) {
      syncTokens(game);
      return;
    }
    state.animating = true;
    // Dice first, walk after: the token eases off once the numbers land
    await waitForDice();
    const tokEl = state.tokenEls.get(move.playerId);
    for (let i = 1; i <= dist; i++) {
      const pos = (move.fromPos + i) % 40;
      if (tokEl) tokEl.classList.add("hopping");
      syncTokens(game, { playerId: move.playerId, pos });
      sfx()?.hop(i);
      await new Promise((r) => setTimeout(r, MOVE_STEP_MS));
      if (tokEl) tokEl.classList.remove("hopping");
      await new Promise((r) => setTimeout(r, MOVE_STEP_PAUSE_MS));
    }
    state.animating = false;
    syncTokens(game);
  }

  function updateBoardTiles(game) {
    for (const tile of state.config.board) {
      const el = state.tileEls.get(tile.index);
      if (!el) continue;
      const st = game.properties?.[tile.index];
      el.classList.toggle("active-tile", game.lastHighlight === tile.index);
      el.classList.toggle("mortgaged", Boolean(st?.mortgaged));

      const dot = el.querySelector(".owner-dot");
      if (st?.ownerId) {
        const owner = game.players.find((p) => p.id === st.ownerId);
        if (owner) {
          dot.style.background = tokenInfo(owner.tokenId).color;
          dot.classList.remove("hidden");
        }
      } else {
        dot.classList.add("hidden");
      }

      const bar = el.querySelector(".color-bar");
      if (bar) {
        const lvl = st?.houses || 0;
        if (lvl >= 5) {
          const h = lvl - 4;
          bar.innerHTML = `<span class="hotel-dot">${h > 1 ? `×${h}` : ""}</span>`;
        } else if (lvl > 0) {
          bar.innerHTML = `<span class="house-dot"></span>`.repeat(lvl);
        } else {
          bar.innerHTML = "";
        }
      }

      const priceEl = el.querySelector(".tile-price");
      if (priceEl && tile.price) {
        priceEl.textContent = st?.mortgaged ? "PAUSED" : formatRupees(tile.price);
      }
    }
  }

  function renderLobby(game) {
    $("lobbyView").classList.remove("hidden");
    $("gameView").classList.add("hidden");
    $("turnPill").textContent = game.exists ? `${game.players.length}/6 players in lobby` : "New table ready";

    const seats = $("lobbySeats");
    seats.innerHTML = "";
    const players = game.exists ? game.players : [];
    for (let i = 0; i < 6; i++) {
      const p = players[i];
      const div = document.createElement("div");
      if (p) {
        const tok = tokenInfo(p.tokenId);
        div.className = "seat";
        div.innerHTML = `<div class="seat-dot" style="background:${tok.color}">${tok.code}</div><div><div class="seat-name">${p.name}</div><div class="seat-meta">${p.isAi ? "AI BOT" : tok.label}</div></div>`;
      } else {
        div.className = "seat empty";
        div.textContent = "OPEN SEAT";
      }
      seats.appendChild(div);
    }

    const controls = $("lobbyControls");
    controls.innerHTML = "";
    if (!game.exists) {
      controls.appendChild(makeBtn("🎲 Open New Table", "btn-primary btn-span2", () => { sfx()?.click(); apiAction("create"); }));
      return;
    }
    const alreadyIn = players.some((p) => p.id === state.user.id);
    if (!alreadyIn) {
      controls.appendChild(makeBtn("🙋 Join Game", "btn-emerald btn-span2", () => { sfx()?.click(); apiAction("join"); }));
    } else {
      controls.appendChild(leaveButton("btn-ghost btn-span2"));
    }
    controls.appendChild(makeBtn("📨 Invite Friend", "btn-primary", () => { sfx()?.click(); shareInvite(); }));
    controls.appendChild(makeBtn("🤖 + AI Bot", "btn-ghost", () => { sfx()?.click(); apiAction("addai"); }, players.length >= 6));
    controls.appendChild(makeBtn("📋 Copy Link", "btn-ghost", () => { sfx()?.click(); copyInvite(); }));
    controls.appendChild(makeBtn("🏆 Top 50", "btn-ghost", () => { sfx()?.click(); openLeaderboardSheet(); }));
    controls.appendChild(makeBtn("🚀 Start Game", "btn-emerald", () => { sfx()?.win(); apiAction("start"); }, players.length < 2));
  }

  function renderGame(game) {
    $("lobbyView").classList.add("hidden");
    $("gameView").classList.remove("hidden");

    const cur = game.players.find((p) => p.id === game.currentPlayerId);
    $("turnPill").textContent = game.status === "finished"
      ? "Game Over!"
      : `Turn ${game.turnNumber} • ${cur?.name || "—"}${cur?.isAi ? " (AI)" : ""}`;
    $("potBadge").textContent = `☕ POT ${formatRupees(game.pot)}`;

    renderDebt(game);

    if (game.lastDice?.length === 2) {
      setDie($("die1"), game.lastDice[0]);
      setDie($("die2"), game.lastDice[1]);
    }

    updateBoardTiles(game);

    // Update Active Tile Spotlight bar (huge readability win on mobile!)
    const spot = $("spotlightBar");
    const spotIdx = typeof game.lastHighlight === "number" ? game.lastHighlight : (cur?.pos ?? 0);
    const spotTile = state.config.board[spotIdx];
    if (spotTile && spot) {
      const grp = spotTile.group ? state.config.colorGroups[spotTile.group] : null;
      const st = game.properties?.[spotTile.index];
      const owner = st ? game.players.find((p) => p.id === st.ownerId) : null;
      const swatch = grp ? grp.hex : spotTile.type === "railroad" ? "#334155" : spotTile.type === "utility" ? "#2563eb" : spotTile.type === "kismat" ? "#e67e22" : spotTile.type === "chanda" ? "#0f5c63" : spotTile.type === "tax" ? "#c62828" : "#1b8a5a";
      let sub = spotTile.subtitle || "";
      if (spotTile.price) {
        if (owner) {
          const lvl = st.houses || 0;
          const status = st.mortgaged ? "Paused" : lvl > 0 ? formatBuildingLevel(lvl, spotTile.index) : "Owned";
          sub = `${owner.name} • ${status}`;
        } else {
          sub = `For sale • ${formatRupees(spotTile.price)}`;
        }
      } else if (spotTile.amount) {
        sub = `Pay ${formatRupees(spotTile.amount)} to Chai Tapri pot`;
      }
      spot.innerHTML = `<div class="spot-left"><span class="spot-icon-box" style="background:${swatch}">${spotTile.icon || "•"}</span><div style="min-width:0"><div class="spot-title">${spotTile.name}</div><div class="spot-sub">${sub}</div></div></div><span class="spot-cta">INFO</span>`;
      spot.onclick = () => { sfx()?.click(); openTileSheet(spotTile.index); };
      spot.classList.remove("hidden");
    }

    // Unified clean Status + AI Chat card (tap to view full activity log)
    const statusCard = $("statusCard");
    if (statusCard) {
      let mainLine = game.lastLog?.[0] || "Tap any square for its details.";
      let subLine = "";
      if (game.status === "playing") {
        if (game.lastQuip?.text) {
          subLine = `${game.lastQuip.name}: "${game.lastQuip.text}"`;
        } else if (cur?.isAi) {
          subLine = `${cur.name} is taking their turn...`;
        } else if (!game.isMyTurn) {
          subLine = `Waiting for ${cur?.name || "player"} to move.`;
        } else if (game.pendingBuy !== null) {
          const t = state.config.board[game.pendingBuy];
          subLine = `Tap Buy to own ${t.name} or Skip to save cash.`;
        } else if (game.players.find((p) => p.id === state.user.id)?.inJail && !game.hasRolled) {
          subLine = `Roll doubles, pay ₹500 bail, or use a VIP Pass.`;
        } else if (!game.hasRolled || game.canRollAgain) {
          subLine = game.canRollAgain ? `Doubles! You get a bonus roll.` : `Tap Roll Dice below to move.`;
        } else {
          subLine = `Build properties or tap End Turn.`;
        }
      }
      statusCard.innerHTML = `<div class="status-body"><div class="status-main">${mainLine.replace(/</g, "&lt;")}</div>${subLine ? `<div class="status-sub">${subLine.replace(/</g, "&lt;")}</div>` : ""}</div><span class="status-pill">LOG</span>`;
      statusCard.onclick = () => { sfx()?.click(); openLogSheet(); };
      statusCard.classList.remove("hidden");
    }

    // Scoreboard strip
    const strip = $("playersStrip");
    strip.innerHTML = "";
    game.players.forEach((p) => {
      const tok = tokenInfo(p.tokenId);
      const card = document.createElement("div");
      card.className = `p-card${p.id === game.currentPlayerId && game.status === "playing" ? " active" : ""}${p.bankrupt ? " bankrupt" : ""}`;
      const badge = p.bankrupt ? `<span class="p-tag jail">OUT</span>` : p.inJail ? `<span class="p-tag jail">THANA</span>` : p.isAi ? `<span class="p-tag">AI</span>` : "";
      card.innerHTML = `<div class="p-tok" style="background:${tok.color}">${tok.code}</div><div class="p-info"><div class="p-name">${p.name} ${badge}</div><div class="p-cash">${p.bankrupt ? "BANKRUPT" : formatRupees(p.cash)}</div><div class="p-meta">${p.propCount} ${p.propCount === 1 ? "place" : "places"} • Total ${formatRupees(p.netWorth)}</div></div>`;
      strip.appendChild(card);
    });

    // Action dock
    const dock = $("actionDock");
    dock.innerHTML = "";
    if (game.status === "finished") {
      const winner = game.players.find((p) => p.id === game.winnerId);
      $("winnerName").textContent = winner?.name || "—";
      $("winnerStats").textContent = winner ? `Total Value: ${formatRupees(winner.netWorth)} • ${winner.propCount} places` : "";
      $("winnerModal").classList.remove("hidden");
      dock.appendChild(makeBtn("🔄 New Game", "btn-primary btn-span2", () => { $("winnerModal").classList.add("hidden"); apiAction("new"); }));
      return;
    }
    $("winnerModal").classList.add("hidden");

    if (game.pendingDebt) {
      const d = game.pendingDebt;
      dock.appendChild(
        makeBtn(
          d.isMine
            ? `🧾 Settling ${formatRupees(d.amount)} — tap above (${d.secondsLeft}s)`
            : `⏳ ${d.playerName} is settling ${formatRupees(d.amount)} (${d.secondsLeft}s)`,
          "btn-ghost btn-span2",
          () => {},
          true
        )
      );
      return;
    }

    if (cur?.isAi) {
      dock.appendChild(makeBtn(`🤖 ${cur.name} is thinking…`, "btn-ghost btn-span2", () => {}, true));
      return;
    }

    if (!game.isMyTurn) {
      dock.appendChild(makeBtn(`Waiting for ${cur?.name || "player"}…`, "btn-ghost btn-span2", () => {}, true));
      return;
    }

    if (game.pendingBuy !== null) {
      const tile = state.config.board[game.pendingBuy];
      dock.appendChild(makeBtn(`🏠 Buy ${formatRupees(tile.price)}`, "btn-emerald", () => { sfx()?.buy(); haptic("success"); apiAction("buy"); }));
      dock.appendChild(makeBtn("⏭ Skip", "btn-ghost", () => { sfx()?.click(); apiAction("skip"); }));
      dock.appendChild(makeBtn(`ℹ️ ${tile.name} Info`, "btn-primary btn-span2", () => { sfx()?.click(); openTileSheet(tile.index); }));
      return;
    }

    const me = game.players.find((p) => p.id === state.user.id);
    if (me?.inJail && !game.hasRolled) {
      dock.appendChild(makeBtn("🎲 Roll Double", "btn-primary", () => triggerRoll()));
      dock.appendChild(makeBtn("💸 Pay ₹500", "btn-danger", () => { sfx()?.rent(); apiAction("jailpay"); }, me.cash < 500));
      if (me.jailCards > 0) dock.appendChild(makeBtn("🎟 Use VIP Pass", "btn-emerald btn-span2", () => { sfx()?.kismat(); apiAction("jailcard"); }));
    } else if (!game.hasRolled || game.canRollAgain) {
      dock.appendChild(makeBtn(game.canRollAgain ? "🎲 Bonus Roll!" : "🎲 Roll Dice", "btn-primary btn-span2", () => triggerRoll()));
    } else {
      // If standing on your own place (color, station, or service) after rolling, show direct Build / Upgrade button!
      const standingTile = me ? state.config.board[me.pos] : null;
      const standingProp = standingTile ? game.properties?.[standingTile.index] : null;
      const isMyUpgradeable = Boolean(
        standingTile &&
        (standingTile.type === "property" || standingTile.type === "railroad" || standingTile.type === "utility") &&
        standingProp &&
        String(standingProp.ownerId) === String(me.id) &&
        !standingProp.mortgaged
      );
      if (isMyUpgradeable && game.hasRolled) {
        const lvl = standingProp.houses || 0;
        const maxLvl = standingTile.type === "property" ? 8 : 4;
        if (lvl < maxLvl) {
          let nextName = "";
          let cost = 0;
          let icon = "🏗️";
          if (standingTile.type === "property") {
            const grp = state.config.colorGroups[standingTile.group];
            const nextLvl = lvl + 1;
            icon = nextLvl >= 5 ? "🏨" : "🏗️";
            nextName = nextLvl <= 4 ? `House #${nextLvl}` : `Hotel #${nextLvl - 4}`;
            cost = grp.houseCost;
          } else {
            const tier = upgradeTier(standingTile.index, lvl + 1);
            icon = standingTile.icon || "⬆️";
            nextName = tier ? tier.name : `Upgrade #${lvl + 1}`;
            cost = tier ? tier.cost : 750;
          }
          const canAfford = me.cash >= cost;
          dock.appendChild(makeBtn(
            canAfford ? `${icon} ${standingTile.type === "property" ? "Add" : "Upgrade:"} ${nextName} (${formatRupees(cost)})` : `${icon} Need ${formatRupees(cost)}`,
            "btn-primary",
            () => { sfx()?.build(); haptic("medium"); apiAction("build", { tileIndex: standingTile.index }); },
            !canAfford
          ));
          dock.appendChild(makeBtn("✅ End Turn", "btn-emerald", () => { sfx()?.click(); apiAction("end"); }));
        } else {
          dock.appendChild(makeBtn(`✅ End Turn (Maxed)`, "btn-emerald btn-span2", () => { sfx()?.click(); apiAction("end"); }));
        }
      } else {
        dock.appendChild(makeBtn("✅ End Turn", "btn-emerald btn-span2", () => { sfx()?.click(); apiAction("end"); }));
      }
    }

    const hasBuild = (game.myActions?.buildable?.length || 0) + (game.myActions?.nonBuildableOwned?.length || 0) + (game.myActions?.maxedOwned?.length || 0) > 0;
    const hasCash = (game.myActions?.mortgageable?.length || 0) + (game.myActions?.sellable?.length || 0) + (game.myActions?.mortgaged?.length || 0) > 0;
    const bCount = game.myActions?.buildable?.length || 0;
    dock.appendChild(makeBtn(`🏗️ Build${bCount ? ` (${bCount})` : ""}`, "btn-ghost", () => openBuildSheet(), !hasBuild));
    dock.appendChild(makeBtn("💰 Cash", "btn-ghost", () => openCashSheet(), !hasCash));
  }

  function makeBtn(label, cls, onClick, disabled = false) {
    const b = document.createElement("button");
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.disabled = disabled;
    b.addEventListener("click", onClick);
    return b;
  }

  async function triggerRoll() {
    sfx()?.diceRoll();
    haptic("medium");
    setDie($("die1"), 1 + Math.floor(Math.random() * 6), true);
    setDie($("die2"), 1 + Math.floor(Math.random() * 6), true);
    await apiAction("roll");
  }

  function showEventCard(card) {
    const isK = card.deck === "kismat";
    const drawer = state.game?.players?.find((p) => p.id === card.playerId);
    const whoText = drawer
      ? (drawer.id === state.user?.id ? "You drew this" : `${drawer.name}${drawer.isAi ? " (AI)" : ""} drew this`)
      : "";
    $("eventArt").src = isK ? "/assets/card-kismat.png" : "/assets/card-chanda.png";
    $("eventBadge").textContent = isK ? "KISMAT CARD" : "CHANDA CARD";
    $("eventBadge").className = `event-badge${isK ? " kismat" : ""}`;
    $("eventWho").textContent = whoText;
    $("eventTitle").textContent = card.title;
    $("eventText").textContent = card.text;
    $("eventModal").classList.remove("hidden");
    // The card sound waits its turn, so it never talks over a move sound.
    queueSfx(() => (isK ? sfx()?.kismat() : sfx()?.chanda()), 900, isK ? "kismat" : "chanda");
  }

  function renderDebt(game) {
    const modal = $("debtModal");
    if (!modal) return;
    const debt = game?.pendingDebt;
    if (!debt || !debt.isMine || game.status !== "playing") {
      modal.classList.add("hidden");
      return;
    }
    const acts = game.myActions || {};
    const sellable = acts.sellable || [];
    const mortgageable = (acts.mortgageable || []).filter((m) => !sellable.some((s) => s.index === m.index));
    const content = $("debtContent");

    content.innerHTML = "";
    const title = document.createElement("h2");
    title.className = "debt-title";
    title.textContent = `Need ${formatRupees(debt.amount)}`;
    content.appendChild(title);

    const sub = document.createElement("p");
    sub.className = "debt-sub";
    sub.textContent = sellable.length || mortgageable.length
      ? `Sell a building or pause rent to raise the cash. The bank settles it in ${debt.secondsLeft}s if you do nothing.`
      : "No assets left to sell. Declare bankruptcy to end your game.";
    content.appendChild(sub);

    const list = document.createElement("div");
    list.className = "debt-list";
    sellable.forEach((s) => {
      list.appendChild(
        makeBtn(`🔨 Sell ${s.label} on ${s.name} (+${formatRupees(s.refund)})`, "btn-ghost btn-block", () => {
          sfx()?.click();
          haptic("light");
          apiAction("sellhouse", { tileIndex: s.index });
        })
      );
    });
    mortgageable.forEach((m) => {
      list.appendChild(
        makeBtn(`💸 Pause rent on ${m.name} (+${formatRupees(m.mortgage)})`, "btn-ghost btn-block", () => {
          sfx()?.click();
          haptic("light");
          apiAction("mortgage", { tileIndex: m.index });
        })
      );
    });
    content.appendChild(list);

    content.appendChild(
      makeBtn("🏳️ Declare Bankrupt", "btn-danger btn-block", () => {
        sfx()?.rent();
        haptic("error");
        apiAction("declarebankrupt");
      })
    );

    modal.classList.remove("hidden");
  }

  function openTileSheet(idx) {
    const tile = state.config.board[idx];
    const game = state.game;
    const grp = tile.group ? state.config.colorGroups[tile.group] : null;
    const headerBg = grp ? grp.hex : tile.type === "railroad" ? "#334155" : tile.type === "utility" ? "#1d4ed8" : "#0f5c63";
    const st = game?.properties?.[idx];
    const owner = st ? game.players.find((p) => p.id === st.ownerId) : null;

    let rowsHtml = "";
    if (tile.type === "property") {
      rowsHtml = [
        ["Buy Price", formatRupees(tile.price)],
        ["Normal Rent", formatRupees(tile.rent[0])],
        ["Own Full Color (2×)", formatRupees(tile.rent[0] * 2)],
        ["1 House", formatRupees(tile.rent[1])],
        ["2 Houses", formatRupees(tile.rent[2])],
        ["3 Houses", formatRupees(tile.rent[3])],
        ["4 Houses", formatRupees(tile.rent[4])],
        ["Hotel", formatRupees(tile.rent[5])],
        ["Cost to Build 1 House", formatRupees(grp.houseCost)],
        ["Cash Loan (pauses rent)", formatRupees(tile.mortgage)],
      ].map(([k, v]) => `<div class="deed-row"><span>${k}</span><strong>${v}</strong></div>`).join("");
    } else if (tile.type === "railroad") {
      rowsHtml = [
        ["Buy Price", formatRupees(tile.price)],
        ["1 Station", formatRupees(250)],
        ["2 Stations", formatRupees(500)],
        ["3 Stations", formatRupees(1000)],
        ["4 Stations", formatRupees(2000)],
        ...(state.config.stationUpgrades || []).map((u) => [`Lv${u.level} ${u.name} (${formatRupees(u.cost)})`, `+${formatRupees(u.rentBonus)}`]),
        ["Cash Loan (pauses rent)", formatRupees(tile.mortgage)],
      ].map(([k, v]) => `<div class="deed-row"><span>${k}</span><strong>${v}</strong></div>`).join("");
    } else if (tile.type === "utility") {
      const tiers = state.config.serviceUpgrades?.[tile.index] || [];
      rowsHtml = [
        ["Buy Price", formatRupees(tile.price)],
        ["1 Service", "40× Dice"],
        ["2 Services", "100× Dice"],
        ...tiers.map((u) => [`Lv${u.level} ${u.name} (${formatRupees(u.cost)})`, `+${u.multBonus}× Dice`]),
        ["Cash Loan (pauses rent)", formatRupees(tile.mortgage)],
      ].map(([k, v]) => `<div class="deed-row"><span>${k}</span><strong>${v}</strong></div>`).join("");
    } else {
      rowsHtml = `<p style="margin:4px 0;font-size:14px">${tile.subtitle || tile.name}</p>`;
    }

    const ownerLine = tile.price
      ? `<div class="deed-row"><span>Owner</span><strong>${owner ? `${owner.name}${st.mortgaged ? " (Rent Paused)" : ""}` : "For sale"}</strong></div>${owner ? `<div class="deed-row"><span>Upgrades</span><strong>${formatBuildingLevel(st.houses, idx)}</strong></div>` : ""}`
      : "";

    const typeLabel = grp ? grp.label : tile.type === "railroad" ? "Station" : tile.type === "utility" ? "Service" : tile.type === "kismat" ? "Lucky Card" : tile.type === "chanda" ? "Bonus Card" : tile.type;
    $("sheetContent").innerHTML = `
      <div class="deed-header" style="background:${headerBg}">
        <small>${typeLabel}</small>
        <h3>${tile.icon ? `${tile.icon} ` : ""}${tile.name}</h3>
      </div>
      <div class="deed-body">${rowsHtml}${ownerLine}</div>
    `;
    // Quick contextual actions right inside the deed sheet if it's yours!
    const bodyEl = $("sheetContent").querySelector(".deed-body");
    if (owner && owner.id === state.user?.id && bodyEl) {
      const canBuild = game.myActions?.buildable?.find((b) => b.index === idx);
      const canMort = game.myActions?.mortgageable?.find((m) => m.index === idx);
      const canRedeem = game.myActions?.mortgaged?.find((m) => m.index === idx);
      if (canBuild) {
        bodyEl.appendChild(makeBtn(`🏗️ Build (${formatRupees(canBuild.cost)})`, "btn-emerald btn-block", () => {
          sfx()?.build();
          $("sheetModal").classList.add("hidden");
          apiAction("build", { tileIndex: idx });
        }));
      } else if (!st.mortgaged && (st.houses || 0) < (tile.type === "property" ? 8 : 4)) {
        const tip = document.createElement("div");
        tip.className = "bank-note";
        tip.textContent = tile.type === "property"
          ? "Land on this place on your turn to build a House or Hotel here."
          : "Land on this place on your turn to upgrade it for higher rent.";
        bodyEl.appendChild(tip);
      }
      if (canMort) {
        bodyEl.appendChild(makeBtn(`💸 Pause & Get Cash (+${formatRupees(canMort.mortgage)})`, "btn-danger btn-block", () => {
          sfx()?.rent();
          $("sheetModal").classList.add("hidden");
          apiAction("mortgage", { tileIndex: idx });
        }));
      }
      if (canRedeem) {
        bodyEl.appendChild(makeBtn(`✅ Restore Rent (-${formatRupees(canRedeem.redeemCost)})`, "btn-emerald btn-block", () => {
          sfx()?.buy();
          $("sheetModal").classList.add("hidden");
          apiAction("unmortgage", { tileIndex: idx });
        }));
      }
    }
    $("sheetModal").classList.remove("hidden");
  }

  function openBuildSheet() {
    const items = state.game?.myActions?.buildable || [];
    const maxed = state.game?.myActions?.maxedOwned || [];
    const nonBuild = state.game?.myActions?.nonBuildableOwned || [];
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0f5c63"><small>Land-to-Build Rule</small><h3>Build Houses & Hotels</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";

    if (items.length) {
      const lbl = document.createElement("div");
      lbl.className = "sheet-section-lbl";
      lbl.textContent = "Ready to build right here";
      body.appendChild(lbl);
      items.forEach((it) => {
        const row = document.createElement("div");
        row.className = "list-item";
        row.innerHTML = `<div style="display:flex;align-items:center;gap:8px;min-width:0"><span class="spot-icon-box" style="width:30px;height:30px;font-size:15px;background:${it.color}">${it.icon || "🏠"}</span><div><strong>${it.name}</strong><div style="font-size:11px;color:#5d6a78">${it.currentLabel || formatBuildingLevel(it.houses)} → ${it.nextLabel}</div></div></div>`;
        row.appendChild(makeBtn(`+ ${formatRupees(it.cost)}`, "btn-emerald", () => {
          sfx()?.build();
          haptic("medium");
          $("sheetModal").classList.add("hidden");
          apiAction("build", { tileIndex: it.index });
        }));
        body.appendChild(row);
      });
    } else {
      const note = document.createElement("div");
      note.className = "bank-note";
      note.textContent = "Land on one of your own places (color, station, or service) after rolling to upgrade it for higher rent.";
      body.appendChild(note);
    }

    if (maxed.length) {
      const lbl = document.createElement("div");
      lbl.className = "sheet-section-lbl";
      lbl.textContent = "Maxed out (4 Hotels)";
      body.appendChild(lbl);
      maxed.forEach((m) => {
        const row = document.createElement("div");
        row.className = "list-item";
        row.innerHTML = `<strong>${m.icon} ${m.name}</strong><span style="font-size:11px;font-weight:800;color:#c62828">🏨 ${m.label || "4 Hotels"}</span>`;
        body.appendChild(row);
      });
    }

    if (nonBuild.length) {
      const lbl = document.createElement("div");
      lbl.className = "sheet-section-lbl";
      lbl.textContent = "No houses allowed here";
      body.appendChild(lbl);
      nonBuild.forEach((m) => {
        const row = document.createElement("div");
        row.className = "list-item";
        row.innerHTML = `<div><strong>${m.icon} ${m.name}</strong><div style="font-size:10.5px;color:#5d6a78">Rent rises automatically when you own more ${m.type === "railroad" ? "stations" : "services"}</div></div>`;
        body.appendChild(row);
      });
    }

    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
  }

  function openBankSheet() {
    const b = state.game?.bankStats;
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0c3b40"><small>Automatic Game Bank</small><h3>🏦 AI Banker</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";
    if (!b) {
      body.innerHTML = `<div class="bank-note">Start a game to see live bank stats. AI Banker handles all cash, rent, salaries, taxes, and loans automatically!</div>`;
    } else {
      body.innerHTML = `
        <div class="bank-grid">
          <div class="bank-stat"><div class="bank-stat-val">${formatRupees(b.pot)}</div><div class="bank-stat-lbl">Chai Tapri Pot</div></div>
          <div class="bank-stat"><div class="bank-stat-val">${formatRupees(b.cashInPlay)}</div><div class="bank-stat-lbl">Cash in Play</div></div>
          <div class="bank-stat"><div class="bank-stat-val">${b.soldPlaces}/${b.totalPlaces}</div><div class="bank-stat-lbl">Places Sold</div></div>
          <div class="bank-stat"><div class="bank-stat-val">${b.housesBuilt} / ${b.hotelsBuilt}</div><div class="bank-stat-lbl">Houses / Hotels</div></div>
          <div class="bank-stat"><div class="bank-stat-val">${b.upgradesBuilt || 0}</div><div class="bank-stat-lbl">Station/Service Lv</div></div>
          <div class="bank-stat"><div class="bank-stat-val">${b.pausedPlaces}</div><div class="bank-stat-lbl">Rent Paused</div></div>
        </div>
        <div class="bank-note">No human banker needed. The AI Banker automatically pays ₹2,000 when you pass Chalo, collects taxes into the Chai Tapri pot, handles cash loans, and settles rent instantly.</div>
      `;
    }
    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
  }

  function renderChatMessages() {
    const listEl = $("chatListEl");
    if (!listEl) return;
    const msgs = state.game?.chatMessages || [];
    if (!msgs.length) {
      listEl.innerHTML = `<div class="bank-note" style="text-align:center">No messages yet. Say hi to friends or tease the AI!</div>`;
      return;
    }
    listEl.innerHTML = msgs.map((m) => {
      const isMe = m.senderId === state.user?.id;
      const safe = String(m.text || "").replace(/</g, "&lt;");
      return `<div class="chat-msg${isMe ? " me" : ""}"><div class="chat-msg-name">${m.name}${m.isAi ? " (AI)" : ""}</div>${safe}</div>`;
    }).join("");
    listEl.scrollTop = listEl.scrollHeight;
  }

  function openChatSheet() {
    state.chatOpen = true;
    $("chatDot")?.classList.add("hidden");
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0f5c63"><small>Live Table</small><h3>💬 Player & AI Chat</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";

    const listEl = document.createElement("div");
    listEl.id = "chatListEl";
    listEl.className = "chat-list";
    body.appendChild(listEl);

    const chips = document.createElement("div");
    chips.className = "chat-chips";
    ["Nice roll!", "Pay up!", "Lucky!", "GG", "Watch out!", "Good game!"].forEach((txt) => {
      const c = document.createElement("button");
      c.type = "button";
      c.className = "chip-btn";
      c.textContent = txt;
      c.addEventListener("click", () => {
        sfx()?.click();
        apiAction("chat", { text: txt });
      });
      chips.appendChild(c);
    });
    body.appendChild(chips);

    const form = document.createElement("form");
    form.className = "chat-form";
    form.innerHTML = `<input class="chat-input" type="text" maxlength="160" placeholder="Type a message..." /><button type="submit" class="btn btn-primary" style="padding:10px 14px">Send</button>`;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = form.querySelector("input");
      const val = (inp.value || "").trim();
      if (!val) return;
      inp.value = "";
      sfx()?.click();
      apiAction("chat", { text: val });
    });
    body.appendChild(form);

    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
    renderChatMessages();
  }

  function openCashSheet() {
    const a = state.game?.myActions || {};
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0c3b40"><small>Need Money?</small><h3>Raise Cash or Restore Rent</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";
    (a.sellable || []).forEach((it) => {
      const row = document.createElement("div");
      row.className = "list-item";
      row.innerHTML = `<div><strong>${it.name}</strong><div style="font-size:11px;color:#5d6a78">Sell 1 house • Get half back</div></div>`;
      row.appendChild(makeBtn(`+${formatRupees(it.refund)}`, "btn-primary", () => { sfx()?.buy(); $("sheetModal").classList.add("hidden"); apiAction("sellhouse", { tileIndex: it.index }); }));
      body.appendChild(row);
    });
    (a.mortgageable || []).forEach((it) => {
      const row = document.createElement("div");
      row.className = "list-item";
      row.innerHTML = `<div><strong>${it.name}</strong><div style="font-size:11px;color:#5d6a78">Get 50% cash • Rent pauses</div></div>`;
      row.appendChild(makeBtn(`+${formatRupees(it.mortgage)}`, "btn-danger", () => { sfx()?.rent(); $("sheetModal").classList.add("hidden"); apiAction("mortgage", { tileIndex: it.index }); }));
      body.appendChild(row);
    });
    (a.mortgaged || []).forEach((it) => {
      const row = document.createElement("div");
      row.className = "list-item";
      row.innerHTML = `<div><strong>${it.name}</strong><div style="font-size:11px;color:#5d6a78">Pay back (+10%) • Rent turns on</div></div>`;
      row.appendChild(makeBtn(`-${formatRupees(it.redeemCost)}`, "btn-emerald", () => { sfx()?.buy(); $("sheetModal").classList.add("hidden"); apiAction("unmortgage", { tileIndex: it.index }); }));
      body.appendChild(row);
    });
    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
  }

  function openLogSheet() {
    const logs = (state.game?.lastLog || []).slice(0, 8);
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0c3b40"><small>Match History</small><h3>Recent Moves</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";
    if (!logs.length) {
      body.innerHTML = `<p style="margin:0;color:#5d6a78">No moves yet.</p>`;
    } else {
      logs.forEach((line, idx) => {
        const row = document.createElement("div");
        row.className = "deed-row";
        row.style.fontWeight = idx === 0 ? "700" : "500";
        row.textContent = line;
        body.appendChild(row);
      });
    }
    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
  }

  function openLeaderboardSheet(period = "week") {
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0c3b40"><small>Global Table</small><h3>🏆 Top 50</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";

    const tabs = document.createElement("div");
    tabs.className = "lb-tabs";
    const list = document.createElement("div");
    list.className = "lb-list";

    const setTab = (next) => {
      period = next;
      [...tabs.children].forEach((b) => b.classList.toggle("active", b.dataset.period === period));
      loadLeaderboard(period, list);
    };
    [
      { key: "week", label: "This Week" },
      { key: "all", label: "All Time" },
    ].forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lb-tab";
      btn.dataset.period = t.key;
      btn.textContent = t.label;
      btn.addEventListener("click", () => { sfx()?.click(); setTab(t.key); });
      tabs.appendChild(btn);
    });

    body.appendChild(tabs);
    body.appendChild(list);
    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
    setTab(period);
  }

  function escHtml(raw) {
    return String(raw ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  async function loadLeaderboard(period, listEl) {
    listEl.innerHTML = `<div class="bank-note" style="text-align:center">Loading top players…</div>`;
    let data;
    try {
      data = await apiGet(`/api/leaderboard?period=${encodeURIComponent(period)}`);
    } catch {
      data = null;
    }
    if (!listEl.isConnected) return;
    const entries = data?.ok ? (data.entries || []) : [];
    if (!entries.length) {
      listEl.innerHTML = `<div class="bank-note" style="text-align:center">No finished games yet. Play a full game to enter the Top 50!</div>`;
      return;
    }
    const myKey = `user:${state.user?.id || ""}`;
    listEl.innerHTML = entries.map((r) => {
      const medal = r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : String(r.rank);
      const isMe = r.id === myKey;
      return `<div class="lb-row${isMe ? " lb-me" : ""}${r.isAi ? " lb-bot" : ""}">
        <div class="lb-rank">${medal}</div>
        <div class="lb-main">
          <div class="lb-name">${escHtml(r.name)}${r.isAi ? `<span class="lb-ai">AI</span>` : ""}${isMe ? `<span class="lb-you">YOU</span>` : ""}</div>
          <div class="lb-meta">${r.games} ${r.games === 1 ? "game" : "games"} • best ${formatRupees(r.bestNetWorth)}</div>
        </div>
        <div class="lb-wins">${r.wins}<span>${r.wins === 1 ? "win" : "wins"}</span></div>
      </div>`;
    }).join("");
  }

  function openMenuSheet() {
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="deed-header" style="background:#0c3b40"><small>Table Menu</small><h3>Desi Monopoly</h3></div>`;
    const body = document.createElement("div");
    body.className = "deed-body";
    body.appendChild(makeBtn(sfx()?.muted ? "🔇 Unmute Sound Effects" : "🔊 Mute Sound Effects", "btn-ghost btn-block", () => {
      sfx()?.setMuted(!sfx().muted);
      updateSoundBtn();
      $("sheetModal").classList.add("hidden");
    }));
    body.appendChild(makeBtn(sfx()?.voiceMuted ? "🗣️ Enable AI Voices (Free TTS)" : "🤐 Mute AI Voices", "btn-ghost btn-block", () => {
      sfx()?.setVoiceMuted(!sfx().voiceMuted);
      if (!sfx()?.voiceMuted) sfx()?.speak("Voices enabled. Let's play Desi Monopoly!", "narrator");
      $("sheetModal").classList.add("hidden");
    }));
    body.appendChild(makeBtn("🏆 Global Top 50", "btn-ghost btn-block", () => { $("sheetModal").classList.add("hidden"); openLeaderboardSheet(); }));
    body.appendChild(makeBtn("✏️ Change My Name", "btn-ghost btn-block", () => { $("sheetModal").classList.add("hidden"); openNameModal(); }));
    if (state.game?.exists && state.game.status !== "finished" && state.game.players.some((p) => p.id === state.user?.id)) {
      body.appendChild(leaveButton("btn-ghost btn-block"));
    }
    body.appendChild(makeBtn("📨 Invite Friend", "btn-primary btn-block", () => { $("sheetModal").classList.add("hidden"); shareInvite(); }));
    body.appendChild(makeBtn("📋 Copy Invite Link", "btn-ghost btn-block", () => { $("sheetModal").classList.add("hidden"); copyInvite(); }));
    body.appendChild(makeBtn("🔄 Refresh Board", "btn-ghost btn-block", () => { $("sheetModal").classList.add("hidden"); refreshState(); }));
    body.appendChild(makeBtn("🗑️ Reset Game", "btn-danger btn-block", () => { $("sheetModal").classList.add("hidden"); apiAction("reset"); }));
    wrap.appendChild(body);
    $("sheetContent").innerHTML = "";
    $("sheetContent").appendChild(wrap);
    $("sheetModal").classList.remove("hidden");
  }

  function updateSoundBtn() {
    $("btnSound").textContent = sfx()?.muted ? "🔇" : "🔊";
  }

  async function applyState(next, sourceAction = "") {
    const applyStart = Date.now();
    const prev = state.game;
    state.game = next;

    if (!next.exists || next.status === "lobby") {
      renderLobby(next);
      return;
    }

    renderGame(next);

    // A new move starts now. Cut the line that is still talking from the old
    // move, so the next move never waits behind an old sound.
    if (prev && prev.updatedAt !== next.updatedAt && freshLogLines(next, prev).length) {
      sfx()?.stopSpeech();
    }

    // Trigger shared server-broadcast announcements & AI quips IMMEDIATELY (before async hop animation!)
    // so background-polled guest moves ALWAYS play cleanly on host's PC and never get dropped!
    const anns = Array.isArray(next.recentAnnouncements) && next.recentAnnouncements.length
      ? next.recentAnnouncements
      : (next.lastAnnouncement ? [next.lastAnnouncement] : []);
    for (const entry of anns) {
      if (!entry?.id || state.seenAnnouncements.has(entry.id)) continue;
      state.seenAnnouncements.add(entry.id);
      if (state.seenAnnouncements.size > 40) {
        const first = state.seenAnnouncements.values().next().value;
        state.seenAnnouncements.delete(first);
      }
      if (prev) {
        sfx()?.speak(entry.text, entry.persona || "narrator");
      }
    }

    // Always speak new AI quips in that AI's voice on ALL phones/PCs!
    if (next.lastQuip?.text && next.lastQuip.ts && next.lastQuip.ts !== state.lastQuipTs) {
      state.lastQuipTs = next.lastQuip.ts;
      if (prev) {
        sfx()?.speak(next.lastQuip.text, next.lastQuip.name);
      }
    }

    // Sync / animate token movement on ALL phones when a new move arrives (local OR polled friend move!)
    const moveKey = next.lastMove ? `${next.updatedAt}_${next.lastMove.playerId}_${next.lastMove.toPos}` : "";
    const isNewUpdate = Boolean(prev && prev.updatedAt !== next.updatedAt);
    const shouldAnim = Boolean(moveKey && isNewUpdate && (sourceAction === "roll" || sourceAction === "ai_step" || (sourceAction === "" && next.lastMove.toPos !== prev?.lastMove?.toPos)));
    let hopMs = 0;
    if (shouldAnim && next.lastMove) {
      if (sourceAction !== "roll") sfx()?.diceRoll();
      if (next.lastDice?.length === 2) {
        setDie($("die1"), next.lastDice[0], true);
        setDie($("die2"), next.lastDice[1], true);
      }
      const hopStart = Date.now();
      await animateHop(next, next.lastMove);
      hopMs = Date.now() - hopStart;
    } else {
      syncTokens(next);
    }

    // One sound lane: the move sounds start before the card sound.
    playLogSounds(next, prev);

    // Pop up Kismat / Chanda cards on ALL phones when newly drawn
    if (next.lastCard && isNewUpdate) {
      const ck = `${next.lastCard.deck}_${next.lastCard.title}_${next.turnNumber}_${next.lastCard.playerId}`;
      if (ck !== state.lastEventKey) {
        state.lastEventKey = ck;
        showEventCard(next.lastCard);
      }
    }

    // Live chat sync & unread badge
    const chatCount = (next.chatMessages || []).length;
    if (state.chatOpen) {
      renderChatMessages();
      state.lastChatCount = chatCount;
    } else if (prev && chatCount > state.lastChatCount) {
      $("chatDot")?.classList.remove("hidden");
      const latest = next.chatMessages[chatCount - 1];
      if (latest && latest.senderId !== state.user?.id) {
        showToast(`${latest.name}: ${latest.text}`);
      }
      state.lastChatCount = chatCount;
    } else if (!prev) {
      state.lastChatCount = chatCount;
    }

    clientLog("state", {
      action: sourceAction || "poll",
      updatedAt: next.updatedAt,
      totalMs: Date.now() - applyStart,
      hopMs,
      fresh: freshLogLines(next, prev).length,
    });

    scheduleAiIfNeeded(next);
  }

  // One sound per kind of event, in order of importance. Any new game log
  // line can fire these, so a friend's move on a polled phone also plays.
  const LOG_SOUNDS = [
    { key: "win", re: /WINS Desi Monopoly|Everyone left the table/i, rank: 10, dur: 1600, play: () => sfx()?.win() },
    { key: "bankrupt", re: /went BANKRUPT|ran out of time/i, rank: 9, dur: 1000, play: () => sfx()?.bankrupt() },
    { key: "jail", re: /landed in THANA|got busted to THANA/i, rank: 9, dur: 900, play: () => sfx()?.jail() },
    { key: "monopoly", re: /MONOPOLY/i, rank: 8, play: () => sfx()?.monopoly() },
    { key: "debt", re: /is short by/i, rank: 8, play: () => sfx()?.debt() },
    { key: "jailOut", re: /walked out of THANA|left THANA|VIP Jugaad Pass and walked out/i, rank: 7, play: () => sfx()?.jailOut() },
    { key: "bail", re: /paid bail .*after 3 turns/i, rank: 7, play: () => sfx()?.jailOut() },
    { key: "potWon", re: /scooped the Chai Tapri pot/i, rank: 9, dur: 900, play: () => sfx()?.potWon() },
    { key: "rent", re: /paid .* rent to/i, rank: 6, play: () => sfx()?.rent() },
    { key: "buy", re: /bought .* for /i, rank: 6, play: () => sfx()?.buy() },
    { key: "passGo", re: /passed CHALO|crossed CHALO|landed right on CHALO/i, rank: 6, play: () => sfx()?.passGo() },
    { key: "tax", re: /→ Chai Tapri pot/i, rank: 5, play: () => sfx()?.tax() },
    { key: "repair", re: /repair bill/i, rank: 5, play: () => sfx()?.tax() },
    { key: "autoSell", re: /Auto-sold house on/i, rank: 4, play: () => sfx()?.sell() },
    { key: "build", re: /upgraded .* to /i, rank: 5, play: () => sfx()?.build() },
    { key: "jailStuck", re: /still stuck in THANA/i, rank: 4, dur: 1700, play: () => sfx()?.jailStuck() },
    { key: "double", re: /rolled DOUBLE|rolled double|Bonus roll/i, rank: 4, play: () => sfx()?.doubleRoll() },
    { key: "sell", re: /sold a house on/i, rank: 4, play: () => sfx()?.sell() },
    { key: "mortgage", re: /paused .* for cash/i, rank: 4, play: () => sfx()?.mortgage() },
    { key: "unmortgage", re: /restored rent on/i, rank: 4, play: () => sfx()?.unmortgage() },
    { key: "payOk", re: /settled the debt/i, rank: 3, play: () => sfx()?.payOk() },
    { key: "join", re: /joined the table|pulled up a chair/i, rank: 2, play: () => sfx()?.join() },
    { key: "cantPay", re: /can't afford/i, rank: 3, play: () => sfx()?.tax() },
    { key: "leave", re: /left the lobby|left the match/i, rank: 2, play: () => sfx()?.leave() },
    { key: "land", re: /landed on .*\(₹/i, rank: 1, play: () => sfx()?.land() },
  ];

  // The log keeps the newest lines at the front. The old top line is the
  // anchor: every line above it is new in this update.
  function freshLogLines(next, prev) {
    const old = prev?.lastLog;
    if (!Array.isArray(old) || !old.length) return [];
    const log = Array.isArray(next.lastLog) ? next.lastLog : [];
    const anchor = old[0];
    const idx = anchor ? log.indexOf(anchor) : -1;
    if (idx === 0) return [];
    if (idx > 0) return log.slice(0, idx);
    // The anchor scrolled out of the 8 line window: keep the newest lines only.
    return log.slice(0, 3);
  }

  // All event sounds share one lane. Each sound starts after the one
  // before it ends, so two sounds never play on top of each other.
  let sfxFreeAt = 0;
  const SFX_MAX_WAIT = 2200;
  function queueSfx(play, dur = 650, name = "") {
    const now = Date.now();
    const startAt = Math.max(now, sfxFreeAt);
    if (startAt - now > SFX_MAX_WAIT) {
      clientLog("sound_dropped", { name, behindMs: startAt - now });
      return; // too far behind: drop it
    }
    sfxFreeAt = startAt + dur;
    const wait = startAt - now;
    const fire = () => {
      try { play(); } catch {}
      clientLog("sound", { name, dur, waitMs: wait });
    };
    if (wait < 30) {
      fire();
      return;
    }
    setTimeout(fire, wait);
  }

  function playLogSounds(next, prev) {
    const fresh = freshLogLines(next, prev);
    if (!fresh.length) return;
    const hits = [];
    for (const line of fresh) {
      const rule = LOG_SOUNDS.find((r) => r.re.test(line));
      if (rule && !hits.includes(rule)) hits.push(rule);
    }
    hits.sort((a, b) => b.rank - a.rank);
    const now = Date.now();
    let played = 0;
    for (const rule of hits) {
      if (played >= 2) break;
      if (now - (state.sfxAt[rule.key] || 0) < 900) continue;
      state.sfxAt[rule.key] = now;
      queueSfx(rule.play, rule.dur || 650, rule.key);
      played += 1;
    }
  }

  // Run the next AI turn as soon as the table is free. If a token is still
  // hopping or a request is in flight, retry fast instead of waiting for the
  // next poll, so there is no long gap between AI moves.
  function scheduleAiIfNeeded(game) {
    clearTimeout(state.aiTimer);
    if (!game?.exists || game.status !== "playing") return;
    const cur = game.players.find((p) => p.id === game.currentPlayerId);
    if (!cur?.isAi || cur.bankrupt) return;
    const step = () => {
      const live = state.game;
      if (!live?.exists || live.status !== "playing") return;
      if (state.busy || state.animating) {
        state.aiTimer = setTimeout(step, 220);
        return;
      }
      const now = live.players.find((p) => p.id === live.currentPlayerId);
      if (now?.isAi && !now.bankrupt) apiAction("ai_step");
    };
    state.aiTimer = setTimeout(step, 650);
  }

  async function refreshState() {
    if (state.busy || state.animating) return;
    try {
      const data = await apiGet("/api/state");
      if (data.user) state.user = data.user;
      if (data.state && (!state.game || data.state.updatedAt !== state.game.updatedAt)) {
        await applyState(data.state);
      }
    } catch {}
  }

  // Unlock audio immediately on the very first click/touch anywhere so background friend-turn TTS ALWAYS plays!
  ["pointerdown", "touchstart", "keydown"].forEach((ev) => {
    window.addEventListener(ev, () => sfx()?.unlock(), { passive: true, once: false });
  });

  let board3d = null;
  let board3dEnabled = localStorage.getItem("dm_board_3d") === "1";

  async function applyBoard3D(enabled) {
    board3dEnabled = Boolean(enabled);
    const wrap = $("board3dWrap");
    const board2d = $("board");
    const btn = $("btn3D");
    if (btn) btn.classList.toggle("is-active", board3dEnabled);
    if (wrap) wrap.classList.toggle("hidden", !board3dEnabled);
    if (board2d) board2d.classList.toggle("hidden", board3dEnabled);

    if (board3dEnabled && wrap) {
      if (!board3d && window.DesiBoard3D) {
        board3d = new window.DesiBoard3D(
          $("board3dCanvas"),
          (tileIdx) => {
            const tile = state.config?.board?.[tileIdx];
            if (tile) openTileSheet(tile.index);
          },
          () => {
            if (!board3dEnabled) return;
            showToast("3D view stopped — switched back to 2D board");
            localStorage.setItem("dm_board_3d", "0");
            applyBoard3D(false);
          }
        );
      }
      const board = state.config?.board;
      if (board3d && board) {
        await board3d.init(board);
        requestAnimationFrame(() => board3d.resize());
        if (state.game) board3d.sync(state.game, board, state.config.tokens);
        if (state.game?.lastDice?.length === 2) board3d.setDice(state.game.lastDice);
      }
    }
  }
  applyBoard3D(board3dEnabled);

  // Static listeners
  $("btn3D")?.addEventListener("click", () => {
    const next = !board3dEnabled;
    localStorage.setItem("dm_board_3d", next ? "1" : "0");
    applyBoard3D(next);
    sfx()?.click();
  });
  $("btnResetCam")?.addEventListener("click", () => {
    board3d?.resetCamera();
    sfx()?.click();
  });
  $("btnCamZoomIn")?.addEventListener("click", () => {
    board3d?.zoomBy(0.82);
    sfx()?.click();
  });
  $("btnCamZoomOut")?.addEventListener("click", () => {
    board3d?.zoomBy(1.22);
    sfx()?.click();
  });
  $("btnCamPan")?.addEventListener("click", () => {
    if (!board3d) return;
    const pan = board3d.setPanMode(!board3d.panMode);
    const btn = $("btnCamPan");
    btn.classList.toggle("is-active", pan);
    btn.setAttribute("aria-pressed", pan ? "true" : "false");
    showToast(pan ? "Pan mode: drag to move the board" : "Rotate mode: drag to orbit");
    sfx()?.click();
  });
  $("btnSound").addEventListener("click", () => {
    sfx()?.setMuted(!sfx().muted);
    updateSoundBtn();
    if (!sfx()?.muted) sfx()?.click();
  });
  $("btnBank")?.addEventListener("click", () => { sfx()?.click(); openBankSheet(); });
  $("btnChat")?.addEventListener("click", () => { sfx()?.click(); openChatSheet(); });
  $("btnMenu").addEventListener("click", () => { sfx()?.click(); openMenuSheet(); });
  $("btnJoinCode")?.addEventListener("click", () => { sfx()?.click(); joinByCode($("inputJoinCode").value); });
  $("inputJoinCode")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); sfx()?.click(); joinByCode($("inputJoinCode").value); }
  });
  $("btnSaveName")?.addEventListener("click", () => saveName());
  $("inputName")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); saveName(); }
  });
  $("btnCloseEvent").addEventListener("click", () => { sfx()?.click(); $("eventModal").classList.add("hidden"); });
  $("btnCloseSheet").addEventListener("click", () => { sfx()?.click(); state.chatOpen = false; $("sheetModal").classList.add("hidden"); });
  $("btnWinnerNew").addEventListener("click", () => { sfx()?.click(); $("winnerModal").classList.add("hidden"); apiAction("new"); });
  $("eventModal").addEventListener("click", (e) => { if (e.target === $("eventModal")) $("eventModal").classList.add("hidden"); });
  $("sheetModal").addEventListener("click", (e) => { if (e.target === $("sheetModal")) { state.chatOpen = false; $("sheetModal").classList.add("hidden"); } });
  window.addEventListener("resize", () => {
    if (state.game?.exists && state.game.status !== "lobby") syncTokens(state.game);
    if (board3dEnabled) board3d?.resize();
  });

  async function boot() {
    updateSoundBtn();
    state.config = await apiGet("/api/config");
    buildBoardDom();
    const initial = await apiGet("/api/state");
    state.user = initial.user;
    await applyState(initial.state);
    // Web players pick their own name (Telegram already provides one)
    if (!playerName && !tg?.initData) openNameModal();
    // Keep multiple players synced tightly (1.5s poll so friend audio feels instant!)
    state.pollTimer = setInterval(refreshState, 1500);
  }

  boot();
})();
