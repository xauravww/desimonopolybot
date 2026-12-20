// Desi Monopoly — global leaderboard (Redis, with in-memory fallback)
// Every finished game writes one row per player. A win adds 1 to the win
// count; net worth is the tie-breaker. Keys are separate for all-time and
// for the current ISO week, so "This Week" starts fresh every Monday.

import { logEvent, hrNow, msSince } from "./event-log.js";

const MAX_BEST = 999_999;
const PREFIX = process.env.LB_PREFIX || "desimonopoly:lb";
const ALL_KEY = `${PREFIX}:all`;
const WEEK_KEY = (week) => `${PREFIX}:week:${week}`;
const PLAYER_KEY = (member) => `${PREFIX}:player:${member}`;

// In-memory fallback so a test or a short Redis outage never breaks a game.
const memory = new Map(); // member -> { name, isAi, winsAll, gamesAll, bestAll, winsWeek, gamesWeek, bestWeek, week }

let redisModPromise = null;
async function getRedis() {
  if (process.env.MONOPOLY_MEMORY_ONLY === "1") return null;
  if (!redisModPromise) {
    redisModPromise = import("./redis.js")
      .then((m) => m.redisClient)
      .catch(() => null);
  }
  const client = await redisModPromise;
  if (client && client.isOpen) return client;
  return null;
}

export function isoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function scoreFor(wins, best) {
  return Math.round(wins) * 1_000_000 + Math.max(0, Math.min(MAX_BEST, Math.round(best || 0)));
}

function memberFor(row) {
  if (row.isAi) {
    const slug = String(row.name || "ai").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ai";
    return `ai:${slug}`;
  }
  return `user:${String(row.id || "guest")}`;
}

function emptyRow(member, week) {
  return {
    member,
    name: "Player",
    isAi: false,
    winsAll: 0,
    gamesAll: 0,
    bestAll: 0,
    winsWeek: 0,
    gamesWeek: 0,
    bestWeek: 0,
    week,
  };
}

// Write one finished game: every player gets a game, the winner gets a win.
export async function recordGameResult({ players = [] } = {}) {
  if (!players.length) return { ok: false, saved: 0 };
  const started = hrNow();
  const week = isoWeekKey();
  const redis = await getRedis();
  let saved = 0;

  for (const p of players) {
    const row = {
      id: p.id,
      name: String(p.name || "Player").slice(0, 18),
      isAi: Boolean(p.isAi),
      netWorth: Math.max(0, Number(p.netWorth) || 0),
      winner: Boolean(p.winner),
    };
    const member = memberFor(row);
    let st;
    let writes;

    if (redis) {
      try {
        const old = await redis.hGetAll(PLAYER_KEY(member));
        st = Object.keys(old).length ? {
          name: old.name || row.name,
          isAi: old.isAi === "1",
          winsAll: Number(old.winsAll) || 0,
          gamesAll: Number(old.gamesAll) || 0,
          bestAll: Number(old.bestAll) || 0,
          winsWeek: old.week === week ? Number(old.winsWeek) || 0 : 0,
          gamesWeek: old.week === week ? Number(old.gamesWeek) || 0 : 0,
          bestWeek: old.week === week ? Number(old.bestWeek) || 0 : 0,
          week,
        } : emptyRow(member, week);
      } catch {
        st = memory.get(member) || emptyRow(member, week);
      }
      if (st.week !== week) {
        st.winsWeek = 0;
        st.gamesWeek = 0;
        st.bestWeek = 0;
        st.week = week;
      }
      st.name = row.name;
      st.isAi = row.isAi;
      st.gamesAll += 1;
      st.gamesWeek += 1;
      st.bestAll = Math.max(st.bestAll, row.netWorth);
      st.bestWeek = Math.max(st.bestWeek, row.netWorth);
      if (row.winner) {
        st.winsAll += 1;
        st.winsWeek += 1;
      }
      const allScore = scoreFor(st.winsAll, st.bestAll);
      const weekScore = scoreFor(st.winsWeek, st.bestWeek);
      writes = redis.multi()
        .hSet(PLAYER_KEY(member), {
          name: st.name,
          isAi: st.isAi ? "1" : "0",
          winsAll: String(st.winsAll),
          gamesAll: String(st.gamesAll),
          bestAll: String(st.bestAll),
          winsWeek: String(st.winsWeek),
          gamesWeek: String(st.gamesWeek),
          bestWeek: String(st.bestWeek),
          week: st.week,
        })
        .zAdd(ALL_KEY, { score: allScore, value: member })
        .zAdd(WEEK_KEY(week), { score: weekScore, value: member })
        .expire(WEEK_KEY(week), 60 * 60 * 24 * 21)
        .exec();
      try {
        await writes;
        saved += 1;
        continue;
      } catch {
        // fall through to memory on a Redis write error
        memory.set(member, st);
        saved += 1;
        continue;
      }
    }

    st = memory.get(member) || emptyRow(member, week);
    if (st.week !== week) {
      st.winsWeek = 0;
      st.gamesWeek = 0;
      st.bestWeek = 0;
      st.week = week;
    }
    st.name = row.name;
    st.isAi = row.isAi;
    st.gamesAll += 1;
    st.gamesWeek += 1;
    st.bestAll = Math.max(st.bestAll, row.netWorth);
    st.bestWeek = Math.max(st.bestWeek, row.netWorth);
    if (row.winner) {
      st.winsAll += 1;
      st.winsWeek += 1;
    }
    memory.set(member, st);
    saved += 1;
  }

  logEvent("leaderboard", {
    players: players.length,
    saved,
    week,
    ms: msSince(started),
    store: redis ? "redis" : "memory",
  });
  return { ok: true, saved, week };
}

