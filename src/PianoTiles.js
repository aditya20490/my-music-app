// Piano Tiles for the song that is playing, in the look and feel of Magic Tiles:
// black tap tiles, long blue "hold" tiles (keep your finger down), diagonal "slide" tiles, a board whose colours change with the
// music (blue = calm, gold = building, pink = big), a stars / crowns progress bar, PERFECT / GREAT with a combo.
//
// The tiles are made from THIS song's own beats and notes (see beatmap.js), so every song has its own level, and the music plays
// while you tap. Tap the first tile to start (the song starts with it). A tap on an empty lane or a missed tile = GAME OVER,
// just like the real game. Several fingers work at the same time (needed for two tiles at once, or a hold + a tap).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Animated, Easing, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tr } from './i18n';
import { getBeatMap, cancelBeatMap, buildLevel, LEVELS, LEVEL_IDS, LANES } from './beatmap';

let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}
const BEST_KEY = 'mm_tiles_best_v2';
async function loadBest(id) {
  if (!AS) return null;
  try {
    const raw = await AS.getItem(BEST_KEY);
    const all = raw ? JSON.parse(raw) : {};
    return all[id] || null;
  } catch (e) {
    return null;
  }
}
async function saveBest(id, rec) {
  if (!AS) return;
  try {
    const raw = await AS.getItem(BEST_KEY);
    const all = raw ? JSON.parse(raw) : {};
    const old = all[id];
    if (!old || rec.score > old.score) {
      all[id] = rec;
      await AS.setItem(BEST_KEY, JSON.stringify(all));
    }
  } catch (e) {}
}

// board colours (top, middle, bottom of a diagonal gradient): calm / building / big
const THEMES = [
  ['#4FB8FF', '#79A4FF', '#C474FF'],
  ['#F9D938', '#F2A81D', '#DE8E15'],
  ['#FB6CD2', '#FA96F5', '#B479F5'],
];
const MILESTONES = [0.14, 0.3, 0.46, 0.63, 0.8, 0.96]; // 3 stars, then 3 crowns
const GOLD = '#FFD83D';

// first index of the (sorted by s) tiles whose s is >= x
function lowerBound(list, x) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].s < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------------------------------------------------------
// one tile. Its movement comes from the clock value (so it never re-renders while falling); it only changes look when it is pressed.
// st: 0 waiting, 1 / 2 tapped (perfect / great), 3 held right now, 4 hold finished, 5 missed
const Tile = React.memo(function Tile({ tile, st, laneW, ppm, hitY, tapH, clockVal, first, W }) {
  const h = Math.max(6, (tile.e - tile.s) * ppm);
  const D = 12000;
  const ty = clockVal.interpolate({ inputRange: [tile.e - D, tile.e + D], outputRange: [hitY - D * ppm, hitY + D * ppm] });
  const circleR = Math.max(8, W * 0.028);
  const circleBottom = Math.min(h * 0.14, tapH * 0.36);

  if (tile.type === 'tap') {
    const waiting = st === 0;
    return (
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: tile.lane * laneW,
          top: 0,
          width: laneW,
          height: h,
          backgroundColor: waiting ? '#000000' : 'rgba(42,46,80,0.34)',
          borderWidth: waiting ? 0 : 1,
          borderColor: 'rgba(255,255,255,0.22)',
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ translateY: ty }],
        }}
      >
        {first && waiting ? (
          <View style={{ position: 'absolute', left: 3, right: 3, top: 3, bottom: 3, borderWidth: 2, borderColor: 'rgba(120,220,255,0.8)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: Math.round(laneW * 0.17), fontWeight: '800', letterSpacing: 1 }}>{tr('Start').toUpperCase()}</Text>
          </View>
        ) : null}
      </Animated.View>
    );
  }

  const done = st === 4;
  const holding = st === 3;
  const isSlide = tile.type === 'slide';
  const fillY = clockVal.interpolate({ inputRange: [tile.s, tile.e], outputRange: [h, 0], extrapolate: 'clamp' });

  if (isSlide) {
    const startC = (tile.lane + 0.5) * laneW;
    const endC = (tile.endLane + 0.5) * laneW;
    const midC = (startC + endC) / 2;
    const w = laneW * 0.98;
    const skew = Math.atan(-(endC - startC) / h);
    return (
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: midC - w / 2,
          top: 0,
          width: w,
          height: h,
          overflow: 'hidden',
          transform: [{ translateY: ty }, { skewX: skew + 'rad' }],
        }}
      >
        <LinearGradient
          colors={done ? ['rgba(175,115,255,0.45)', 'rgba(135,95,225,0.30)'] : ['#FF298C', '#8F29C9']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {!done ? <View style={{ position: 'absolute', left: w / 2 - 0.8, width: 1.6, top: 14, bottom: 18, backgroundColor: 'rgba(255,255,255,0.88)' }} /> : null}
        {!done ? <Ionicons name="chevron-up" size={22} color="#fff" style={{ position: 'absolute', left: w / 2 - 11, bottom: 10 }} /> : null}
        {holding ? (
          <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h, backgroundColor: 'rgba(255,255,255,0.38)', transform: [{ translateY: fillY }] }} />
        ) : null}
      </Animated.View>
    );
  }

  // hold tile
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: tile.lane * laneW,
        top: 0,
        width: laneW,
        height: h,
        overflow: 'hidden',
        transform: [{ translateY: ty }],
      }}
    >
      <LinearGradient
        colors={done ? ['rgba(105,168,255,0.56)', 'rgba(135,128,215,0.34)'] : ['#19A3FF', '#0A4A8A', '#000000']}
        locations={done ? [0, 1] : [0, 0.45, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={{ position: 'absolute', left: laneW / 2 - 0.75, width: 1.5, top: 14, bottom: circleBottom + circleR * 2, backgroundColor: done ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.88)' }} />
      <View
        style={{
          position: 'absolute',
          left: laneW / 2 - circleR,
          bottom: circleBottom,
          width: circleR * 2,
          height: circleR * 2,
          borderRadius: circleR,
          borderWidth: 2,
          borderColor: done ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.9)',
        }}
      />
      {holding ? (
        <Animated.View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: h,
            backgroundColor: '#16F5FF',
            borderTopLeftRadius: laneW / 2,
            borderTopRightRadius: laneW / 2,
            transform: [{ translateY: fillY }],
          }}
        />
      ) : null}
    </Animated.View>
  );
});

