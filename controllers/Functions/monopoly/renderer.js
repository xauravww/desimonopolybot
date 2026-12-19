// Desi Monopoly — High-resolution @napi-rs/canvas UI renderer
// Uses custom generated PNG art assets in /assets/monopoly/
import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import {
  BOARD,
  COLOR_GROUPS,
  formatRupees,
} from "./board-data.js";
import {
  getToken,
  getPlayerById,
  getPlayerAssets,
  getNetWorth,
  getCurrentPlayer,
} from "./engine.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ASSETS_DIR = path.resolve(__dirname, "../../../assets/monopoly");

// Register crisp system fonts with full Rupee (₹) glyph support
const FONTS = [
  ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DM-Sans"],
  ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DM-Sans-Bold"],
  ["/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", "DM-Serif-Bold"],
];
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  for (const [p, name] of FONTS) {
    try { GlobalFonts.registerFromPath(p, name); } catch {}
  }
  fontsReady = true;
}

const imageCache = new Map();
async function getAsset(file) {
  if (!imageCache.has(file)) {
    const p = path.join(ASSETS_DIR, file);
    imageCache.set(file, loadImage(p).catch(() => null));
  }
  return imageCache.get(file);
}

// Color palette — warm Indian royal board game aesthetic
const PAL = {
  frameOuter: "#0C3B40",
  frameMid: "#135259",
  gold: "#D4A037",
  goldLight: "#F5D98A",
  cream: "#FBF4E4",
  creamDark: "#F0E4C8",
  ink: "#1E293B",
  muted: "#5A6577",
  teal: "#0F5C63",
  saffron: "#E67E22",
  crimson: "#C62828",
  emerald: "#1B8A5A",
  white: "#FFFFFF",
};

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 4) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Compute exact pixel rectangle for each of the 40 squares
// Classic Monopoly layout: 0 = bottom-right (CHALO), clockwise around edges
const BOARD_SIZE = 1320;
const BEZEL = 18;
const INNER = BOARD_SIZE - BEZEL * 2; // 1284
const CORNER = 174;
const EDGE_W = (INNER - CORNER * 2) / 9; // 104

function tileRect(index) {
  const x0 = BEZEL;
  const y0 = BEZEL;
  // Bottom row: 0 (right) -> 10 (left)
  if (index === 0) return { x: x0 + CORNER + 9 * EDGE_W, y: y0 + CORNER + 9 * EDGE_W, w: CORNER, h: CORNER, side: "corner" };
  if (index >= 1 && index <= 9) {
    const i = index - 1; // 0 nearest right corner
    return { x: x0 + CORNER + (8 - i) * EDGE_W, y: y0 + CORNER + 9 * EDGE_W, w: EDGE_W, h: CORNER, side: "bottom" };
  }
  if (index === 10) return { x: x0, y: y0 + CORNER + 9 * EDGE_W, w: CORNER, h: CORNER, side: "corner" };
  // Left col: 11 (bottom) -> 19 (top)
  if (index >= 11 && index <= 19) {
    const i = index - 11;
    return { x: x0, y: y0 + CORNER + (8 - i) * EDGE_W, w: CORNER, h: EDGE_W, side: "left" };
  }
  if (index === 20) return { x: x0, y: y0, w: CORNER, h: CORNER, side: "corner" };
  // Top row: 21 (left) -> 29 (right)
  if (index >= 21 && index <= 29) {
    const i = index - 21;
    return { x: x0 + CORNER + i * EDGE_W, y: y0, w: EDGE_W, h: CORNER, side: "top" };
  }
  if (index === 30) return { x: x0 + CORNER + 9 * EDGE_W, y: y0, w: CORNER, h: CORNER, side: "corner" };
  // Right col: 31 (top) -> 39 (bottom)
  const i = index - 31;
  return { x: x0 + CORNER + 9 * EDGE_W, y: y0 + CORNER + i * EDGE_W, w: CORNER, h: EDGE_W, side: "right" };
}

