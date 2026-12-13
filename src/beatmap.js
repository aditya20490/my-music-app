// Piano Tiles: makes a level for ONE song.
//
// 1) getBeatMap(song): the phone listens to the song file once (native `BeatMap` module) and finds, for every hit in the
//    song: when it happens, how strong it is, which part of the sound it is (bass / middle / high), which NOTE it is (pitch)
//    and how long it keeps ringing. The result is saved, so the second time is instant. If the song cannot be read (or this
//    build has no native part) a rhythm is made up from the song itself (its name, length, ...), so even then no two songs
//    get the same level.
// 2) buildLevel(map, level, seedText): turns that into the falling tiles for Easy / Normal / Hard:
//      - the tile SPEED follows the song's tempo (a fast song falls fast, a slow song falls slow),
//      - every tile sits exactly on a real hit of the song (strong hits first), never more crowded than the level allows,
//      - a note that rings for a long time becomes a long HOLD tile (but only where nothing else is going on),
//      - a quick run of notes that goes up (or down) becomes a diagonal SLIDE tile (Normal / Hard),
//      - the LANE follows the melody: low notes on the left, high notes on the right, never the same lane over and over,
//      - the colours of the board follow how loud / busy each part of the song is (calm = blue, building = gold, big = pink).
import { NativeModules } from 'react-native';

let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}
const Native = NativeModules ? NativeModules.BeatMap : null;
export const BEATMAP_AVAILABLE = !!(Native && Native.analyze);

const CACHE_VERSION = 'v2';
const memory = new Map();
const pending = new Map();

// ---------- small seeded random numbers (same text in = same numbers out) ----------
function hashText(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function songKey(song) {
  return CACHE_VERSION + ':' + String(song.id) + ':' + Math.round((song.duration || 0) * 10);
}

// ---------- a made-up rhythm and melody (only when the real song cannot be read) ----------
function estimateMap(song, durationSec) {
  const seed = hashText((song.title || '') + '|' + (song.artist || '') + '|' + String(song.id) + '|' + Math.round((durationSec || 0) * 10));
  const rand = rng(seed);
  const bpm = 70 + Math.floor(rand() * 80); // 70 - 149
  const beat = 60000 / bpm;
  const dur = Math.max(30, durationSec || 180) * 1000;
  const style = Math.floor(rand() * 4); // how busy the song feels
  const onsets = [];
  const start = 800 + rand() * beat;
  let pitch = 60;
  const walk = [-3, -2, -1, -1, 0, 1, 1, 2, 3, 4];
  for (let t = start, n = 0; t < dur - 1000; t += beat / 2, n++) {
    const downbeat = n % 8 === 0;
    const onBeat = n % 2 === 0;
    let p = onBeat ? 0.78 : 0.32 + style * 0.09;
    if (downbeat) p = 1;
    if (rand() < p) {
      const jitter = (rand() - 0.5) * 16;
      pitch = Math.max(48, Math.min(78, pitch + walk[Math.floor(rand() * walk.length)]));
      const long = downbeat && rand() < 0.5;
      onsets.push({
        t: t + jitter,
        s: downbeat ? 1 : onBeat ? 0.6 + rand() * 0.3 : 0.3 + rand() * 0.3,
        b: downbeat ? 0 : Math.floor(rand() * 3),
        p: pitch,
        d: long ? beat * (2 + rand() * 2) : 120 + rand() * 180,
      });
    }
  }
  return { bpm: bpm, durationMs: dur, onsets: onsets, source: 'estimate' };
}

function fromFlat(flat, bpm, durationMs, stride) {
  const st = stride === 5 ? 5 : 3;
  const onsets = [];
  for (let i = 0; i + st - 1 < flat.length; i += st) {
    onsets.push({ t: flat[i], s: flat[i + 1], b: flat[i + 2], p: st === 5 ? flat[i + 3] : 0, d: st === 5 ? flat[i + 4] : 0 });
  }
  return { bpm: bpm || 0, durationMs: durationMs || 0, onsets: onsets, source: 'audio' };
}

async function readCache(key) {
  if (memory.has(key)) return memory.get(key);
  if (!AS) return null;
  try {
    const raw = await AS.getItem('mm_beatmap_' + key);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || !Array.isArray(o.o)) return null;
    const map = fromFlat(o.o, o.bpm, o.dur, 5);
    memory.set(key, map);
    return map;
  } catch (e) {
    return null;
  }
}
async function writeCache(key, map) {
  memory.set(key, map);
  if (!AS) return;
  try {
    const flat = [];
    map.onsets.forEach((x) => flat.push(Math.round(x.t), Math.round(x.s * 100) / 100, x.b, Math.round((x.p || 0) * 10) / 10, Math.round(x.d || 0)));
    await AS.setItem('mm_beatmap_' + key, JSON.stringify({ bpm: Math.round(map.bpm * 10) / 10, dur: Math.round(map.durationMs), o: flat }));
  } catch (e) {}
}