// "PERFECT" / "GREAT" (pops in, fades out). A new `key` plays it again.
function Judge({ type, W, y }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 540, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  const perfect = type === 'perfect';
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: y,
        alignItems: 'center',
        opacity: v.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 0.14, 0.4, 1], outputRange: [0.75, 1.12, 1, 1] }) }],
      }}
    >
      <Text
        style={{
          fontSize: Math.round(W * 0.072),
          fontWeight: '900',
          letterSpacing: 1,
          color: perfect ? '#FFD6F2' : '#8CF6FF',
          textShadowColor: perfect ? 'rgba(255,255,255,0.95)' : 'rgba(24,168,255,0.95)',
          textShadowRadius: 9,
          textShadowOffset: { width: 0, height: 0 },
        }}
      >
        {(perfect ? tr('Perfect') : tr('Great')).toUpperCase()}
      </Text>
    </Animated.View>
  );
}

// "+2" that floats up where a hold ended
function Badge({ x, y, text }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 850, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [v]);
  return (
    <Animated.Text
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x - 40,
        width: 80,
        top: y,
        textAlign: 'center',
        color: '#fff',
        fontSize: 26,
        fontWeight: '900',
        textShadowColor: 'rgba(0,0,0,0.25)',
        textShadowRadius: 4,
        opacity: v.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -34] }) }],
      }}
    >
      {text}
    </Animated.Text>
  );
}

// bars that dance while the song is being listened to
function ListeningBars() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [v]);
  const bars = [];
  for (let i = 0; i < 7; i++) {
    const ins = [];
    const outs = [];
    for (let k = 0; k <= 8; k++) {
      ins.push(k / 8);
      outs.push(0.25 + 0.75 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (k / 8) + i * 0.9)));
    }
    bars.push(<Animated.View key={i} style={{ width: 6, height: 46, borderRadius: 3, marginHorizontal: 3, backgroundColor: '#fff', transform: [{ scaleY: v.interpolate({ inputRange: ins, outputRange: outs }) }] }} />);
  }
  return <View style={{ flexDirection: 'row', alignItems: 'center', height: 50 }}>{bars}</View>;
}

// something that drifts slowly up or down forever (board decorations). phase 0..1 = where in its trip it starts.
function Drift({ clock, phase, from, to, left, children, style }) {
  const t = useMemo(() => Animated.modulo(Animated.add(clock, phase), 1), [clock, phase]);
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: left, top: 0, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }] }, style]}>
      {children}
    </Animated.View>
  );
}