function drawHouses(ctx, x, y, w, h, side, count) {
  if (!count || count <= 0) return;
  if (count >= 5) {
    // Red Hotel
    const hw = 24, hh = 15;
    const cx = side === "left" ? x + w - 28 : side === "right" ? x + 4 : x + w / 2 - hw / 2;
    const cy = side === "top" ? y + h - 22 : side === "bottom" ? y + 6 : y + h / 2 - hh / 2;
    ctx.fillStyle = PAL.crimson;
    ctx.strokeStyle = PAL.white;
    ctx.lineWidth = 1.5;
    roundRect(ctx, cx, cy, hw, hh, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PAL.goldLight;
    ctx.font = "bold 9px DM-Sans-Bold";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const hCount = count - 4;
    ctx.fillText(hCount > 1 ? `H${hCount}` : "H", cx + hw / 2, cy + hh / 2 + 0.5);
    return;
  }
  const sz = 12;
  const gap = 3;
  if (side === "top" || side === "bottom") {
    const totalW = count * sz + (count - 1) * gap;
    const sx = x + (w - totalW) / 2;
    const sy = side === "bottom" ? y + 8 : y + h - sz - 8;
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = PAL.emerald;
      ctx.strokeStyle = PAL.white;
      ctx.lineWidth = 1.2;
      roundRect(ctx, sx + i * (sz + gap), sy, sz, sz, 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    const totalH = count * sz + (count - 1) * gap;
    const sx = side === "left" ? x + w - sz - 8 : x + 8;
    const sy = y + (h - totalH) / 2;
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = PAL.emerald;
      ctx.strokeStyle = PAL.white;
      ctx.lineWidth = 1.2;
      roundRect(ctx, sx, sy + i * (sz + gap), sz, sz, 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawTile(ctx, tile, rect, game) {
  const { x, y, w, h, side } = rect;
  const st = game.properties[tile.index];
  const isHighlighted = game.lastHighlight === tile.index;

  // Base fill
  ctx.fillStyle = st?.mortgaged ? "#DDD6C7" : PAL.cream;
  ctx.fillRect(x, y, w, h);

  // Subtle corner/special tints
  if (tile.type === "go") ctx.fillStyle = "#E1F5EB";
  else if (tile.type === "jail") ctx.fillStyle = "#FDEBD0";
  else if (tile.type === "parking") ctx.fillStyle = "#FEF3C7";
  else if (tile.type === "gotojail") ctx.fillStyle = "#FEE2E2";
  else if (tile.type === "kismat") ctx.fillStyle = "#FFF4E0";
  else if (tile.type === "chanda") ctx.fillStyle = "#E0F2F1";
  else if (tile.type === "tax") ctx.fillStyle = "#F9EBEB";
  else if (tile.type === "railroad") ctx.fillStyle = "#EEF2F6";
  else if (tile.type === "utility") ctx.fillStyle = "#EEF5FF";
  else ctx.fillStyle = st?.mortgaged ? "#DDD6C7" : PAL.cream;
  ctx.fillRect(x, y, w, h);

  // Color group strip (facing inside of board)
  if (tile.group) {
    const grp = COLOR_GROUPS[tile.group];
    const bar = 28;
    ctx.fillStyle = grp.hex;
    if (side === "bottom") ctx.fillRect(x, y, w, bar);
    else if (side === "top") ctx.fillRect(x, y + h - bar, w, bar);
    else if (side === "left") ctx.fillRect(x + w - bar, y, bar, h);
    else if (side === "right") ctx.fillRect(x, y, bar, h);
    if (st?.houses) drawHouses(ctx, x, y, w, h, side, st.houses);
  }

  // Border
  ctx.strokeStyle = "#B8A88A";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  // Highlight active square with gold glow
  if (isHighlighted) {
    ctx.save();
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
    ctx.restore();
  }

  // Owner ribbon dot
  if (st && st.ownerId) {
    const owner = getPlayerById(game, st.ownerId);
    if (owner) {
      const tok = getToken(owner.tokenId);
      const rx = side === "left" ? x + 12 : x + w - 12;
      const ry = side === "top" ? y + 12 : y + h - 12;
      ctx.beginPath();
      ctx.arc(rx, ry, 8, 0, Math.PI * 2);
      ctx.fillStyle = tok.color;
      ctx.fill();
      ctx.strokeStyle = PAL.white;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Subtle adjustment for upright readability on every side
  let tx = x + w / 2;
  let ty = y + h / 2;
  if (tile.group) {
    if (side === "bottom") ty = y + 28 + (h - 28) / 2 - 12;
    else if (side === "top") ty = y + (h - 28) / 2 + 12;
    else if (side === "left") tx = x + (w - 28) / 2 - 10;
    else if (side === "right") tx = x + 28 + (w - 28) / 2 + 12;
  } else if (side === "top") {
    ty = y + h / 2 - 6;
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (side === "corner") {
    ctx.fillStyle = tile.type === "go" ? PAL.emerald
      : tile.type === "gotojail" ? PAL.crimson
      : tile.type === "jail" ? "#B45309"
      : PAL.teal;
    ctx.font = "bold 24px DM-Serif-Bold";
    const lines = tile.shortName.split("\n");
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, x + w / 2, y + h / 2 - 14 + (idx - (lines.length - 1) / 2) * 27);
    });
    if (tile.subtitle) {
      ctx.fillStyle = PAL.muted;
      ctx.font = "bold 13px DM-Sans-Bold";
      ctx.fillText(tile.subtitle, x + w / 2, y + h / 2 + 34);
    }
    if (tile.type === "parking" && game.pot > 0) {
      roundRect(ctx, x + 24, y + h - 42, w - 48, 26, 13);
      ctx.fillStyle = PAL.saffron;
      ctx.fill();
      ctx.fillStyle = PAL.white;
      ctx.font = "bold 13px DM-Sans-Bold";
      ctx.fillText(formatRupees(game.pot), x + w / 2, y + h - 29);
    }
    return;
  }

  // Non-corner icon badge for special tiles
  if (tile.type === "kismat" || tile.type === "chanda" || tile.type === "railroad" || tile.type === "utility" || tile.type === "tax") {
    const tagColor = tile.type === "kismat" ? PAL.saffron
      : tile.type === "chanda" ? PAL.teal
      : tile.type === "tax" ? PAL.crimson
      : tile.type === "railroad" ? "#334155"
      : "#2563EB";
    const symbol = tile.type === "kismat" ? "?"
      : tile.type === "chanda" ? "★"
      : tile.type === "tax" ? "₹"
      : tile.type === "railroad" ? "RAIL"
      : "PWR";
    const bw = symbol.length > 1 ? 42 : 28;
    const by = (side === "left" || side === "right") ? ty - 28 : ty - 42;
    roundRect(ctx, tx - bw / 2, by - 12, bw, 24, 12);
    ctx.fillStyle = tagColor;
    ctx.fill();
    ctx.fillStyle = PAL.white;
    ctx.font = symbol.length > 1 ? "bold 11px DM-Sans-Bold" : "bold 15px DM-Sans-Bold";
    ctx.fillText(symbol, tx, by + 0.5);
  }

  const nameLines = tile.shortName.split("\n");
  ctx.fillStyle = PAL.ink;
  ctx.font = (side === "left" || side === "right") ? "bold 14px DM-Sans-Bold" : "bold 12px DM-Sans-Bold";
  const lineStep = 15;
  const nameStartY = (tile.type === "property") ? ty - 10 : ty + 8;
  nameLines.forEach((ln, idx) => {
    ctx.fillText(ln, tx, nameStartY + (idx - (nameLines.length - 1) / 2) * lineStep);
  });

  if (tile.price) {
    const priceText = st?.mortgaged ? "MORT." : formatRupees(tile.price);
    ctx.fillStyle = st?.mortgaged ? PAL.crimson : PAL.muted;
    ctx.font = "bold 12px DM-Sans-Bold";
    const priceY = side === "top"
      ? (tile.group ? y + h - 42 : y + h - 22)
      : (side === "left" || side === "right") ? y + h - 18 : y + h - 20;
    ctx.fillText(priceText, tx, priceY);
  } else if (tile.amount) {
    ctx.fillStyle = PAL.crimson;
    ctx.font = "bold 12px DM-Sans-Bold";
    ctx.fillText(`Pay ${formatRupees(tile.amount)}`, tx, (side === "left" || side === "right") ? y + h - 18 : y + h - 20);
  }
}

function drawDie(ctx, x, y, size, value) {
  ctx.save();
  ctx.shadowColor = "rgba(12, 59, 64, 0.3)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  roundRect(ctx, x, y, size, size, 12);
  ctx.fillStyle = PAL.white;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = PAL.gold;
  ctx.lineWidth = 2.5;
  roundRect(ctx, x, y, size, size, 12);
  ctx.stroke();

  const p = {
    tl: [x + size * 0.27, y + size * 0.27],
    tr: [x + size * 0.73, y + size * 0.27],
    ml: [x + size * 0.27, y + size * 0.5],
    mc: [x + size * 0.5,  y + size * 0.5],
    mr: [x + size * 0.73, y + size * 0.5],
    bl: [x + size * 0.27, y + size * 0.73],
    br: [x + size * 0.73, y + size * 0.73],
  };
  const map = {
    1: [p.mc],
    2: [p.tl, p.br],
    3: [p.tl, p.mc, p.br],
    4: [p.tl, p.tr, p.bl, p.br],
    5: [p.tl, p.tr, p.mc, p.bl, p.br],
    6: [p.tl, p.tr, p.ml, p.mr, p.bl, p.br],
  };
  ctx.fillStyle = value === 1 ? PAL.crimson : PAL.frameOuter;
  for (const [px, py] of map[value] || [p.mc]) {
    ctx.beginPath();
    ctx.arc(px, py, size * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }
}

async function renderBoardCanvas(game, { hidePlayerId = null } = {}) {
  ensureFonts();
  const hudH = 236;
  const W = BOARD_SIZE;
  const H = BOARD_SIZE + hudH;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Outer royal teal frame
  ctx.fillStyle = PAL.frameOuter;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PAL.gold;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, BOARD_SIZE - 16, BOARD_SIZE - 16);

  // Center artwork panel
  const cX = BEZEL + CORNER;
  const cY = BEZEL + CORNER;
  const cSize = INNER - CORNER * 2; // 936
  ctx.fillStyle = PAL.cream;
  ctx.fillRect(cX, cY, cSize, cSize);

  const centerArt = await getAsset("board-center.png");
  if (centerArt) {
    ctx.drawImage(centerArt, cX, cY, cSize, cSize);
  }

  // Soft warm translucent badge in center so title/dice/turn always read crisply
  const boxW = 540, boxH = 340;
  const bx = cX + (cSize - boxW) / 2;
  const by = cY + (cSize - boxH) / 2 - 42;
  ctx.save();
  ctx.fillStyle = "rgba(251, 244, 228, 0.90)";
  ctx.shadowColor = "rgba(12, 59, 64, 0.22)";
  ctx.shadowBlur = 24;
  roundRect(ctx, bx, by, boxW, boxH, 28);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = PAL.gold;
  ctx.lineWidth = 3;
  roundRect(ctx, bx, by, boxW, boxH, 28);
  ctx.stroke();

  // Brand header
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = PAL.saffron;
  ctx.font = "bold 16px DM-Sans-Bold";
  ctx.fillText("INDIAN EDITION", cX + cSize / 2, by + 36);

  ctx.fillStyle = PAL.frameOuter;
  ctx.font = "bold 50px DM-Serif-Bold";
  ctx.fillText("DESI", cX + cSize / 2, by + 84);
  ctx.font = "bold 46px DM-Serif-Bold";
  ctx.fillText("MONOPOLY", cX + cSize / 2, by + 132);

  // Decorative divider
  ctx.strokeStyle = PAL.gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx + 110, by + 162);
  ctx.lineTo(bx + boxW - 110, by + 162);
  ctx.stroke();

  // Dice + Pot row
  if (game.lastDice && game.lastDice.length === 2) {
    drawDie(ctx, cX + cSize / 2 - 74, by + 182, 64, game.lastDice[0]);
    drawDie(ctx, cX + cSize / 2 + 10, by + 182, 64, game.lastDice[1]);
  } else {
    ctx.fillStyle = PAL.muted;
    ctx.font = "bold 18px DM-Sans-Bold";
    ctx.fillText("Turn " + game.turnNumber, cX + cSize / 2, by + 214);
  }

  // Active player pill
  const current = getCurrentPlayer(game);
  const pillY = by + 266;
  const pillText = game.status === "finished"
    ? `WINNER: ${getPlayerById(game, game.winnerId)?.name || "—"}`
    : current
      ? `${current.isAi ? "AI • " : ""}TURN: ${current.name.toUpperCase()}  |  POT ${formatRupees(game.pot)}`
      : `TURN ${game.turnNumber}`;
  roundRect(ctx, bx + 36, pillY, boxW - 72, 46, 23);
  ctx.fillStyle = game.status === "finished" ? PAL.emerald : PAL.frameOuter;
  ctx.fill();
  ctx.fillStyle = PAL.goldLight;
  ctx.font = "bold 18px DM-Sans-Bold";
  ctx.fillText(pillText, cX + cSize / 2, pillY + 23);

  // Draw all 40 squares
  for (const tile of BOARD) {
    drawTile(ctx, tile, tileRect(tile.index), game);
  }

  // Draw player tokens grouped cleanly per tile (no overlap)
  const byPos = new Map();
  for (const p of game.players) {
    if (p.bankrupt) continue;
    if (hidePlayerId && p.id === hidePlayerId) continue;
    if (!byPos.has(p.pos)) byPos.set(p.pos, []);
    byPos.get(p.pos).push(p);
  }
  for (const [pos, plist] of byPos.entries()) {
    const r = tileRect(pos);
    const cols = Math.min(plist.length, 3);
    const rows = Math.ceil(plist.length / 3);
    const rad = plist.length === 1 ? 18 : 14;
    const step = rad * 2 + 4;
    let cx = r.x + r.w / 2;
    let cy = r.y + r.h / 2;
    if (r.side === "corner") {
      cy = r.y + 34; // sits cleanly above corner title
    } else if (r.side === "bottom") {
      cy = r.y + r.h - 52;
    } else if (r.side === "top") {
      cy = r.y + 24;
    } else if (r.side === "left") {
      cx = r.x + r.w - 48;
    } else if (r.side === "right") {
      cx = r.x + 50;
    }
    plist.forEach((p, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const ox = (col - (cols - 1) / 2) * step;
      const oy = (row - (rows - 1) / 2) * step;
      const tok = getToken(p.tokenId);
      const isTurn = current && current.id === p.id && game.status === "playing";
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.4)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
      ctx.fillStyle = tok.color;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = isTurn ? PAL.goldLight : PAL.white;
      ctx.lineWidth = isTurn ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = PAL.white;
      ctx.font = `bold ${rad === 18 ? 16 : 13}px DM-Sans-Bold`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tok.code, cx + ox, cy + oy + 0.5);
    });
  }

  // Bottom HUD — Player scoreboard cards
  const hudY = BOARD_SIZE + 14;
  const count = game.players.length;
  const cols = count <= 3 ? count : count === 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const padX = 20;
  const gap = 14;
  const cardW = (W - padX * 2 - gap * (cols - 1)) / cols;
  const cardH = rows === 1 ? hudH - 36 : (hudH - 42) / 2;

  game.players.forEach((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cardW + gap);
    const y = hudY + row * (cardH + 10);
    const tok = getToken(p.tokenId);
    const isTurn = current && current.id === p.id && game.status === "playing";
    const propCount = getPlayerAssets(game, p.id).length;
    const worth = getNetWorth(game, p);

    roundRect(ctx, x, y, cardW, cardH, 16);
    ctx.fillStyle = p.bankrupt ? "#1E293B" : isTurn ? "#195D64" : "#124247";
    ctx.fill();
    ctx.strokeStyle = isTurn ? PAL.goldLight : "rgba(212,160,55,0.35)";
    ctx.lineWidth = isTurn ? 3 : 1.5;
    ctx.stroke();

    // Token badge
    ctx.beginPath();
    ctx.arc(x + 34, y + cardH / 2, 20, 0, Math.PI * 2);
    ctx.fillStyle = p.bankrupt ? "#475569" : tok.color;
    ctx.fill();
    ctx.strokeStyle = PAL.white;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = PAL.white;
    ctx.font = "bold 18px DM-Sans-Bold";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tok.code, x + 34, y + cardH / 2 + 0.5);

    // Name + status
    ctx.textAlign = "left";
    ctx.fillStyle = p.bankrupt ? "#94A3B8" : PAL.white;
    ctx.font = `bold ${rows === 1 ? 22 : 18}px DM-Sans-Bold`;
    const tag = p.bankrupt ? "OUT" : p.inJail ? "THANA" : p.isAi ? "AI" : "";
    ctx.fillText(p.name, x + 66, y + (rows === 1 ? 42 : 27));
    if (tag) {
      const nw = ctx.measureText(p.name).width;
      const tx = Math.min(x + 74 + nw, x + cardW - 68);
      roundRect(ctx, tx, y + (rows === 1 ? 30 : 16), 54, 22, 11);
      ctx.fillStyle = tag === "THANA" ? PAL.crimson : tag === "OUT" ? "#475569" : PAL.saffron;
      ctx.fill();
      ctx.fillStyle = PAL.white;
      ctx.font = "bold 11px DM-Sans-Bold";
      ctx.textAlign = "center";
      ctx.fillText(tag, tx + 27, y + (rows === 1 ? 41 : 27));
    }

    // Cash
    ctx.textAlign = "left";
    ctx.fillStyle = PAL.goldLight;
    ctx.font = `bold ${rows === 1 ? 30 : 22}px DM-Sans-Bold`;
    ctx.fillText(p.bankrupt ? "BANKRUPT" : formatRupees(p.cash), x + 66, y + (rows === 1 ? 92 : 56));

    // Meta line
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = `bold ${rows === 1 ? 15 : 13}px DM-Sans-Bold`;
    ctx.fillText(`${propCount} ${propCount === 1 ? "prop" : "props"}  •  Net ${formatRupees(worth)}`, x + 66, y + (rows === 1 ? 132 : 79));
  });

  return canvas;
}