// Resolves { bpm, durationMs, onsets: [{ t (ms), s (0..1), b (0 bass | 1 middle | 2 high), p (pitch), d (ring time, ms) }], source }
export async function getBeatMap(song, durationSec) {
  if (!song) return null;
  const key = songKey(song);
  const cached = await readCache(key);
  if (cached) return cached;
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    let map = null;
    if (BEATMAP_AVAILABLE && song.uri) {
      try {
        const r = await Native.analyze(song.uri);
        if (r && Array.isArray(r.onsets)) {
          const m = fromFlat(r.onsets, r.bpm, r.durationMs, r.stride);
          if (m.onsets.length >= 12) {
            map = m;
            writeCache(key, map);
          }
        }
      } catch (e) {
        map = null;
      }
    }
    if (!map) map = estimateMap(song, durationSec || song.duration || 0); // not saved: a later try may read the real song
    return map;
  })();
  pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}

// Stop a running analysis (the song was skipped)
export function cancelBeatMap() {
  try {
    if (Native && Native.cancel) Native.cancel();
  } catch (e) {}
}

// ---------- difficulty ----------
// stepMin / stepMax: the shortest / longest time (seconds) one tile "slot" may last. A normal tile is one slot tall, and
//   the song's tempo picks the slot inside this range, so a faster song falls faster.
// rate: about how many tiles per second over the whole song. hold / dual / slide: how often these special tiles appear.
// maxGap: when the screen would stay empty for longer than this (ms) the next best hit is added.
export const LEVELS = {
  easy: { id: 'easy', stepMin: 0.46, stepMax: 0.72, rate: 1.45, minStrength: 0.2, hold: 0.12, holdInside: 2, dual: 0, slide: 0, maxGap: 1700 },
  normal: { id: 'normal', stepMin: 0.34, stepMax: 0.56, rate: 2.2, minStrength: 0.1, hold: 0.16, holdInside: 3, dual: 0.06, slide: 0.35, maxGap: 1350 },
  hard: { id: 'hard', stepMin: 0.26, stepMax: 0.44, rate: 3.0, minStrength: 0.05, hold: 0.14, holdInside: 2, dual: 0.14, slide: 0.6, maxGap: 1050 },
};
export const LEVEL_IDS = ['easy', 'normal', 'hard'];
export const LANES = 4;

