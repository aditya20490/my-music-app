// Piano Tiles: makes a level for ONE song.
//
// 1) getBeatMap(song): the phone listens to the song file once (native `BeatMap` module) and finds where the beats and notes
//    are. The result is saved, so the second time is instant. If the song cannot be read (or this build has no native part)
//    a rhythm is made up from the song itself (its name, length, ...), so even then no two songs get the same level.
// 2) buildLevel(map, level, seedText): turns that into falling tiles for Easy / Normal / Hard.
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

const CACHE_VERSION = 'v1';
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

// ---------- a made-up rhythm (only when the real one cannot be read) ----------
function estimateMap(song, durationSec) {
  const seed = hashText((song.title || '') + '|' + (song.artist || '') + '|' + String(song.id) + '|' + Math.round((durationSec || 0) * 10));
  const rand = rng(seed);
  const bpm = 70 + Math.floor(rand() * 80); // 70 - 149
  const beat = 60000 / bpm;
  const dur = Math.max(30, durationSec || 180) * 1000;
  const style = Math.floor(rand() * 4); // how busy the song feels
  const onsets = [];
  const start = 800 + rand() * beat;
  for (let t = start, n = 0; t < dur - 1000; t += beat / 2, n++) {
    const downbeat = n % 8 === 0;
    const onBeat = n % 2 === 0;
    let p = onBeat ? 0.78 : 0.32 + style * 0.09;
    if (downbeat) p = 1;
    if (rand() < p) {
      const jitter = (rand() - 0.5) * 16;
      onsets.push({ t: t + jitter, s: downbeat ? 1 : onBeat ? 0.6 + rand() * 0.3 : 0.3 + rand() * 0.3, b: downbeat ? 0 : Math.floor(rand() * 3) });
    }
  }
  return { bpm: bpm, durationMs: dur, onsets: onsets, source: 'estimate' };
}

function fromFlat(flat, bpm, durationMs) {
  const onsets = [];
  for (let i = 0; i + 2 < flat.length; i += 3) onsets.push({ t: flat[i], s: flat[i + 1], b: flat[i + 2] });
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
    const map = fromFlat(o.o, o.bpm, o.dur);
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
    map.onsets.forEach((x) => flat.push(Math.round(x.t), Math.round(x.s * 100) / 100, x.b));
    await AS.setItem('mm_beatmap_' + key, JSON.stringify({ bpm: Math.round(map.bpm * 10) / 10, dur: Math.round(map.durationMs), o: flat }));
  } catch (e) {}
}

// Resolves { bpm, durationMs, onsets: [{ t (ms), s (0..1), b (0 bass | 1 middle | 2 high) }], source: 'audio' | 'estimate' }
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
        if (r && Array.isArray(r.onsets) && r.onsets.length >= 12) {
          map = fromFlat(r.onsets, r.bpm, r.durationMs);
          writeCache(key, map);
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
// pw / gw: how exact a tap must be (ms) for Perfect / Good. travel: ms a tile takes to fall to the line.
export const LEVELS = {
  easy: { id: 'easy', minStrength: 0.5, minGap: 430, pw: 100, gw: 230, travel: 1750 },
  normal: { id: 'normal', minStrength: 0.3, minGap: 270, pw: 80, gw: 180, travel: 1450 },
  hard: { id: 'hard', minStrength: 0.16, minGap: 165, pw: 62, gw: 140, travel: 1150 },
};
export const LEVEL_IDS = ['easy', 'normal', 'hard'];
export const LANES = 4;

// Turns the song's beat map into tiles: [{ time (ms), lane (0..3), idx }]
export function buildLevel(map, levelId, seedText) {
  const L = LEVELS[levelId] || LEVELS.normal;
  if (!map || !map.onsets) return { tiles: [], level: L };
  const rand = rng(hashText(String(seedText) + '|' + L.id));

  // 1) keep the strong hits, never closer than minGap (when two are close the stronger one stays)
  const picked = [];
  map.onsets.forEach((o) => {
    if (o.s < L.minStrength || o.t < 600) return;
    const last = picked.length ? picked[picked.length - 1] : null;
    if (last && o.t - last.t < L.minGap) {
      if (o.s > last.s) picked[picked.length - 1] = o;
      return;
    }
    picked.push(o);
  });

  // 2) quiet parts: if nothing is picked for a long time, follow the song's tempo so the game never goes empty
  const out = [];
  const beat = map.bpm >= 50 && map.bpm <= 200 ? 60000 / map.bpm : 0;
  const step = beat ? Math.max(L.minGap, beat * (L.id === 'hard' ? 1 : 2)) : 0;
  const maxQuiet = L.id === 'easy' ? 3200 : 2600;
  for (let i = 0; i < picked.length; i++) {
    const prevT = out.length ? out[out.length - 1].t : 600;
    if (step && picked[i].t - prevT > maxQuiet) {
      for (let t = prevT + step; t < picked[i].t - L.minGap; t += step) out.push({ t: t, s: 0.2, b: Math.floor(rand() * 3) });
    }
    out.push(picked[i]);
  }
  const endT = (map.durationMs || 0) - 1500;
  if (step && out.length && endT > 0) {
    let t = out[out.length - 1].t + maxQuiet;
    while (t < endT) {
      out.push({ t: t, s: 0.2, b: Math.floor(rand() * 3) });
      t += step;
    }
  }

  // 3) which lane: bass hits sit on the left lanes, high sounds on the right lanes, so the tiles "look like" the music
  const tiles = [];
  const laneFree = [-1e9, -1e9, -1e9, -1e9]; // when each lane may get its next tile (tiles are tall, they must not overlap)
  const laneGap = Math.max(L.minGap, 240);
  let lastLane = -1;
  let streak = 0;
  out.forEach((o) => {
    const base = o.b === 0 ? [0, 1] : o.b === 1 ? [1, 2] : [2, 3];
    let cands = base.filter((l) => o.t - laneFree[l] >= laneGap);
    if (cands.length === 0) cands = [0, 1, 2, 3].filter((l) => o.t - laneFree[l] >= laneGap);
    if (cands.length === 0) return;
    // not the same lane again and again
    const varied = cands.filter((l) => !(l === lastLane && streak >= 1));
    const pool = varied.length ? varied : cands;
    const lane = pool[Math.floor(rand() * pool.length)];
    streak = lane === lastLane ? streak + 1 : 0;
    lastLane = lane;
    laneFree[lane] = o.t;
    tiles.push({ time: o.t, lane: lane, idx: tiles.length });
  });
  return { tiles: tiles, level: L };
}
