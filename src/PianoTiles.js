// Piano Tiles for the song that is playing. The tiles are made from THIS song's own beats and notes (see beatmap.js), so every
// song has its own level. Tap each white tile when it reaches the line. The song keeps playing normally; there is no "game over",
// just a score, a combo and a grade.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Animated, Easing, Pressable, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { tr } from './i18n';
import { getBeatMap, cancelBeatMap, buildLevel, LEVELS, LEVEL_IDS, LANES } from './beatmap';

let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}
const BEST_KEY = 'mm_tiles_best_v1';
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

const BOARD = '#0D0D14';
const GREEN = '#35D6A4';
const GOLD = '#FFD166';
const RED = '#FF5A6E';
const TILE = '#F4F4FA';

// first index in the sorted tiles with time >= x
function lowerBound(tiles, x) {
  let lo = 0;
  let hi = tiles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tiles[mid].time < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function gradeOf(acc) {
  if (acc >= 95) return 'S';
  if (acc >= 85) return 'A';
  if (acc >= 70) return 'B';
  return 'C';
}

// one falling tile (it only changes look when it is hit or missed; its movement comes from the clock value)
const Tile = React.memo(function Tile({ time, lane, st, laneW, tileH, ppm, hitY, clockVal }) {
  const base = hitY - tileH / 2;
  const ty = clockVal.interpolate({ inputRange: [time - 4000, time + 4000], outputRange: [base - 4000 * ppm, base + 4000 * ppm] });
  const color = st === 0 ? TILE : st === 1 ? GREEN : st === 2 ? GOLD : RED;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: lane * laneW + 3,
        top: 0,
        width: laneW - 6,
        height: tileH,
        borderRadius: 10,
        backgroundColor: color,
        opacity: st === 0 ? 1 : st === 3 ? 0.35 : 0.55,
        transform: [{ translateY: ty }],
      }}
    >
      {st === 0 ? <View style={{ position: 'absolute', left: 8, right: 8, top: 6, height: 3, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.12)' }} /> : null}
    </Animated.View>
  );
});

// "Perfect" / "Good" text that floats up from the line
function Pop({ lane, text, color, laneW, hitY }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 620, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  return (
    <Animated.Text
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: lane * laneW,
        width: laneW,
        top: hitY - 54,
        textAlign: 'center',
        color: color,
        fontSize: 15,
        fontWeight: '900',
        opacity: v.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -34] }) }, { scale: v.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.7, 1.15, 1] }) }],
      }}
    >
      {text}
    </Animated.Text>
  );
}

// bars that dance while the song is being listened to
function ListeningBars({ color }) {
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
    bars.push(<Animated.View key={i} style={{ width: 6, height: 46, borderRadius: 3, marginHorizontal: 3, backgroundColor: color, transform: [{ scaleY: v.interpolate({ inputRange: ins, outputRange: outs }) }] }} />);
  }
  return <View style={{ flexDirection: 'row', alignItems: 'center', height: 50 }}>{bars}</View>;
}