function pickStep(bpm, L) {
  const lo = L.stepMin * 1000;
  const hi = L.stepMax * 1000;
  const beat = 60000 / (bpm >= 50 && bpm <= 210 ? bpm : 100);
  const mid = Math.sqrt(lo * hi);
  let best = beat;
  let bestD = 1e9;
  for (let k = -3; k <= 3; k++) {
    const c = beat * Math.pow(2, k);
    const d = Math.abs(Math.log(c / mid)) + (c < lo * 0.97 || c > hi * 1.03 ? 3 : 0);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return Math.round(Math.max(lo, Math.min(hi, best)));
}

// Calm / building / big parts of the song: 0 = blue, 1 = gold, 2 = pink. [{ t (ms), k }]
function buildThemes(onsets, durMs) {
  const W = 8000;
  const n = Math.max(1, Math.ceil(durMs / W));
  const e = new Array(n).fill(0);
  onsets.forEach((o) => {
    const i = Math.min(n - 1, Math.floor(o.t / W));
    e[i] += o.s;
  });
  e[n - 1] = n > 3 ? e[n - 2] : e[n - 1]; // the last window is usually cut short, do not let it count as "quiet"
  const sorted = e.slice().sort((a, b) => a - b);
  const q1 = sorted[Math.floor(n * 0.34)];
  const q2 = sorted[Math.floor(n * 0.67)];
  const mean = e.reduce((x, y) => x + y, 0) / n;
  const flat = sorted[n - 1] - sorted[0] < mean * 0.45; // every part sounds alike: colours follow the position in the song instead
  let k = e.map((v, i) => {
    if (flat) {
      const f = i / n;
      return f < 0.1 ? 0 : f < 0.35 ? 1 : f < 0.75 ? 2 : f < 0.9 ? 1 : 0;
    }
    return v <= q1 ? 0 : v <= q2 ? 1 : 2;
  });
  // the very start is calm, and short flickers are smoothed away
  for (let pass = 0; pass < 3; pass++) {
    k = k.map((v, i) => {
      const a = i > 0 ? k[i - 1] : v;
      const b = i < n - 1 ? k[i + 1] : v;
      return a === b ? a : v;
    });
  }
  const out = [{ t: 0, k: 0 }];
  for (let i = 1; i < n; i++) {
    if (k[i] !== out[out.length - 1].k) out.push({ t: i * W, k: k[i] });
  }
  return out;
}

// Turns the song's map into tiles.
// Returns { tiles, level, step (ms), themes, endMs }.
// A tile: { id, type: 'tap' | 'hold' | 'slide', lane, endLane, s, e, jt, len }
//   s = the moment (ms) the tile's bottom edge reaches the hit line, e = the moment its top edge reaches it (so e - s = its height in time),
//   jt = the moment the tile should be played (centre of a tap, start of a hold / slide).
export function buildLevel(map, levelId, seedText) {
  const L = LEVELS[levelId] || LEVELS.normal;
  const empty = { tiles: [], level: L, step: 0, themes: [{ t: 0, k: 0 }], endMs: (map && map.durationMs) || 0 };
  if (!map || !map.onsets) return empty;
  const rand = rng(hashText(String(seedText) + '|' + L.id));
  const endMs = map.durationMs || 0;
  const ons = map.onsets.filter((o) => o.t >= 700 && (!endMs || o.t <= endMs - 500)).sort((a, b) => a.t - b.t);
  if (ons.length < 8) return empty;
  const step = pickStep(map.bpm, L);
  const half = step / 2;
  const lastMs = Math.max(endMs, ons[ons.length - 1].t + 2000);
  const themes = buildThemes(ons, lastMs);

  // which parts of the timeline are already taken by a tile (10 ms cells)
  const CELL = 10;
  const occ = new Uint8Array(Math.ceil(lastMs / CELL) + 400);
  const free = (s, e) => {
    for (let c = Math.max(0, Math.floor(s / CELL)); c < Math.ceil(e / CELL); c++) if (occ[c]) return false;
    return true;
  };
  const take = (s, e) => {
    for (let c = Math.max(0, Math.floor(s / CELL)); c < Math.ceil(e / CELL); c++) occ[c] = 1;
  };

  const chosen = []; // { o, type, s, e, jt, len, partner }
  const BUD = 5000;
  // never more tiles than fit (about 90% of the time can be covered by tiles), and about the level's rate
  const cap = Math.max(2, Math.min(Math.ceil(L.rate * (BUD / 1000) * 1.15), Math.floor((0.92 * BUD) / step)));
  const winCount = {};
  const wi = (t) => Math.floor(t / BUD);
  const bump = (t) => {
    winCount[wi(t)] = (winCount[wi(t)] || 0) + 1;
  };

  // --- A) long ringing notes become holds, but only where the song is calm (nothing else would be lost) ---
  const maxHold = 4 * step;
  const holds = [];
  ons.forEach((o, i) => {
    const ring = Math.min(o.d || 0, maxHold);
    if (ring < 2 * step || o.s < 0.15) return;
    let inside = 0;
    for (let j = i + 1; j < ons.length && ons[j].t < o.t + ring; j++) {
      if (ons[j].s >= 0.3 && ons[j].t > o.t + half) inside++;
    }
    holds.push({ o: o, len: Math.round(ring), inside: inside, pr: o.s * Math.min(1, ring / (3 * step)) });
  });
  holds.sort((a, b) => b.pr - a.pr);
  const holdMax = Math.floor((lastMs / 1000) * L.rate * L.hold);
  let holdN = 0;
  // first the holds that lose almost nothing, then (so that every song gets some) strong ones that replace a few taps
  [L.holdInside, 99].forEach((limit, pass) => {
    const goal = pass === 0 ? holdMax : Math.ceil(holdMax * 0.6);
    for (let i = 0; i < holds.length && holdN < goal; i++) {
      const h = holds[i];
      if (h.done || h.inside > limit || (pass === 1 && h.o.s < 0.5)) continue;
      const s = h.o.t;
      const e = s + h.len;
      if (!free(s - half, e + 40)) continue;
      take(s - half * 0.2, e);
      bump(s);
      chosen.push({ o: h.o, type: 'hold', s: s, e: e, jt: s, len: h.len });
      h.done = true;
      holdN++;
    }
  });

  // --- B) the strongest hits become taps, spread over the whole song ---
  const pool = ons.map((o) => ({ o: o, pr: o.s * (o.b === 1 && o.p > 0 ? 1.4 : o.b === 2 ? 0.9 : 1) + rand() * 0.02 })).sort((a, b) => b.pr - a.pr);
  const used = new Set();
  const takeTap = (o) => {
    chosen.push({ o: o, type: 'tap', s: o.t - half, e: o.t + half, jt: o.t, len: step });
    take(o.t - half, o.t + half);
    bump(o.t);
    used.add(o);
  };
  pool.forEach((c) => {
    const o = c.o;
    if (o.s < L.minStrength) return;
    if ((winCount[wi(o.t)] || 0) >= cap) return;
    if (!free(o.t - half, o.t + half)) return;
    takeTap(o);
  });

  // --- C) screen would be empty for too long: add the best remaining hit in that gap ---
  for (let guard = 0; guard < 400; guard++) {
    chosen.sort((a, b) => a.s - b.s);
    let worst = -1;
    let worstGap = L.maxGap;
    let prevE = 600;
    for (let i = 0; i <= chosen.length; i++) {
      const nextS = i < chosen.length ? chosen[i].s : lastMs - 800;
      const gap = nextS - prevE;
      if (gap > worstGap) {
        worstGap = gap;
        worst = i;
      }
      if (i < chosen.length) prevE = Math.max(prevE, chosen[i].e);
    }
    if (worst < 0) break;
    const gs = worst === 0 ? 600 : Math.max(...chosen.slice(0, worst).map((c) => c.e));
    const ge = worst < chosen.length ? chosen[worst].s : lastMs - 800;
    let best = null;
    for (let i = 0; i < pool.length; i++) {
      const o = pool[i].o;
      if (used.has(o) || o.s < 0.04) continue;
      if (o.t - half < gs || o.t + half > ge) continue;
      if (!free(o.t - half, o.t + half)) continue;
      if (!best || o.s > best.s) best = o;
    }
    if (!best) {
      // nothing to add here: remember not to look at this gap again
      occ.fill(1, Math.floor(gs / CELL), Math.ceil(ge / CELL));
      continue;
    }
    takeTap(best);
  }
  chosen.sort((a, b) => a.s - b.s);
  if (chosen.length < 6) return empty;

  // --- D) two hits at the same moment (a bass + a high sound) can become two tiles at once ---
  if (L.dual > 0) {
    chosen.forEach((c) => {
      if (c.type !== 'tap' || c.o.s < 0.55 || rand() > L.dual * 3) return;
      for (let i = 0; i < ons.length; i++) {
        const q = ons[i];
        if (q === c.o || used.has(q) || q.b === c.o.b || q.s < 0.35) continue;
        if (Math.abs(q.t - c.o.t) <= 55) {
          c.partner = q;
          used.add(q);
          break;
        }
      }
    });
  }

  // --- E) lanes: the melody decides. Low notes left, high notes right; the song's own pitch range is split in 4 equal parts ---
  // rank every note by its pitch (ties are broken at random) and give each quarter of the ranking its own lane
  const withPitch = chosen.filter((c) => c.o.p > 0);
  const usePitch = withPitch.length >= 8;
  if (usePitch) {
    withPitch
      .map((c) => ({ c: c, k: c.o.p + rand() * 0.9 }))
      .sort((a, b) => a.k - b.k)
      .forEach((x, i) => {
        x.c.pitchLane = Math.min(LANES - 1, Math.floor((i * LANES) / withPitch.length));
      });
  }
  const WISH = [
    [0.4, 0.35, 0.2, 0.05],
    [0.2, 0.3, 0.3, 0.2],
    [0.05, 0.2, 0.35, 0.4],
  ];
  const laneFromBand = (b) => {
    const w = WISH[b] || WISH[1];
    let r = rand();
    for (let l = 0; l < LANES; l++) {
      r -= w[l];
      if (r <= 0) return l;
    }
    return LANES - 1;
  };
  const wishLane = (c) => (c.pitchLane !== undefined ? c.pitchLane : laneFromBand(c.o.b));
  let prev1 = -1;
  let prev2 = -1;
  let prevT = -1e9;
  const used4 = [0, 0, 0, 0];
  let done = 0;
  chosen.forEach((c) => {
    const want = wishLane(c);
    let bestLane = want;
    let bestCost = 1e9;
    for (let l = 0; l < LANES; l++) {
      let cost = Math.abs(l - want) * 1.0 + rand() * 0.45 + ((used4[l] + 1) / (done + 4) - 0.25) * 4; // keep all 4 lanes in use
      if (l === prev1) cost += c.jt - prevT < 700 ? 1.7 : 0.9;
      if (l === prev2) cost += 0.45;
      if (l === prev1 && l === prev2) cost += 3;
      if (cost < bestCost) {
        bestCost = cost;
        bestLane = l;
      }
    }
    c.lane = bestLane;
    used4[bestLane] += 1;
    done += 1;
    prev2 = prev1;
    prev1 = bestLane;
    prevT = c.jt;
    if (c.partner) {
      const w2 = laneFromBand(c.partner.b);
      let l2 = w2 === bestLane ? (bestLane >= 2 ? bestLane - 2 + (rand() < 0.5 ? 0 : 1) : bestLane + 2 - (rand() < 0.5 ? 0 : 1)) : w2;
      l2 = Math.max(0, Math.min(LANES - 1, l2));
      if (l2 === bestLane) l2 = (bestLane + 2) % LANES;
      c.lane2 = l2;
    }
  });

  // --- F) a quick run of notes going up (or down) becomes one diagonal slide ---
  const tiles = [];
  let lastSlideEnd = -1e9;
  for (let i = 0; i < chosen.length; i++) {
    const c = chosen[i];
    if (L.slide > 0 && c.type === 'tap' && !c.partner && c.o.p > 0 && c.s - lastSlideEnd > 9000 && rand() < L.slide) {
      // walk forward while the tiles follow each other closely and the pitch keeps going the same way
      let j = i;
      let dir = 0;
      let lastP = c.o.p;
      let pitched = 1;
      while (j + 1 < chosen.length && j - i < 5) {
        const a = chosen[j];
        const b = chosen[j + 1];
        if (b.type !== 'tap' || b.partner || b.s - a.e > step * 0.6) break;
        if (b.o.p > 0) {
          const d = b.o.p - lastP;
          if (Math.abs(d) < 1) break;
          if (dir === 0) dir = d > 0 ? 1 : -1;
          else if (d * dir < 0) break;
          lastP = b.o.p;
          pitched++;
        }
        j++;
      }
      const last = chosen[j];
      if (dir !== 0 && pitched >= 3 && j - i >= 2) {
        // up = to the right, down = to the left (1 or 2 lanes); at the edge the slide is skipped
        const span = 1 + (rand() < 0.4 ? 1 : 0);
        const end = Math.max(0, Math.min(LANES - 1, c.lane + dir * span));
        if (end !== c.lane) {
          tiles.push({ type: 'slide', lane: c.lane, endLane: end, s: c.s, e: last.e, jt: c.s, len: last.e - c.s });
          lastSlideEnd = last.e;
          i = j;
          continue;
        }
      }
    }
    if (c.type === 'hold') tiles.push({ type: 'hold', lane: c.lane, endLane: c.lane, s: c.s, e: c.e, jt: c.jt, len: c.len });
    else {
      tiles.push({ type: 'tap', lane: c.lane, endLane: c.lane, s: c.s, e: c.e, jt: c.jt, len: step });
      if (c.partner) tiles.push({ type: 'tap', lane: c.lane2, endLane: c.lane2, s: c.s, e: c.e, jt: c.jt, len: step });
    }
  }
  tiles.sort((a, b) => a.s - b.s || a.lane - b.lane);
  tiles.forEach((t, i) => {
    t.id = i;
  });
  return { tiles: tiles, level: L, step: step, themes: themes, endMs: lastMs };
}