function Decor({ w, h, op }) {
  const slow = useRef(new Animated.Value(0)).current;
  const mid = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(slow, { toValue: 1, duration: 38000, easing: Easing.linear, useNativeDriver: true }));
    const b = Animated.loop(Animated.timing(mid, { toValue: 1, duration: 16000, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    b.start();
    return () => {
      a.stop();
      b.stop();
    };
  }, [slow, mid]);
  const facets = useMemo(() => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push({ left: ((i * 0.37) % 1) * w - w * 0.3, fw: w * (0.5 + ((i * 0.23) % 0.4)), fh: h * (0.28 + ((i * 0.17) % 0.3)), rot: (i % 2 ? 1 : -1) * (0.45 + (i % 3) * 0.12), a: 0.05 + (i % 3) * 0.02, phase: i / 6 });
    return out;
  }, [w, h]);
  const specks = useMemo(() => {
    const out = [];
    for (let i = 0; i < 14; i++) out.push({ left: ((i * 0.618) % 1) * w, s: 4 + (i % 3) * 2, phase: (i * 0.37) % 1 });
    return out;
  }, [w]);
  const notes = useMemo(() => {
    const out = [];
    for (let i = 0; i < 8; i++) out.push({ left: ((i * 0.43 + 0.1) % 1) * (w - 40), size: 26 + (i % 3) * 10, phase: (i * 0.29) % 1, name: i % 2 ? 'musical-notes' : 'musical-note' });
    return out;
  }, [w]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {facets.map((f, i) => (
        <Drift key={'f' + i} clock={slow} phase={f.phase} from={-h * 0.5} to={h * 0.9} left={f.left}>
          <View style={{ width: f.fw, height: f.fh, backgroundColor: 'rgba(255,255,255,' + f.a + ')', transform: [{ rotate: f.rot + 'rad' }] }} />
        </Drift>
      ))}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: op[1] }]}>
        {specks.map((p, i) => (
          <Drift key={'s' + i} clock={mid} phase={p.phase} from={-20} to={h + 20} left={p.left}>
            <View style={{ width: p.s, height: p.s, backgroundColor: 'rgba(255,245,110,0.8)', transform: [{ rotate: '35deg' }] }} />
          </Drift>
        ))}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: op[2] }]}>
        {notes.map((p, i) => (
          <Drift key={'n' + i} clock={slow} phase={p.phase} from={h + 30} to={-60} left={p.left}>
            <Ionicons name={p.name} size={p.size} color="rgba(255,255,255,0.22)" />
          </Drift>
        ))}
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------
export default function PianoTiles({ song, playing, currentTime, duration, level, onLevel, offset, onOffset, onSeek, onTogglePlay, onClose }) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [box, setBox] = useState({ w: win.width, h: win.height });
  const W = box.w;
  const H = box.h;

  // ---------- slide in ----------
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [enter]);

  // ---------- this song's level ----------
  const songId = song ? song.id : null;
  const [map, setMap] = useState(null);
  useEffect(() => {
    let alive = true;
    setMap(null);
    if (!song) return undefined;
    getBeatMap(song, duration).then((m) => {
      if (alive) setMap(m);
    });
    return () => {
      alive = false;
      cancelBeatMap();
    };
  }, [songId]);

  const levelId = LEVELS[level] ? level : 'normal';
  const built = useMemo(() => (map ? buildLevel(map, levelId, songId) : null), [map, levelId, songId]);
  const tiles = built ? built.tiles : null;
  const step = built ? built.step : 500;

  // ---------- board numbers ----------
  const laneW = W / LANES;
  const hitY = H * 0.725;
  const tapH = H * 0.215;
  const ppm = tapH / Math.max(150, step); // pixels per millisecond
  const earlyMs = step * 1.0 + 60; // how early / late a tap may be and still count
  const lateMs = step * 0.6 + 60;
  const perfectMs = Math.max(95, step * 0.3);
  const maxLen = useMemo(() => (tiles ? tiles.reduce((m, t) => Math.max(m, t.e - t.s), 0) : 0), [tiles]);
  const startT = useMemo(() => {
    if (!tiles || !tiles.length) return 0;
    const f = tiles[0];
    return f.type === 'tap' ? f.jt - step * 0.6 : f.s - step * 0.35;
  }, [tiles, step]);

  // ---------- the clock: game time in ms (song position minus the sync correction) ----------
  const clockVal = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // makes the value "native", so every falling tile is moved by the system and not by this code
    Animated.timing(clockVal, { toValue: 0, duration: 1, useNativeDriver: true }).start();
  }, [clockVal]);
  const modeRef = useRef('load'); // load | wait | play | over | done
  const [mode, setMode] = useState('load');
  const setModeBoth = (m) => {
    modeRef.current = m;
    setMode(m);
  };
  const clock = useRef({ pos: 0, at: Date.now(), running: false });
  const frozenT = useRef(0);
  const awaiting = useRef(false);
  const ignoreUntil = useRef(0);
  const offsetRef = useRef(offset || 0);
  offsetRef.current = offset || 0;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const gameTime = () => {
    if (modeRef.current !== 'play') return frozenT.current;
    const c = clock.current;
    return (c.running ? c.pos + (Date.now() - c.at) : c.pos) - offsetRef.current;
  };

  // the player tells us the position twice a second; in between we count ourselves
  useEffect(() => {
    if (modeRef.current !== 'play') return;
    const n = Date.now();
    const c = clock.current;
    if (awaiting.current) {
      if (playing) {
        awaiting.current = false;
        c.running = true;
        c.at = n;
      }
      return;
    }
    if (n < ignoreUntil.current) {
      if (!!playing !== c.running) {
        c.pos = c.running ? c.pos + (n - c.at) : c.pos;
        c.at = n;
        c.running = !!playing;
      }
      return;
    }
    const sample = (currentTime || 0) * 1000;
    if (c.running && playing) {
      const pred = c.pos + (n - c.at);
      const err = sample - pred;
      c.pos = Math.abs(err) > 300 ? sample : pred + err * 0.4;
    } else {
      c.pos = sample;
    }
    c.at = n;
    c.running = !!playing;
  }, [currentTime, playing]);

  // paused from outside while playing: show a resume button
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (mode !== 'play' || playing) {
      setPaused(false);
      return undefined;
    }
    const id = setTimeout(() => {
      if (!awaiting.current) setPaused(true);
    }, 900);
    return () => clearTimeout(id);
  }, [mode, playing]);

  // ---------- run state ----------
  const stRef = useRef(new Int8Array(0));
  const stats = useRef({ score: 0, combo: 0, maxCombo: 0, perfect: 0, great: 0 });
  const missPtr = useRef(0);
  const holds = useRef({}); // touch id -> tile index
  const reachedRef = useRef(0);
  const doneAt = useRef(0);
  const themeRef = useRef(-1);
  const [range, setRange] = useState({ a: 0, b: 0 });
  const rangeRef = useRef({ a: 0, b: 0 });
  const [, setTick] = useState(0);
  const tick = () => setTick((n) => (n + 1) % 1000000);
  const [hud, setHud] = useState({ score: 0, combo: 0, judge: null, jid: 0 });
  const [badges, setBadges] = useState([]);
  const badgeId = useRef(0);
  const [reached, setReached] = useState(0);
  const [bestRec, setBestRec] = useState(null);
  const [endInfo, setEndInfo] = useState(null);
  const scorePop = useRef(new Animated.Value(0)).current;
  const starPop = useRef(new Animated.Value(0)).current;
  const laneFlash = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  const laneBad = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  const themeOp = useRef(THEMES.map((_, i) => new Animated.Value(i === 0 ? 1 : 0))).current;

  useEffect(() => {
    let alive = true;
    if (songId !== null) loadBest(songId).then((b) => alive && setBestRec(b));
    return () => {
      alive = false;
    };
  }, [songId]);

  const fadeTheme = (k) => {
    if (themeRef.current === k) return;
    themeRef.current = k;
    themeOp.forEach((v, i) => Animated.timing(v, { toValue: i === k ? 1 : 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start());
  };

  // a fresh run: tiles in place, waiting for the first tap (the song waits too)
  const resetRun = () => {
    stRef.current = new Int8Array(tiles ? tiles.length : 0);
    stats.current = { score: 0, combo: 0, maxCombo: 0, perfect: 0, great: 0 };
    missPtr.current = 0;
    holds.current = {};
    reachedRef.current = 0;
    doneAt.current = 0;
    awaiting.current = false;
    frozenT.current = startT;
    rangeRef.current = { a: -1, b: -1 };
    setReached(0);
    setEndInfo(null);
    setBadges([]);
    setHud({ score: 0, combo: 0, judge: null, jid: 0 });
    fadeTheme(0);
    setModeBoth(tiles && tiles.length ? 'wait' : 'load');
    tick();
  };
  const tilesKey = built ? built.tiles.length + ':' + step + ':' + levelId + ':' + songId : 'none';
  useEffect(() => {
    resetRun();
    if (tiles && tiles.length && playingRef.current && onTogglePlay) onTogglePlay(); // the game starts the song itself
  }, [tilesKey]);

  const flashLane = (arr, lane) => {
    arr[lane].setValue(1);
    Animated.timing(arr[lane], { toValue: 0, duration: 240, useNativeDriver: true }).start();
  };

  const bestScoreNow = () => (bestRec ? bestRec.score : 0);

  const finish = (kind, lane) => {
    if (modeRef.current !== 'play') return;
    const T = gameTime();
    frozenT.current = T;
    holds.current = {};
    const s = stats.current;
    setModeBoth(kind);
    setEndInfo({ kind: kind, score: s.score, combo: s.maxCombo, stars: reachedRef.current, newBest: s.score > bestScoreNow() });
    if (kind === 'over' && lane >= 0) flashLane(laneBad, lane);
    if (playingRef.current && onTogglePlay) onTogglePlay(); // the song stops with the game
    if (songId !== null && s.score > 0) {
      const rec = { score: s.score, stars: reachedRef.current, level: levelId };
      saveBest(songId, rec);
      setBestRec((old) => (old && old.score >= rec.score ? old : rec));
    }
    tick();
  };

  const addScore = (pts, combo, judge) => {
    const s = stats.current;
    s.score += pts;
    if (combo) {
      s.combo += 1;
      if (s.combo > s.maxCombo) s.maxCombo = s.combo;
    }
    scorePop.setValue(1);
    Animated.timing(scorePop, { toValue: 0, duration: 180, useNativeDriver: true }).start();
    setHud((h) => ({ score: s.score, combo: s.combo, judge: judge || h.judge, jid: judge ? h.jid + 1 : h.jid }));
  };

  const addBadge = (x, y, text) => {
    const id = ++badgeId.current;
    setBadges((b) => b.slice(-4).concat([{ id: id, x: x, y: y, text: text }]));
    setTimeout(() => setBadges((b) => b.filter((q) => q.id !== id)), 900);
  };

  const completeHold = (i, bonus) => {
    const list = tiles;
    const t = list[i];
    stRef.current[i] = 4;
    if (bonus) {
      const pts = t.type === 'slide' ? 5 : t.len >= step * 3 ? 3 : 2;
      addScore(pts, false, null);
      addBadge((t.type === 'slide' ? t.endLane + 0.5 : t.lane + 0.5) * laneW, hitY - 70, '+' + pts);
    }
    tick();
  };

  // ---------- starting ----------
  const startRun = () => {
    if (modeRef.current !== 'wait' || !tiles || !tiles.length) return;
    const n = Date.now();
    const pos = startT + offsetRef.current;
    clock.current = { pos: pos, at: n, running: false };
    awaiting.current = true;
    ignoreUntil.current = n + 1000;
    setModeBoth('play');
    if (onSeek) onSeek(Math.max(0, pos / 1000));
    if (!playingRef.current && onTogglePlay) onTogglePlay();
    setTimeout(() => {
      // the player did not report "playing" yet: carry on anyway
      if (awaiting.current && modeRef.current === 'play') {
        awaiting.current = false;
        clock.current.running = true;
        clock.current.at = Date.now();
      }
    }, 650);
  };

  // ---------- a finger goes down on a lane ----------
  const pressLane = (lane, id) => {
    const m = modeRef.current;
    if (!tiles || !tiles.length) return;
    flashLane(laneFlash, lane);
    if (m === 'wait') {
      const first = tiles[0];
      const covers = first.lane === lane || (tiles[1] && tiles[1].jt === first.jt && tiles[1].lane === lane);
      if (!covers) return;
      // the first tile counts as hit and starts everything
      stRef.current[0] = 1;
      if (tiles[1] && tiles[1].jt === first.jt) stRef.current[1] = 1;
      startRun();
      addScore(1, true, 'perfect');
      if (first.type !== 'tap') {
        stRef.current[0] = 3;
        holds.current[id] = 0;
      }
      tick();
      return;
    }
    if (m !== 'play') return;
    const T = gameTime();
    const st = stRef.current;
    let hit = -1;
    let bestErr = 1e9;
    for (let i = Math.max(0, lowerBound(tiles, T - lateMs - step - 80)); i < tiles.length; i++) {
      const t = tiles[i];
      if (t.s > T + earlyMs + step) break;
      if (st[i] !== 0) continue;
      let laneOk = t.lane === lane;
      if (!laneOk && t.type === 'slide') {
        const f = Math.max(0, Math.min(1, (T - t.s) / Math.max(1, t.e - t.s)));
        laneOk = Math.abs(t.lane + (t.endLane - t.lane) * f - lane) < 0.9;
      }
      if (!laneOk) continue;
      const dt = T - t.jt;
      if (dt < -earlyMs || dt > lateMs) continue;
      if (Math.abs(dt) < bestErr) {
        bestErr = Math.abs(dt);
        hit = i;
      }
    }
    if (hit < 0) {
      finish('over', lane); // a tap where no tile is
      return;
    }
    const t = tiles[hit];
    const perfect = bestErr <= perfectMs;
    const s = stats.current;
    if (perfect) s.perfect += 1;
    else s.great += 1;
    if (t.type === 'tap') {
      st[hit] = perfect ? 1 : 2;
      addScore(perfect ? 2 : 1, true, perfect ? 'perfect' : 'great');
    } else {
      st[hit] = 3;
      holds.current[id] = hit;
      addScore(1, true, perfect ? 'perfect' : 'great');
    }
    tick();
  };

  const releaseTouch = (id) => {
    const i = holds.current[id];
    if (i === undefined) return;
    delete holds.current[id];
    if (stRef.current[i] === 3) {
      const t = tiles[i];
      completeHold(i, gameTime() >= t.e - Math.max(140, (t.e - t.s) * 0.08));
    }
  };

  // ---------- the frame loop ----------
  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;
  const geo = useRef({});
  geo.current = { ppm: ppm, hitY: hitY, H: H, lateMs: lateMs, maxLen: maxLen, step: step, themes: built ? built.themes : null, startT: startT };
  const frameRef = useRef(null);
  frameRef.current = () => {
    const list = tilesRef.current;
    const g = geo.current;
    const T = gameTime();
    clockVal.setValue(T);
    if (!list || !list.length) return;
    const m = modeRef.current;
    const st = stRef.current;
    if (m === 'play') {
      // holds that are held to the very end finish by themselves
      const ids = Object.keys(holds.current);
      for (let q = 0; q < ids.length; q++) {
        const i = holds.current[ids[q]];
        if (list[i] && T >= list[i].e) {
          delete holds.current[ids[q]];
          if (st[i] === 3) completeHold(i, true);
        }
      }
      // tiles that went by without a tap = game over
      while (missPtr.current < list.length && st[missPtr.current] !== 0) missPtr.current += 1;
      for (let i = missPtr.current; i < Math.min(list.length, missPtr.current + 14); i++) {
        if (st[i] === 0 && T - list[i].jt > g.lateMs) {
          st[i] = 5;
          finish('over', list[i].lane);
          break;
        }
      }
      // the colours follow the music
      if (g.themes) {
        let k = 0;
        for (let i = 0; i < g.themes.length; i++) if (g.themes[i].t <= T) k = g.themes[i].k;
        fadeTheme(k);
      }
      // stars and crowns
      const t0 = list[0].jt;
      const t1 = list[list.length - 1].e;
      const prog = Math.max(0, Math.min(1, (T - t0) / Math.max(1, t1 - t0)));
      let r = 0;
      for (let i = 0; i < MILESTONES.length; i++) if (prog >= MILESTONES[i]) r = i + 1;
      if (r !== reachedRef.current && modeRef.current === 'play') {
        reachedRef.current = r;
        setReached(r);
        starPop.setValue(1);
        Animated.timing(starPop, { toValue: 0, duration: 400, useNativeDriver: true }).start();
      }
      // everything was played: level clear
      if (modeRef.current === 'play' && missPtr.current >= list.length && Object.keys(holds.current).length === 0) {
        if (!doneAt.current) doneAt.current = Date.now();
        else if (Date.now() - doneAt.current > 700) {
          reachedRef.current = MILESTONES.length;
          setReached(MILESTONES.length);
          finish('done', -1);
        }
      }
    }
    // which tiles are on the screen
    const a = lowerBound(list, T - (g.H - g.hitY) / g.ppm - g.maxLen - 250);
    const b = lowerBound(list, T + g.hitY / g.ppm + 300);
    if (a !== rangeRef.current.a || b !== rangeRef.current.b) {
      rangeRef.current = { a: a, b: b };
      setRange({ a: a, b: b });
    }
  };
  useEffect(() => {
    let raf = 0;
    let alive = true;
    const loop = () => {
      if (!alive) return;
      if (frameRef.current) frameRef.current();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, []);

  // ---------- touches: every finger on its own (needed for two tiles at the same time) ----------
  const laneWRef = useRef(laneW);
  laneWRef.current = laneW;
  const onTouchStart = (e) => {
    const ts = e.nativeEvent.changedTouches;
    for (let i = 0; i < ts.length; i++) {
      const lane = Math.max(0, Math.min(LANES - 1, Math.floor(ts[i].pageX / laneWRef.current)));
      pressLane(lane, String(ts[i].identifier));
    }
  };
  const onTouchEnd = (e) => {
    const ts = e.nativeEvent.changedTouches;
    for (let i = 0; i < ts.length; i++) releaseTouch(String(ts[i].identifier));
  };

  // ---------- buttons ----------
  const closeNow = () => {
    if (onClose) onClose();
  };
  const playAgain = () => {
    if (playingRef.current && onTogglePlay) onTogglePlay();
    resetRun();
  };
  const resume = () => {
    setPaused(false);
    if (!playingRef.current && onTogglePlay) onTogglePlay();
  };
  const nudge = (d) => {
    if (onOffset) onOffset(Math.max(-300, Math.min(400, (offset || 0) + d)));
  };

  // ---------- drawing ----------
  const slideY = enter.interpolate({ inputRange: [0, 1], outputRange: [win.height, 0] });
  const vis = [];
  if (tiles && mode !== 'load') {
    for (let i = range.a; i < range.b && i < tiles.length; i++) {
      if (i < 0) continue;
      vis.push(<Tile key={tiles[i].id} tile={tiles[i]} st={stRef.current[i] || 0} laneW={laneW} ppm={ppm} hitY={hitY} tapH={tapH} clockVal={clockVal} first={i === 0 && mode === 'wait'} W={W} />);
    }
  }
  const barY = Math.max(insets.top + 22, H * 0.062);
  const barX = W * 0.04;
  const barW = W * 0.92;
  const endT = tiles && tiles.length ? tiles[tiles.length - 1].e : 1;
  const barFill = clockVal.interpolate({ inputRange: [startT, Math.max(startT + 1, endT)], outputRange: [-barW, 0], extrapolate: 'clamp' });
  const iconR = W * 0.036;
  const title = song ? song.title || tr('Unknown') : '';
  const showHud = mode === 'play' || mode === 'over' || mode === 'done';
  const analysing = mode === 'load' && !tiles;
  const noBeats = built && (!tiles || tiles.length === 0);

  return (
    <Animated.View
      onLayout={(e) => {
        const l = e.nativeEvent.layout;
        if (l.width > 0 && (Math.abs(l.width - box.w) > 1 || Math.abs(l.height - box.h) > 1)) setBox({ w: l.width, h: l.height });
      }}
      style={[StyleSheet.absoluteFill, { backgroundColor: '#4FB8FF', transform: [{ translateY: slideY }], zIndex: 60, elevation: 60, overflow: 'hidden' }]}
    >
      {/* the board: three colour layers, one is shown depending on the music */}
      {THEMES.map((c, i) => (
        <Animated.View key={i} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: themeOp[i] }]}>
          <LinearGradient colors={c} start={{ x: 0, y: 0 }} end={{ x: 0.85, y: 1 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ))}
      <Decor w={W} h={H} op={themeOp} />
      {/* a lighter band under the line, the line with its glow, the lane lines */}
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.04)', 'rgba(0,0,0,0.06)']} style={{ position: 'absolute', left: 0, right: 0, top: hitY, bottom: 0 }} />
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} style={{ position: 'absolute', left: 0, right: 0, top: hitY - 14, height: 28 }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: hitY - 0.75, height: 1.5, backgroundColor: 'rgba(255,255,255,0.96)' }} />
      {[1, 2, 3].map((i) => (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: Math.round(i * laneW) - 0.5, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
      ))}

      {/* lane flashes (white when you tap, red on a wrong tap) */}
      {[0, 1, 2, 3].map((l) => (
        <View key={l} pointerEvents="none" style={{ position: 'absolute', left: l * laneW, width: laneW, top: 0, bottom: 0 }}>
          <Animated.View style={{ ...StyleSheet.absoluteFillObject, backgroundColor: '#fff', opacity: laneFlash[l].interpolate({ inputRange: [0, 1], outputRange: [0, 0.16] }) }} />
          <Animated.View style={{ ...StyleSheet.absoluteFillObject, backgroundColor: '#FF2D55', opacity: laneBad[l].interpolate({ inputRange: [0, 1], outputRange: [0, 0.5] }) }} />
        </View>
      ))}

      {/* the falling tiles */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {vis}
      </View>

      {/* all fingers are read here */}
      <View style={StyleSheet.absoluteFill} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} />

      {/* HUD: stars / crowns bar, score, PERFECT, combo */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {showHud || mode === 'wait' ? (
          <View style={{ position: 'absolute', left: barX, width: barW, top: barY - 2, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.55)', overflow: 'hidden' }}>
            <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: barW, backgroundColor: '#FFD23D', transform: [{ translateX: barFill }] }} />
          </View>
        ) : null}
        {showHud || mode === 'wait'
          ? MILESTONES.map((p, i) => {
              const on = reached > i;
              const latest = reached === i + 1;
              return (
                <Animated.View
                  key={i}
                  style={{
                    position: 'absolute',
                    left: barX + barW * p - iconR * 1.2,
                    top: barY - iconR * 1.2,
                    width: iconR * 2.4,
                    height: iconR * 2.4,
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: latest ? [{ scale: starPop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) }] : undefined,
                  }}
                >
                  {i < 3 ? <Ionicons name="star" size={iconR * 2.1} color={on ? GOLD : '#fff'} /> : <MaterialCommunityIcons name="crown" size={iconR * 2.3} color={on ? GOLD : '#fff'} />}
                  {i >= 2 ? <View style={{ position: 'absolute', top: iconR * 2.3, width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.92)' }} /> : null}
                </Animated.View>
              );
            })
          : null}
        {showHud ? (
          <Animated.Text
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: H * 0.145 - W * 0.07,
              textAlign: 'center',
              color: '#fff',
              fontSize: Math.round(W * 0.122),
              fontWeight: '900',
              textShadowColor: 'rgba(0,0,0,0.2)',
              textShadowRadius: 6,
              textShadowOffset: { width: 0, height: 2 },
              transform: [{ scale: scorePop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] }) }],
            }}
          >
            {String(hud.score)}
          </Animated.Text>
        ) : null}
        {showHud && hud.judge ? <Judge key={hud.jid} type={hud.judge} W={W} y={H * 0.208 - W * 0.05} /> : null}
        {showHud && hud.combo >= 2 ? (
          <Text style={{ position: 'absolute', left: W * 0.5 + W * 0.05, width: W * 0.4, top: H * 0.252 - W * 0.04, textAlign: 'center', color: '#fff', fontSize: Math.round(W * 0.056), fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.22)', textShadowRadius: 4 }}>
            {'× ' + hud.combo}
          </Text>
        ) : null}
        {badges.map((b) => (
          <Badge key={b.id} x={b.x} y={b.y} text={b.text} />
        ))}
      </View>

      {/* waiting for the first tap: song name, difficulty, sync */}
      {mode === 'wait' ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, top: H * 0.15, alignItems: 'center' }}>
            <Text numberOfLines={1} style={{ color: '#fff', fontSize: 22, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.25)', textShadowRadius: 5 }}>
              {title}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.95)', fontSize: 14, fontWeight: '700', marginTop: 6, textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.2)', textShadowRadius: 3 }}>
              {tr('Tap the first tile to start')}
            </Text>
            {map && map.source === 'estimate' ? (
              <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 11.5, marginTop: 6, textAlign: 'center' }}>{tr('This file could not be read, so the rhythm is estimated.')}</Text>
            ) : null}
            {bestRec ? <Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '800', marginTop: 6 }}>{tr('Best score on this song') + ': ' + bestRec.score}</Text> : null}
          </View>
          <View style={{ position: 'absolute', left: 14, right: 14, top: hitY + 26, padding: 12, borderRadius: 20, backgroundColor: 'rgba(10,12,22,0.42)' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
              {LEVEL_IDS.map((id) => {
                const on = id === levelId;
                return (
                  <TouchableOpacity key={id} onPress={() => onLevel && onLevel(id)} activeOpacity={0.8} style={{ paddingHorizontal: 16, height: 34, borderRadius: 17, marginHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.18)' }}>
                    <Text style={{ color: on ? '#7A3BFF' : '#fff', fontWeight: '800', fontSize: 13 }}>{tr(id === 'easy' ? 'Easy' : id === 'hard' ? 'Hard' : 'Normal')}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10 }}>
              <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12.5, fontWeight: '700', marginRight: 8 }}>{tr('Sync')}</Text>
              <TouchableOpacity onPress={() => nudge(-20)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="remove" size={18} color="#fff" />
              </TouchableOpacity>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13, width: 78, textAlign: 'center' }}>{(offset || 0) + ' ms'}</Text>
              <TouchableOpacity onPress={() => nudge(20)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="add" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      {/* close (only while nothing is falling) */}
      {mode !== 'play' ? (
        <TouchableOpacity onPress={closeNow} activeOpacity={0.8} style={{ position: 'absolute', left: 10, top: insets.top + 36, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(10,12,22,0.35)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-down" size={26} color="#fff" />
        </TouchableOpacity>
      ) : null}

      {/* listening to the song */}
      {analysing ? (
        <View style={{ ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(60,40,140,0.45)' }}>
          <ListeningBars />
          <Text style={{ color: '#fff', fontSize: 18, fontWeight: '900', marginTop: 16 }}>{tr('Listening to the song…')}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 6, textAlign: 'center', paddingHorizontal: 40 }}>{tr('Your level is made from this song’s own beats.')}</Text>
        </View>
      ) : null}
      {noBeats ? (
        <View style={{ ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(60,40,140,0.55)' }}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800', textAlign: 'center', paddingHorizontal: 40 }}>{tr('No clear beats found in this song.')}</Text>
        </View>
      ) : null}

      {/* paused from outside */}
      {paused && mode === 'play' ? (
        <View style={{ ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10,12,22,0.5)' }}>
          <TouchableOpacity onPress={resume} activeOpacity={0.85} style={{ alignItems: 'center' }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="play" size={44} color="#7A3BFF" style={{ marginLeft: 5 }} />
            </View>
            <Text style={{ color: '#fff', fontWeight: '800', marginTop: 12 }}>{tr('Paused. Tap to continue')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* game over / level clear */}
      {(mode === 'over' || mode === 'done') && endInfo ? (
        <View style={{ ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10,12,22,0.52)' }}>
          <View style={{ width: W * 0.8, paddingVertical: 22, paddingHorizontal: 16, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.32)', alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontSize: Math.round(W * 0.068), fontWeight: '900' }}>{mode === 'done' ? tr('Level clear') : tr('Game over')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
              {MILESTONES.map((p, i) => {
                const on = endInfo.stars > i;
                const c = on ? GOLD : 'rgba(255,255,255,0.28)';
                return (
                  <View key={i} style={{ marginHorizontal: 5 }}>
                    {i < 3 ? <Ionicons name="star" size={W * 0.065} color={c} /> : <MaterialCommunityIcons name="crown" size={W * 0.07} color={c} />}
                  </View>
                );
              })}
            </View>
            <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800', marginTop: 14 }}>{tr('Score') + ': ' + endInfo.score + '   ·   ' + tr('Max combo') + ': ×' + endInfo.combo}</Text>
            {endInfo.newBest ? <Text style={{ color: GOLD, fontSize: 13, fontWeight: '900', marginTop: 6 }}>{tr('New best!')}</Text> : bestRec ? <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '700', marginTop: 6 }}>{tr('Best score on this song') + ': ' + bestRec.score}</Text> : null}
            <TouchableOpacity onPress={playAgain} activeOpacity={0.85} style={{ marginTop: 18, width: '78%' }}>
              <LinearGradient colors={['#FB6CD2', '#4FB8FF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontSize: 16, fontWeight: '900', letterSpacing: 0.5 }}>{tr('Play again').toUpperCase()}</Text>
              </LinearGradient>
            </TouchableOpacity>
            <TouchableOpacity onPress={closeNow} activeOpacity={0.7} style={{ marginTop: 12, paddingVertical: 6 }}>
              <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13.5, fontWeight: '700' }}>{tr('Back to the song')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </Animated.View>
  );
}