// Top N for the chosen period. Weekend/old keys age out by TTL.
export async function topPlayers(period = "all", limit = 50) {
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 50));
  const week = isoWeekKey();
  const zkey = period === "week" ? WEEK_KEY(week) : ALL_KEY;
  const redis = await getRedis();

  if (redis) {
    try {
      const members = await redis.zRange(zkey, 0, safeLimit - 1, { REV: true });
      if (!members.length) return { period, week, entries: [] };
      const rows = await Promise.all(members.map(async (member) => {
        const h = await redis.hGetAll(PLAYER_KEY(member));
        return { member, h };
      }));
      const entries = rows.map(({ member, h }, i) => {
        const isAi = h.isAi === "1";
        const wins = period === "week" ? Number(h.winsWeek) || 0 : Number(h.winsAll) || 0;
        const games = period === "week" ? Number(h.gamesWeek) || 0 : Number(h.gamesAll) || 0;
        const best = period === "week" ? Number(h.bestWeek) || 0 : Number(h.bestAll) || 0;
        return {
          rank: i + 1,
          id: member,
          name: h.name || "Player",
          isAi,
          wins,
          games,
          bestNetWorth: best,
        };
      });
      return { period, week, entries };
    } catch {
      // fall through to memory
    }
  }

  const rows = [];
  for (const [member, st] of memory) {
    const wins = period === "week" ? st.winsWeek : st.winsAll;
    const games = period === "week" ? st.gamesWeek : st.gamesAll;
    const best = period === "week" ? st.bestWeek : st.bestAll;
    rows.push({ member, name: st.name, isAi: st.isAi, wins, games, bestNetWorth: best, score: scoreFor(wins, best) });
  }
  rows.sort((a, b) => b.score - a.score);
  return {
    period,
    week,
    entries: rows.slice(0, safeLimit).map((r, i) => ({
      rank: i + 1,
      id: r.member,
      name: r.name,
      isAi: r.isAi,
      wins: r.wins,
      games: r.games,
      bestNetWorth: r.bestNetWorth,
    })),
  };
}