export default function PianoTiles({ song, playing, currentTime, duration, level, onLevel, offset, onOffset, onSeek, onTogglePlay, onClose }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // ---------- slide in ----------
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, stiffness: 260, damping: 28, mass: 1, useNativeDriver: true }).start();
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
  const cfg = LEVELS[levelId];
  const built = useMemo(() => (map ? buildLevel(map, levelId, songId) : null), [map, levelId, songId]);
  const tiles = built ? built.tiles : null;

  // ---------- board size ----------
  const headerH = insets.top + 106;
  const boardH = Math.max(240, height - headerH - insets.bottom - 8);
  const laneW = width / LANES;
  const hitY = boardH * 0.76;
  const tileH = Math.min(boardH * 0.17, 130);
  const ppm = hitY / cfg.travel; // pixels per millisecond: a tile appears at the top and reaches the line after `travel` ms

  // ---------- the song's clock (the player reports its position twice a second, in between we count ourselves) ----------
  const clock = useRef({ pos: 0, at: Date.now(), playing: false });
  useEffect(() => {
    const n = Date.now();
    const c = clock.current;
    const sample = (currentTime || 0) * 1000;
    if (c.playing && playing) {
      const pred = c.pos + (n - c.at);
      const err = sample - pred;
      c.pos = Math.abs(err) > 300 ? sample : pred + err * 0.4;
    } else {
      c.pos = sample;
    }
    c.at = n;
    c.playing = !!playing;
  }, [currentTime, playing]);
  const offsetRef = useRef(offset || 0);
  offsetRef.current = offset || 0;
  const gameTime = () => {
    const c = clock.current;
    return (c.playing ? c.pos + (Date.now() - c.at) : c.pos) - offsetRef.current;
  };

  // ---------- run state (refs, so the 60 frames a second never re-render the screen) ----------
  const clockVal = useRef(new Animated.Value(0)).current;
  const stRef = useRef(new Int8Array(0)); // 0 waiting, 1 perfect, 2 good, 3 missed
  const stats = useRef({ score: 0, combo: 0, best: 0, perfect: 0, good: 0, miss: 0, wrong: 0 });
  const missPtr = useRef(0);
  const lastT = useRef(0);
  const [range, setRange] = useState({ a: 0, b: 0 });
  const rangeRef = useRef({ a: 0, b: 0 });
  const [ui, setUi] = useState({ score: 0, combo: 0, acc: 100 });
  const [pops, setPops] = useState([]);
  const [tilesTick, setTilesTick] = useState(0); // changes when a tile in view changes look
  const [finished, setFinished] = useState(false);
  const finishedRef = useRef(false);
  const [bestRec, setBestRec] = useState(null);
  const flashOk = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  const flashBad = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  const popId = useRef(0);

  useEffect(() => {
    let alive = true;
    if (songId !== null) loadBest(songId).then((b) => alive && setBestRec(b));
    return () => {
      alive = false;
    };
  }, [songId]);

  const pushUi = () => {
    const s = stats.current;
    const passed = s.perfect + s.good + s.miss;
    const acc = passed > 0 ? Math.round(((s.perfect + s.good * 0.6) / passed) * 100) : 100;
    setUi({ score: s.score, combo: s.combo, acc: acc });
  };

  // a new level (another song or difficulty): start fresh
  useEffect(() => {
    stRef.current = new Int8Array(tiles ? tiles.length : 0);
    stats.current = { score: 0, combo: 0, best: 0, perfect: 0, good: 0, miss: 0, wrong: 0 };
    missPtr.current = 0;
    finishedRef.current = false;
    setFinished(false);
    setPops([]);
    rangeRef.current = { a: 0, b: 0 };
    setRange({ a: 0, b: 0 });
    setUi({ score: 0, combo: 0, acc: 100 });
    lastT.current = gameTime();
    if (tiles) missPtr.current = lowerBound(tiles, gameTime() - cfg.gw);
  }, [tiles]);

  const addPop = (lane, text, color) => {
    const id = ++popId.current;
    setPops((p) => p.slice(-5).concat([{ id: id, lane: lane, text: text, color: color }]));
    setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 700);
  };
  const flash = (arr, lane) => {
    arr[lane].setValue(1);
    Animated.timing(arr[lane], { toValue: 0, duration: 260, useNativeDriver: true }).start();
  };

  // ---------- the frame loop ----------
  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const endMsRef = useRef(0);
  endMsRef.current = (duration || (map ? map.durationMs / 1000 : 0)) * 1000;

  useEffect(() => {
    let raf = 0;
    let alive = true;
    const frame = () => {
      if (!alive) return;
      const list = tilesRef.current;
      const c = cfgRef.current;
      const T = gameTime();
      clockVal.setValue(T);
      if (list && list.length) {
        const st = stRef.current;
        const jump = T - lastT.current;
        if (jump < -250 || jump > 1500) {
          // the song was moved: nothing is counted as missed, tiles ahead can be played again
          const p = lowerBound(list, T - c.gw);
          if (jump < 0) for (let j = p; j < st.length; j++) st[j] = 0;
          missPtr.current = p;
          finishedRef.current = false;
          setFinished(false);
        }
        lastT.current = T;
        let i = missPtr.current;
        let missed = false;
        while (i < list.length && T - list[i].time > c.gw) {
          if (st[i] === 0) {
            st[i] = 3;
            stats.current.miss += 1;
            stats.current.combo = 0;
            missed = true;
          }
          i += 1;
        }
        missPtr.current = i;
        if (missed) {
          pushUi();
          setTilesTick((n) => n + 1);
        }
        const a = lowerBound(list, T - 700);
        const b = lowerBound(list, T + c.travel + 300);
        if (a !== rangeRef.current.a || b !== rangeRef.current.b) {
          rangeRef.current = { a: a, b: b };
          setRange({ a: a, b: b });
        }
        // the last tile is done: show the result (the song just keeps playing behind it)
        if (!finishedRef.current && i >= list.length) {
          finishedRef.current = true;
          setFinished(true);
          const s = stats.current;
          const passed = s.perfect + s.good + s.miss;
          const acc = passed > 0 ? Math.round(((s.perfect + s.good * 0.6) / passed) * 100) : 0;
          if (passed >= 10 && songId !== null) {
            const rec = { score: s.score, acc: acc, level: c.id };
            saveBest(songId, rec);
            setBestRec((old) => (old && old.score >= rec.score ? old : rec));
          }
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [songId]);

  // ---------- a finger on a lane ----------
  const onTap = (lane) => {
    const list = tilesRef.current;
    if (!list || !list.length) return;
    const c = cfgRef.current;
    const T = gameTime();
    const st = stRef.current;
    let hit = -1;
    let bestErr = 1e9;
    for (let i = lowerBound(list, T - c.gw - 20); i < list.length; i++) {
      const tl = list[i];
      if (tl.time - T > c.gw) break;
      if (tl.lane !== lane || st[i] !== 0) continue;
      const err = Math.abs(tl.time - T);
      if (err < bestErr) {
        bestErr = err;
        hit = i;
      }
    }
    const s = stats.current;
    if (hit < 0) {
      s.wrong += 1;
      s.combo = 0;
      flash(flashBad, lane);
      pushUi();
      return;
    }
    const perfect = bestErr <= c.pw;
    st[hit] = perfect ? 1 : 2;
    if (perfect) s.perfect += 1;
    else s.good += 1;
    s.combo += 1;
    if (s.combo > s.best) s.best = s.combo;
    s.score += (perfect ? 300 : 150) + Math.min(s.combo, 40) * 5;
    flash(flashOk, lane);
    addPop(lane, perfect ? tr('Perfect') : tr('Good'), perfect ? GREEN : GOLD);
    pushUi();
    setTilesTick((n) => n + 1);
  };

  // ---------- close: remember the score of a song that was played for a while ----------
  const closeRef = useRef(null);
  closeRef.current = () => {
    const s = stats.current;
    const passed = s.perfect + s.good + s.miss;
    if (passed >= 20 && songId !== null && !finishedRef.current) {
      const acc = Math.round(((s.perfect + s.good * 0.6) / passed) * 100);
      saveBest(songId, { score: s.score, acc: acc, level: cfgRef.current.id });
    }
    if (onClose) onClose();
  };
  useEffect(
    () => () => {
      const s = stats.current;
      const passed = s.perfect + s.good + s.miss;
      if (passed >= 20 && songId !== null && !finishedRef.current) {
        saveBest(songId, { score: s.score, acc: Math.round(((s.perfect + s.good * 0.6) / passed) * 100), level: cfgRef.current.id });
      }
    },
    [songId]
  );

  const playAgain = () => {
    if (!tiles) return;
    stRef.current = new Int8Array(tiles.length);
    stats.current = { score: 0, combo: 0, best: 0, perfect: 0, good: 0, miss: 0, wrong: 0 };
    finishedRef.current = false;
    setFinished(false);
    setUi({ score: 0, combo: 0, acc: 100 });
    if (onSeek) onSeek(0);
    if (!playing && onTogglePlay) onTogglePlay();
  };

  // ---------- drawing ----------
  const slideY = enter.interpolate({ inputRange: [0, 1], outputRange: [height, 0] });
  const visTiles = [];
  if (tiles) {
    for (let i = range.a; i < range.b && i < tiles.length; i++) {
      const tl = tiles[i];
      visTiles.push(<Tile key={i} time={tl.time} lane={tl.lane} st={stRef.current[i] || 0} laneW={laneW} tileH={tileH} ppm={ppm} hitY={hitY} clockVal={clockVal} />);
    }
  }
  const s = stats.current;
  const total = s.perfect + s.good + s.miss;
  const acc = total > 0 ? Math.round(((s.perfect + s.good * 0.6) / total) * 100) : 0;
  const grade = gradeOf(acc);
  const progress = clockVal.interpolate({ inputRange: [0, Math.max(1, endMsRef.current)], outputRange: [0, width], extrapolate: 'clamp' });
  const title = song ? song.title || tr('Unknown') : '';

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: BOARD, transform: [{ translateY: slideY }], zIndex: 60, elevation: 60 }]}>
      {/* header */}
      <View style={{ paddingTop: insets.top + 8, height: headerH, paddingHorizontal: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 44 }}>
          <TouchableOpacity onPress={() => closeRef.current && closeRef.current()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
            <Ionicons name="chevron-down" size={30} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 6 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '900' }}>{tr('Piano Tiles')}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 1 }} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <View style={{ width: 44 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
          {LEVEL_IDS.map((id) => {
            const on = id === levelId;
            return (
              <TouchableOpacity
                key={id}
                activeOpacity={0.8}
                onPress={() => onLevel && onLevel(id)}
                style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, marginRight: 8, backgroundColor: on ? '#FFFFFF' : 'rgba(255,255,255,0.1)' }}
              >
                <Text style={{ color: on ? '#0D0D14' : '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>{tr(id === 'easy' ? 'Easy' : id === 'hard' ? 'Hard' : 'Normal')}</Text>
              </TouchableOpacity>
            );
          })}
          <View style={{ flex: 1 }} />
          {/* if the tiles come a little early / late (for example with a Bluetooth speaker) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 16 }}>
            <TouchableOpacity onPress={() => onOffset && onOffset(Math.max(-300, (offset || 0) - 20))} style={{ paddingHorizontal: 10, paddingVertical: 7 }} hitSlop={{ top: 4, bottom: 4, left: 4, right: 0 }}>
              <Ionicons name="remove" size={16} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800', minWidth: 52, textAlign: 'center' }}>{tr('Sync') + ' ' + ((offset || 0) > 0 ? '+' : '') + (offset || 0)}</Text>
            <TouchableOpacity onPress={() => onOffset && onOffset(Math.min(400, (offset || 0) + 20))} style={{ paddingHorizontal: 10, paddingVertical: 7 }} hitSlop={{ top: 4, bottom: 4, left: 0, right: 4 }}>
              <Ionicons name="add" size={16} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.1)' }}>
          <Animated.View style={{ width: progress, height: 3, backgroundColor: '#FFFFFF' }} />
        </View>
      </View>

      {/* board */}
      <View style={{ height: boardH, overflow: 'hidden' }}>
        {/* lanes */}
        {[0, 1, 2, 3].map((l) => (
          <View key={l} pointerEvents="none" style={{ position: 'absolute', left: l * laneW, top: 0, bottom: 0, width: laneW, borderLeftWidth: l === 0 ? 0 : StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' }}>
            <Animated.View style={{ position: 'absolute', left: 0, right: 0, top: hitY - tileH, height: tileH * 1.6, backgroundColor: GREEN, opacity: flashOk[l].interpolate({ inputRange: [0, 1], outputRange: [0, 0.22] }) }} />
            <Animated.View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: RED, opacity: flashBad[l].interpolate({ inputRange: [0, 1], outputRange: [0, 0.22] }) }} />
          </View>
        ))}
        {/* the line where a tile has to be tapped */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: hitY - 1.5, height: 3, backgroundColor: 'rgba(255,255,255,0.55)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: hitY, bottom: 0, backgroundColor: 'rgba(255,255,255,0.04)' }} />

        {/* tiles */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {visTiles}
        </View>
        {pops.map((p) => (
          <Pop key={p.id} lane={p.lane} text={p.text} color={p.color} laneW={laneW} hitY={hitY} />
        ))}

        {/* touch lanes */}
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          {[0, 1, 2, 3].map((l) => (
            <Pressable key={l} style={{ flex: 1 }} onPressIn={() => onTap(l)} />
          ))}
        </View>

        {/* score and combo */}
        <View pointerEvents="none" style={{ position: 'absolute', top: 10, left: 0, right: 0, alignItems: 'center' }}>
          <Text style={{ color: '#FFFFFF', fontSize: 34, fontWeight: '900' }}>{String(ui.score)}</Text>
          <Text style={{ color: ui.combo >= 5 ? GOLD : 'rgba(255,255,255,0.55)', fontSize: 14, fontWeight: '800', marginTop: -2 }}>
            {ui.combo >= 2 ? 'x' + ui.combo + '  ' + tr('combo') : total > 0 ? ui.acc + '%' : ''}
          </Text>
        </View>

        {/* listening to the song */}
        {!map ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: BOARD }}>
            <ListeningBars color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '800', marginTop: 18 }}>{tr('Listening to the song…')}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, marginTop: 6, textAlign: 'center', paddingHorizontal: 40 }}>{tr('Your level is made from this song’s own beats.')}</Text>
          </View>
        ) : null}

        {map && map.source === 'estimate' ? (
          <View pointerEvents="none" style={{ position: 'absolute', bottom: 10, left: 0, right: 0, alignItems: 'center' }}>
            <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11.5, backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' }}>
              {tr('This file could not be read, so the rhythm is estimated.')}
            </Text>
          </View>
        ) : null}

        {map && tiles && tiles.length === 0 ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: boardH * 0.3, alignItems: 'center' }}>
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center', paddingHorizontal: 40 }}>{tr('No clear beats found in this song.')}</Text>
          </View>
        ) : null}

        {map && !playing && !finished ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: boardH * 0.38, alignItems: 'center' }}>
            <TouchableOpacity onPress={onTogglePlay} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 26, paddingHorizontal: 22, paddingVertical: 12 }}>
              <Ionicons name="play" size={18} color={BOARD} style={{ marginRight: 8 }} />
              <Text style={{ color: BOARD, fontSize: 15, fontWeight: '900' }}>{tr('Paused. Tap to continue')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* result */}
        {finished ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(13,13,20,0.92)' }}>
            <Text style={{ color: '#FFFFFF', fontSize: 84, fontWeight: '900' }}>{grade}</Text>
            <Text style={{ color: '#FFFFFF', fontSize: 28, fontWeight: '900', marginTop: 2 }}>{String(s.score)}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, marginTop: 6 }}>{tr('Accuracy') + ' ' + acc + '%   ·   ' + tr('Best combo') + ' ' + s.best}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13, marginTop: 4 }}>{tr('Perfect') + ' ' + s.perfect + '   ' + tr('Good') + ' ' + s.good + '   ' + tr('Missed') + ' ' + s.miss}</Text>
            {bestRec ? <Text style={{ color: GOLD, fontSize: 13, fontWeight: '800', marginTop: 10 }}>{tr('Best score on this song') + ': ' + bestRec.score}</Text> : null}
            <TouchableOpacity onPress={playAgain} activeOpacity={0.85} style={{ marginTop: 22, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 26, paddingHorizontal: 26, paddingVertical: 12 }}>
              <Ionicons name="refresh" size={18} color={BOARD} style={{ marginRight: 8 }} />
              <Text style={{ color: BOARD, fontSize: 15, fontWeight: '900' }}>{tr('Play again')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setFinished(false)} activeOpacity={0.7} style={{ marginTop: 14, padding: 8 }}>
              <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '700' }}>{tr('Back to the song')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
}