export async function renderBoard(game) {
  const canvas = await renderBoardCanvas(game);
  return canvas.toBuffer("image/png");
}

function tokenAnchor(pos) {
  const r = tileRect(pos);
  let cx = r.x + r.w / 2;
  let cy = r.y + r.h / 2;
  if (r.side === "corner") cy = r.y + 34;
  else if (r.side === "bottom") cy = r.y + r.h - 52;
  else if (r.side === "top") cy = r.y + 24;
  else if (r.side === "left") cx = r.x + r.w - 48;
  else if (r.side === "right") cx = r.x + 50;
  return { x: cx, y: cy, rect: r };
}

function drawMovingToken(ctx, tok, x, y, radius = 20, lift = 0, ringProgress = -1, badgeText = "") {
  // Expanding golden radar ring on landing square
  if (ringProgress >= 0 && ringProgress <= 1) {
    const r = radius + 6 + ringProgress * 38;
    const alpha = Math.max(0, 1 - ringProgress);
    ctx.save();
    ctx.strokeStyle = `rgba(245, 158, 11, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 6 * (1 - ringProgress * 0.5);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Ground shadow (grows & softens while hopping)
  ctx.save();
  ctx.fillStyle = `rgba(12, 32, 38, ${Math.max(0.18, 0.42 - lift * 0.008).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(x, y + radius * 0.85, radius * (0.95 + lift * 0.01), radius * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Token circle (lifted vertically during hop)
  const ty = y - lift;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, ty, radius, 0, Math.PI * 2);
  ctx.fillStyle = tok.color;
  ctx.fill();
  ctx.strokeStyle = PAL.goldLight;
  ctx.lineWidth = 4.5;
  ctx.stroke();

  ctx.fillStyle = PAL.white;
  ctx.font = `bold ${Math.round(radius * 0.85)}px DM-Sans-Bold`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(tok.code, x, ty + 0.5);
  ctx.restore();

  // Floating pointer pill above token
  if (badgeText) {
    ctx.save();
    ctx.font = "bold 16px DM-Sans-Bold";
    const tw = ctx.measureText(badgeText).width;
    const pw = Math.max(82, tw + 24);
    const ph = 28;
    const bob = Math.sin(Math.max(0, ringProgress) * Math.PI * 2) * 4;
    // Flip below if near top edge of board
    const nearTop = ty - radius - 42 < 10;
    const py = nearTop ? ty + radius + 16 + bob : ty - radius - ph - 14 + bob;
    const px = Math.min(Math.max(14, x - pw / 2), BOARD_SIZE - pw - 14);

    // Small triangle pointer
    ctx.fillStyle = PAL.frameOuter;
    ctx.beginPath();
    if (nearTop) {
      ctx.moveTo(x - 7, py + 1);
      ctx.lineTo(x + 7, py + 1);
      ctx.lineTo(x, py - 9);
    } else {
      ctx.moveTo(x - 7, py + ph - 1);
      ctx.lineTo(x + 7, py + ph - 1);
      ctx.lineTo(x, py + ph + 9);
    }
    ctx.closePath();
    ctx.fill();

    roundRect(ctx, px, py, pw, ph, 14);
    ctx.fillStyle = PAL.frameOuter;
    ctx.fill();
    ctx.strokeStyle = PAL.goldLight;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = PAL.goldLight;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, px + pw / 2, py + ph / 2 + 0.5);
    ctx.restore();
  }
}

export async function renderBoardAnimation(game) {
  const move = game.lastMove;
  const focusPlayer = (move && getPlayerById(game, move.playerId)) || getCurrentPlayer(game);
  if (!focusPlayer || focusPlayer.bankrupt) {
    return null;
  }

  const tok = getToken(focusPlayer.tokenId);
  const fromPos = move ? move.fromPos : focusPlayer.pos;
  const toPos = focusPlayer.pos;
  const dist = (toPos - fromPos + 40) % 40;
  const shouldHop = move && !move.teleport && dist > 0 && dist <= 15;

  const baseCanvas = await renderBoardCanvas(game, { hidePlayerId: focusPlayer.id });
  const srcW = baseCanvas.width;   // 1320
  const srcH = baseCanvas.height;  // 1556
  // Even dimensions for H.264 yuv420p, crisp on Telegram mobile
  const outW = 880;
  const outH = 1038;

  const frameCanvas = createCanvas(srcW, srcH);
  const fctx = frameCanvas.getContext("2d");
  const outCanvas = createCanvas(outW, outH);
  const octx = outCanvas.getContext("2d");

  const tmpPath = path.join(os.tmpdir(), `dm-anim-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);

  const ff = spawn("ffmpeg", [
    "-y",
    "-loglevel", "error",
    "-f", "image2pipe",
    "-vcodec", "png",
    "-framerate", "12",
    "-i", "pipe:0",
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    "-preset", "veryfast",
    "-crf", "24",
    "-movflags", "+faststart",
    "-an",
    tmpPath,
  ]);

  let ffErr = "";
  ff.stderr.on("data", (d) => { ffErr += d.toString(); });
  const donePromise = new Promise((resolve, reject) => {
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${ffErr}`));
    });
  });

  async function writeFrame(drawOverlay) {
    fctx.clearRect(0, 0, srcW, srcH);
    fctx.drawImage(baseCanvas, 0, 0);
    drawOverlay(fctx);
    octx.drawImage(frameCanvas, 0, 0, outW, outH);
    const pngBuf = outCanvas.toBuffer("image/png");
    if (!ff.stdin.write(pngBuf)) {
      await new Promise((r) => ff.stdin.once("drain", r));
    }
  }

  try {
    // 1. Step-by-step hopping trail
    if (shouldHop) {
      const pathTiles = [];
      for (let i = 0; i <= dist; i++) pathTiles.push((fromPos + i) % 40);

      // Brief starting frame
      const startA = tokenAnchor(pathTiles[0]);
      for (let h = 0; h < 2; h++) {
        await writeFrame((ctx) => {
          drawMovingToken(ctx, tok, startA.x, startA.y, 20, 0, -1, `${focusPlayer.name}`);
        });
      }

      const visited = [startA];
      for (let s = 1; s < pathTiles.length; s++) {
        const a0 = tokenAnchor(pathTiles[s - 1]);
        const a1 = tokenAnchor(pathTiles[s]);
        // Mid-hop frame
        await writeFrame((ctx) => {
          for (const v of visited) {
            ctx.beginPath();
            ctx.arc(v.x, v.y, 8, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(245, 158, 11, 0.72)";
            ctx.fill();
          }
          const mx = (a0.x + a1.x) / 2;
          const my = (a0.y + a1.y) / 2;
          drawMovingToken(ctx, tok, mx, my, 21, 24, -1, "");
        });
        // Landed frame on intermediate square
        if (s < pathTiles.length - 1) {
          await writeFrame((ctx) => {
            for (const v of visited) {
              ctx.beginPath();
              ctx.arc(v.x, v.y, 8, 0, Math.PI * 2);
              ctx.fillStyle = "rgba(245, 158, 11, 0.72)";
              ctx.fill();
            }
            ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
            ctx.lineWidth = 5;
            ctx.strokeRect(a1.rect.x + 3, a1.rect.y + 3, a1.rect.w - 6, a1.rect.h - 6);
            drawMovingToken(ctx, tok, a1.x, a1.y, 20, 0, -1, "");
          });
        }
        visited.push(a1);
      }
    }

    // 2. Pulsing beacon highlight on current landing square (18 frames = 1.5s loop beat)
    const endA = tokenAnchor(toPos);
    const totalBeacon = 18;
    const trail = [];
    if (shouldHop) {
      for (let i = 0; i < dist; i++) trail.push(tokenAnchor((fromPos + i) % 40));
    }
    for (let f = 0; f < totalBeacon; f++) {
      const cycle = (f % 9) / 8; // 2 crisp radar pulses
      const pulse = 1 + Math.sin(cycle * Math.PI) * 0.14;
      const borderAlpha = 0.55 + 0.45 * Math.sin(cycle * Math.PI);
      await writeFrame((ctx) => {
        // Fade trail softly
        for (const v of trail) {
          ctx.beginPath();
          ctx.arc(v.x, v.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(245, 158, 11, ${(0.55 * (1 - f / totalBeacon)).toFixed(3)})`;
          ctx.fill();
        }
        // Pulsing gold square highlight
        ctx.save();
        ctx.strokeStyle = `rgba(245, 158, 11, ${borderAlpha.toFixed(3)})`;
        ctx.lineWidth = 8;
        ctx.strokeRect(endA.rect.x + 4, endA.rect.y + 4, endA.rect.w - 8, endA.rect.h - 8);
        ctx.restore();

        drawMovingToken(ctx, tok, endA.x, endA.y, Math.round(20 * pulse), 0, cycle, `${focusPlayer.name.toUpperCase()} HERE`);
      });
    }

    ff.stdin.end();
    await donePromise;
    return fs.readFileSync(tmpPath);
  } finally {
    try { fs.unlinkSync(tmpPath); } catch {}
  }
}

export async function renderLobbyBanner(game) {
  ensureFonts();
  const W = 1280, H = 720;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const banner = await getAsset("banner-lobby.png");
  if (banner) {
    ctx.drawImage(banner, 0, 0, W, H);
  } else {
    ctx.fillStyle = PAL.frameOuter;
    ctx.fillRect(0, 0, W, H);
  }

  // Rich bottom scrim for crisp typography
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "rgba(12, 59, 64, 0.25)");
  grad.addColorStop(0.45, "rgba(12, 59, 64, 0.55)");
  grad.addColorStop(1, "rgba(8, 34, 38, 0.94)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Top gold pill
  roundRect(ctx, 56, 44, 240, 42, 21);
  ctx.fillStyle = "rgba(212, 160, 55, 0.95)";
  ctx.fill();
  ctx.fillStyle = PAL.frameOuter;
  ctx.font = "bold 17px DM-Sans-Bold";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("INDIAN EDITION  •  ₹", 176, 65);

  // Hero title
  ctx.textAlign = "left";
  ctx.fillStyle = PAL.white;
  ctx.font = "bold 82px DM-Serif-Bold";
  ctx.fillText("DESI MONOPOLY", 56, 405);

  ctx.fillStyle = PAL.goldLight;
  ctx.font = "bold 24px DM-Sans-Bold";
  ctx.fillText("Mumbai • Delhi • Bengaluru • Kismat Cards • AI Bots", 60, 466);

  // Player seat pills (6 slots)
  const slotW = 186, slotH = 92, gap = 14, sx = 56, sy = 528;
  for (let i = 0; i < 6; i++) {
    const x = sx + i * (slotW + gap);
    const p = game.players[i];
    roundRect(ctx, x, sy, slotW, slotH, 16);
    if (p) {
      const tok = getToken(p.tokenId);
      ctx.fillStyle = "rgba(19, 82, 89, 0.92)";
      ctx.fill();
      ctx.strokeStyle = PAL.goldLight;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x + 34, sy + 46, 20, 0, Math.PI * 2);
      ctx.fillStyle = tok.color;
      ctx.fill();
      ctx.strokeStyle = PAL.white;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = PAL.white;
      ctx.font = "bold 18px DM-Sans-Bold";
      ctx.textAlign = "center";
      ctx.fillText(tok.code, x + 34, sy + 46);

      ctx.textAlign = "left";
      ctx.fillStyle = PAL.white;
      ctx.font = "bold 17px DM-Sans-Bold";
      ctx.fillText(p.name.slice(0, 11), x + 64, sy + 36);
      ctx.fillStyle = PAL.goldLight;
      ctx.font = "bold 13px DM-Sans-Bold";
      ctx.fillText(p.isAi ? "AI BOT" : tok.label.toUpperCase(), x + 64, sy + 60);
    } else {
      ctx.fillStyle = "rgba(12, 59, 64, 0.55)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = "bold 16px DM-Sans-Bold";
      ctx.fillText("OPEN SEAT", x + slotW / 2, sy + 46);
    }
  }

  // Footer hint
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = "bold 18px DM-Sans-Bold";
  ctx.fillText(`${game.players.length}/6 players ready  •  Tap buttons below to Join, add AI Bots, or Start!`, 56, 668);

  return canvas.toBuffer("image/png");
}

export async function renderEventCard(card, player) {
  ensureFonts();
  const W = 960, H = 560;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const isKismat = card.deck === "kismat";

  ctx.fillStyle = PAL.cream;
  ctx.fillRect(0, 0, W, H);

  const headerArt = await getAsset(isKismat ? "card-kismat.png" : "card-chanda.png");
  if (headerArt) {
    ctx.drawImage(headerArt, 0, 0, W, 280);
  } else {
    ctx.fillStyle = isKismat ? PAL.saffron : PAL.teal;
    ctx.fillRect(0, 0, W, 280);
  }

  // Outer gold border
  ctx.strokeStyle = PAL.gold;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  // Deck badge
  roundRect(ctx, 48, 242, 210, 48, 24);
  ctx.fillStyle = isKismat ? "#B45309" : PAL.frameOuter;
  ctx.fill();
  ctx.strokeStyle = PAL.goldLight;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = PAL.white;
  ctx.font = "bold 20px DM-Sans-Bold";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(isKismat ? "KISMAT CARD" : "CHANDA CARD", 153, 266);

  if (player) {
    ctx.textAlign = "right";
    ctx.fillStyle = PAL.muted;
    ctx.font = "bold 18px DM-Sans-Bold";
    ctx.fillText(`Drawn by ${player.name}`, W - 48, 310);
  }

  // Card title
  ctx.textAlign = "left";
  ctx.fillStyle = PAL.frameOuter;
  ctx.font = "bold 40px DM-Serif-Bold";
  ctx.fillText(card.title, 48, 366);

  // Card description
  ctx.fillStyle = PAL.ink;
  ctx.font = "28px DM-Sans";
  const lines = wrapText(ctx, card.text, W - 96, 3);
  lines.forEach((ln, idx) => ctx.fillText(ln, 48, 430 + idx * 40));

  return canvas.toBuffer("image/png");
}

export async function renderPropertyCard(tileIndex, game) {
  ensureFonts();
  const tile = BOARD[tileIndex];
  const W = 680, H = 820;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const grp = tile.group ? COLOR_GROUPS[tile.group] : null;
  const headerColor = grp ? grp.hex : tile.type === "railroad" ? "#334155" : "#1D4ED8";

  ctx.fillStyle = PAL.cream;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PAL.frameOuter;
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, W - 28, H - 28);

  // Title header block
  ctx.fillStyle = headerColor;
  ctx.fillRect(30, 30, W - 60, 168);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "bold 18px DM-Sans-Bold";
  ctx.fillText(grp ? grp.label.toUpperCase() : tile.type.toUpperCase(), W / 2, 74);

  ctx.fillStyle = PAL.white;
  ctx.font = "bold 42px DM-Serif-Bold";
  ctx.fillText(tile.name, W / 2, 130);

  // Price pill
  roundRect(ctx, W / 2 - 120, 224, 240, 54, 27);
  ctx.fillStyle = PAL.frameOuter;
  ctx.fill();
  ctx.fillStyle = PAL.goldLight;
  ctx.font = "bold 28px DM-Sans-Bold";
  ctx.fillText(`PRICE  ${formatRupees(tile.price)}`, W / 2, 251);

  // Rent table
  let ry = 328;
  const rows = tile.type === "property"
    ? [
        ["Base Rent", formatRupees(tile.rent[0])],
        ["Full Set (2×)", formatRupees(tile.rent[0] * 2)],
        ["With 1 House", formatRupees(tile.rent[1])],
        ["With 2 Houses", formatRupees(tile.rent[2])],
        ["With 3 Houses", formatRupees(tile.rent[3])],
        ["With 4 Houses", formatRupees(tile.rent[4])],
        ["With HOTEL", formatRupees(tile.rent[5])],
      ]
    : tile.type === "railroad"
      ? [
          ["1 Station Owned", formatRupees(250)],
          ["2 Stations Owned", formatRupees(500)],
          ["3 Stations Owned", formatRupees(1000)],
          ["4 Stations Owned", formatRupees(2000)],
        ]
      : [
          ["1 Utility Owned", "40× Dice Roll"],
          ["2 Utilities Owned", "100× Dice Roll"],
        ];

  for (const [label, val] of rows) {
    ctx.textAlign = "left";
    ctx.fillStyle = PAL.ink;
    ctx.font = "24px DM-Sans";
    ctx.fillText(label, 68, ry);
    ctx.textAlign = "right";
    ctx.fillStyle = PAL.frameOuter;
    ctx.font = "bold 26px DM-Sans-Bold";
    ctx.fillText(val, W - 68, ry);
    ctx.strokeStyle = "rgba(30,41,59,0.12)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(68, ry + 24);
    ctx.lineTo(W - 68, ry + 24);
    ctx.stroke();
    ry += 48;
  }

  // Footer meta
  ctx.textAlign = "center";
  ctx.fillStyle = PAL.muted;
  ctx.font = "bold 20px DM-Sans-Bold";
  const footer = grp
    ? `House Cost: ${formatRupees(grp.houseCost)}   •   Mortgage: ${formatRupees(tile.mortgage)}`
    : `Mortgage Value: ${formatRupees(tile.mortgage)}`;
  ctx.fillText(footer, W / 2, H - 96);

  const st = game?.properties?.[tileIndex];
  const owner = st ? getPlayerById(game, st.ownerId) : null;
  roundRect(ctx, 68, H - 68, W - 136, 40, 20);
  ctx.fillStyle = owner ? PAL.emerald : PAL.saffron;
  ctx.fill();
  ctx.fillStyle = PAL.white;
  ctx.font = "bold 18px DM-Sans-Bold";
  ctx.fillText(owner ? `OWNED BY ${owner.name.toUpperCase()}` : "AVAILABLE TO BUY", W / 2, H - 48);

  return canvas.toBuffer("image/png");
}
