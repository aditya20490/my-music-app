// First-time welcome tour. Shown ONCE, right after the "Getting your music ready" screen is gone, before the home screen.
// Nine small pages, each with something to touch (a slider, a card to swipe, a dot to drag ...) that shows why owning your
// music beats renting it. Swipe or tap the arrow to move on; "Skip" is always in the top corner.
// Everything is drawn with plain React Native views and icons (no pictures, no web view), so it works offline and in every theme.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Animated,
  Easing,
  PanResponder,
  TouchableOpacity,
  StyleSheet,
  Vibration,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';

let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}
const DONE_KEY = 'mm_onboard_done_v1';

// true = the tour was already shown (or storage is missing, then it is never shown)
export async function isOnboardingDone() {
  if (!AS) return true;
  try {
    return (await AS.getItem(DONE_KEY)) === '1';
  } catch (e) {
    return true;
  }
}
export async function markOnboardingDone() {
  try {
    if (AS) await AS.setItem(DONE_KEY, '1');
  } catch (e) {}
}

// ---------- small helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function tick(ms) {
  try {
    Vibration.vibrate(ms || 8);
  } catch (e) {}
}
// a number that goes 0 -> 1 again and again while the page is the one on screen
function useLoop(active, duration) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      v.stopAnimation();
      return undefined;
    }
    v.setValue(0);
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: duration, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [active, duration, v]);
  return v;
}
// steady pseudo-random 0..1 (same every time, so the shapes never jump)
const wob = (i, seed) => 0.5 + 0.5 * Math.sin(i * 1.7 + seed) * Math.cos(i * 0.61 + seed * 0.7);

// A drag area that reports 0..1 (left to right). Touching it also tells the pager not to swipe the page.
function DragArea({ width, height, lock, onChange, onStart, children, style }) {
  const ref = useRef({});
  ref.current = { width, lock, onChange, onStart };
  const startX = useRef(0);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const r = ref.current;
        r.lock.current = true;
        startX.current = e.nativeEvent.locationX;
        if (r.onStart) r.onStart();
        r.onChange(clamp(startX.current / r.width, 0, 1));
      },
      onPanResponderMove: (e, g) => {
        const r = ref.current;
        r.onChange(clamp((startX.current + g.dx) / r.width, 0, 1));
      },
      onPanResponderRelease: () => {
        ref.current.lock.current = false;
      },
      onPanResponderTerminate: () => {
        ref.current.lock.current = false;
      },
    })
  ).current;
  return (
    <View style={[{ width, height }, style]} {...pan.panHandlers}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {children}
      </View>
    </View>
  );
}

// A generated "cover" (no real artwork is used anywhere here)
function CoverArt({ size, c1, c2, icon, radius }) {
  return (
    <LinearGradient
      colors={[c1, c2]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: radius === undefined ? size * 0.12 : radius, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
    >
      <Ionicons name={icon} size={size * 0.46} color="rgba(255,255,255,0.92)" />
      <View style={{ position: 'absolute', top: -size * 0.3, left: -size * 0.1, width: size * 0.9, height: size * 0.6, borderRadius: size * 0.3, backgroundColor: 'rgba(255,255,255,0.12)', transform: [{ rotate: '-20deg' }] }} />
    </LinearGradient>
  );
}

// ---------- 1. Rent it or own it ----------
const RENT_SONGS = [
  { n: 'Midnight Drive', c: '#6D5DFB', gone: 0.25 },
  { n: 'Golden Hour', c: '#FF9A3C', gone: 0.55 },
  { n: 'Paper Planes', c: '#34D17A', gone: 0.8 },
];
function RentOwnToy({ active, lock, sw, sh }) {
  const { t } = useTheme();
  const [v, setV] = useState(0);
  const touched = useRef(false);
  useEffect(() => {
    if (!active) return undefined;
    let n = 0;
    const id = setInterval(() => {
      if (touched.current) {
        clearInterval(id);
        return;
      }
      n += 1;
      const p = (n % 160) / 160;
      setV(p < 0.5 ? p * 2 : 2 - p * 2);
    }, 50);
    return () => clearInterval(id);
  }, [active]);
  const months = Math.round(v * 60);
  const colW = (sw - 12) / 2;
  const row = (s, own) => {
    const gone = !own && v > s.gone;
    return (
      <View key={s.n} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, opacity: gone ? 0.45 : 1 }}>
        <View style={{ width: 26, height: 26, borderRadius: 6, backgroundColor: gone ? t.track : s.c, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={gone ? 'lock-closed' : 'musical-note'} size={13} color="#fff" />
        </View>
        <Text numberOfLines={1} style={{ flex: 1, marginLeft: 8, color: t.text, fontSize: 12, fontWeight: '700', textDecorationLine: gone ? 'line-through' : 'none' }}>
          {gone ? 'Not available' : s.n}
        </Text>
        {own ? <Ionicons name="checkmark-circle" size={15} color={t.accent} /> : null}
      </View>
    );
  };
  const card = (own) => (
    <View style={{ width: colW, borderRadius: 20, padding: 14, backgroundColor: t.card, borderWidth: own ? 1.5 : 0, borderColor: t.accent }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ionicons name={own ? 'folder-open' : 'cloud-outline'} size={16} color={own ? t.accent : t.muted} />
        <Text style={{ color: own ? t.text : t.muted, fontSize: 12, fontWeight: '800', marginLeft: 6 }}>{own ? 'Music Plus' : 'Streaming'}</Text>
      </View>
      <Text style={{ color: t.text, fontSize: 30, fontWeight: '900', marginTop: 8 }}>{own ? '0' : months}</Text>
      <Text style={{ color: t.muted, fontSize: 12, marginTop: -2 }}>{own ? 'fees, ever' : months === 1 ? 'month of fees' : 'months of fees'}</Text>
      <View style={{ height: 20, marginTop: 6, justifyContent: 'center' }}>
        {!own && v > 0.08 ? (
          <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', backgroundColor: t.track, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 }}>
            <Ionicons name="megaphone" size={11} color={t.muted} />
            <Text style={{ color: t.muted, fontSize: 10, fontWeight: '800', marginLeft: 4 }}>{'Ad  ·  0:' + (months % 2 ? '05' : '04')}</Text>
          </View>
        ) : own ? (
          <Text style={{ color: t.muted, fontSize: 11, fontWeight: '700' }}>No ads. No limits.</Text>
        ) : null}
      </View>
      {(sh < 280 ? RENT_SONGS.slice(0, 2) : RENT_SONGS).map((s) => row(s, own))}
    </View>
  );
  return (
    <View style={{ width: sw, height: sh, justifyContent: 'center' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {card(false)}
        {card(true)}
      </View>
      <DragArea
        width={sw}
        height={52}
        lock={lock}
        onStart={() => {
          touched.current = true;
        }}
        onChange={setV}
        style={{ marginTop: 10 }}
      >
        <View style={{ position: 'absolute', left: 0, right: 0, top: 24, height: 4, borderRadius: 2, backgroundColor: t.track }} />
        <View style={{ position: 'absolute', left: 0, top: 24, height: 4, borderRadius: 2, backgroundColor: t.accent, width: v * sw }} />
        <View
          style={{
            position: 'absolute',
            top: 12,
            left: clamp(v * sw - 14, 0, sw - 28),
            width: 28,
            height: 28,
            borderRadius: 14,
            backgroundColor: t.accent,
            alignItems: 'center',
            justifyContent: 'center',
            elevation: 5,
          }}
        >
          <Ionicons name="time" size={16} color={t.onAccent} />
        </View>
      </DragArea>
    </View>
  );
}

// ---------- 2. Your file vs squeezed ----------
const Q_BARS = 34;
function QualityToy({ active, lock, sw, sh }) {
  const { t } = useTheme();
  const [v, setV] = useState(0.5);
  const touched = useRef(false);
  useEffect(() => {
    if (!active) return undefined;
    let n = 0;
    const id = setInterval(() => {
      if (touched.current) {
        clearInterval(id);
        return;
      }
      n += 1;
      const p = (n % 200) / 200;
      setV(0.15 + 0.7 * (p < 0.5 ? p * 2 : 2 - p * 2));
    }, 50);
    return () => clearInterval(id);
  }, [active]);
  const maxH = sh * 0.56;
  const gap = 3;
  const bw = (sw - gap * (Q_BARS - 1)) / Q_BARS;
  const bars = [];
  for (let i = 0; i < Q_BARS; i++) {
    const full = 0.22 + 0.78 * wob(i, 2.1);
    const crushed = Math.min(0.5, Math.max(0.2, Math.round(full * 3) / 3));
    const own = (i + 0.5) / Q_BARS < v;
    bars.push(
      <View
        key={i}
        style={{ width: bw, height: maxH * (own ? full : crushed), borderRadius: bw / 2, backgroundColor: own ? t.accent : t.muted, opacity: own ? 1 : 0.45, marginRight: i === Q_BARS - 1 ? 0 : gap }}
      />
    );
  }
  return (
    <DragArea
      width={sw}
      height={sh}
      lock={lock}
      onStart={() => {
        touched.current = true;
      }}
      onChange={setV}
    >
      <View style={{ position: 'absolute', top: 6, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="diamond" size={13} color={t.accent} />
          <Text style={{ color: t.text, fontSize: 12, fontWeight: '800', marginLeft: 5 }}>Your file</Text>
        </View>
        <Text style={{ color: t.muted, fontSize: 12, fontWeight: '800' }}>Squeezed to save data</Text>
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, top: sh * 0.5 - maxH / 2, height: maxH, flexDirection: 'row', alignItems: 'center' }}>{bars}</View>
      <View style={{ position: 'absolute', top: sh * 0.5 - maxH / 2 - 10, height: maxH + 20, left: v * sw - 1, width: 2, backgroundColor: t.accent }} />
      <View
        style={{
          position: 'absolute',
          top: sh * 0.5 - 17,
          left: clamp(v * sw - 17, 0, sw - 34),
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor: t.accent,
          alignItems: 'center',
          justifyContent: 'center',
          elevation: 6,
        }}
      >
        <Ionicons name="swap-horizontal" size={18} color={t.onAccent} />
      </View>
      <Text style={{ position: 'absolute', bottom: 8, left: 0, right: 0, textAlign: 'center', color: t.muted, fontSize: 13 }}>
        {v > 0.5 ? 'Every detail, exactly as the artist made it.' : 'Fine detail gets shaved off. You can hear the difference.'}
      </Text>
    </DragArea>
  );
}

// ---------- 3. Covers ----------
const COVERS = [
  { c1: '#6D5DFB', c2: '#B07CFF', icon: 'moon' },
  { c1: '#FF4D5E', c2: '#FF9A3C', icon: 'flame' },
  { c1: '#0F9D58', c2: '#7BE0A5', icon: 'leaf' },
  { c1: '#1E3A8A', c2: '#4C9AFF', icon: 'water' },
  { c1: '#FF6EB4', c2: '#FFB466', icon: 'planet' },
];
function CoversToy({ active, lock, sw, sh }) {
  const { t } = useTheme();
  const cs = Math.round(Math.min(sw * 0.6, sh * 0.78, 240));
  const [order, setOrder] = useState([0, 1, 2, 3, 4]);
  const [swapped, setSwapped] = useState(false); // the one render right after the cards were re-ordered: everything shows its resting look
  const pan = useRef(new Animated.ValueXY()).current;
  const flying = useRef(false);
  const swSize = useRef(sw);
  swSize.current = sw;

  function fling(dir) {
    if (flying.current) return;
    flying.current = true;
    tick();
    Animated.timing(pan.x, { toValue: dir * swSize.current * 1.05, duration: 230, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => {
      setSwapped(true);
      setOrder((o) => o.slice(1).concat(o[0]));
    });
  }
  useEffect(() => {
    // a new card is on top: put the moving card back in the middle
    pan.setValue({ x: 0, y: 0 });
    flying.current = false;
    setSwapped(false);
  }, [order, pan]);

  // one little hint swipe when the page appears
  useEffect(() => {
    if (!active) return undefined;
    const id = setTimeout(() => {
      if (!flying.current) {
        Animated.sequence([
          Animated.timing(pan.x, { toValue: 46, duration: 360, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(pan.x, { toValue: 0, friction: 6, tension: 120, useNativeDriver: true }),
        ]).start();
      }
    }, 900);
    return () => clearTimeout(id);
  }, [active, pan]);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        lock.current = true;
        pan.stopAnimation();
      },
      onPanResponderMove: (e, g) => {
        if (!flying.current) pan.setValue({ x: g.dx, y: g.dy * 0.25 });
      },
      onPanResponderRelease: (e, g) => {
        lock.current = false;
        if (flying.current) return;
        const tap = Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6;
        if (tap) fling(1);
        else if (Math.abs(g.dx) > swSize.current * 0.2 || Math.abs(g.vx) > 0.8) fling(g.dx >= 0 ? 1 : -1);
        else Animated.spring(pan, { toValue: { x: 0, y: 0 }, friction: 6, tension: 140, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => {
        lock.current = false;
        Animated.spring(pan, { toValue: { x: 0, y: 0 }, friction: 6, tension: 140, useNativeDriver: true }).start();
      },
    })
  ).current;

  const stack = order.slice(0, 3);
  const mid = swSize.current * 0.6;
  return (
    <View style={{ width: sw, height: sh, alignItems: 'center', justifyContent: 'center' }} {...responder.panHandlers}>
      <View style={{ width: cs, height: cs }} pointerEvents="none">
        {stack
          .map((ci, d) => ({ ci, d }))
          .reverse()
          .map(({ ci, d }) => {
            const c = COVERS[ci];
            let style;
            if (swapped) {
              style = {
                transform: [{ translateY: 16 * d }, { scale: 1 - 0.07 * d }, { rotate: (d === 0 ? 0 : d === 1 ? 5 : -5) + 'deg' }],
              };
            } else if (d === 0) {
              style = {
                transform: [
                  { translateX: pan.x },
                  { translateY: pan.y },
                  { rotate: pan.x.interpolate({ inputRange: [-sw, sw], outputRange: ['-16deg', '16deg'] }) },
                ],
              };
            } else {
              const sc = 1 - 0.07 * d;
              const ty = 16 * d;
              style = {
                transform: [
                  { translateY: pan.x.interpolate({ inputRange: [-mid, 0, mid], outputRange: d === 1 ? [0, ty, 0] : [ty, 2 * ty, ty], extrapolate: 'clamp' }) },
                  { scale: pan.x.interpolate({ inputRange: [-mid, 0, mid], outputRange: d === 1 ? [1, sc, 1] : [sc + 0.07, sc, sc + 0.07], extrapolate: 'clamp' }) },
                  { rotate: pan.x.interpolate({ inputRange: [-mid, 0, mid], outputRange: d === 1 ? ['0deg', '5deg', '0deg'] : ['5deg', '-5deg', '5deg'], extrapolate: 'clamp' }) },
                ],
              };
            }
            return (
              <Animated.View key={ci} style={[{ position: 'absolute', left: 0, top: 0, elevation: 8 - d }, style]}>
                <CoverArt size={cs} c1={c.c1} c2={c.c2} icon={c.icon} radius={22} />
                {d === 0 ? (
                  <View style={{ position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>FULL RESOLUTION</Text>
                  </View>
                ) : null}
              </Animated.View>
            );
          })}
      </View>
      <View style={{ position: 'absolute', bottom: 4, flexDirection: 'row' }} pointerEvents="none">
        {COVERS.map((c, i) => (
          <View key={i} style={{ width: i === order[0] ? 18 : 6, height: 6, borderRadius: 3, marginHorizontal: 3, backgroundColor: i === order[0] ? t.accent : t.track }} />
        ))}
      </View>
    </View>
  );
}

// ---------- 4. Synced lyrics ----------
const LYRICS = [
  'The city hums a quiet tune',
  'Neon rain on midnight glass',
  'I hold the moment, hold it close',
  'Before the morning comes to pass',
  'Play it loud, let it ring',
  "This one's mine, hear me sing",
];
const LINE_H = 46;
function LyricsToy({ active, lock, sw, sh }) {
  const { t } = useTheme();
  const [cur, setCur] = useState(0);
  const [playing, setPlaying] = useState(true);
  const ty = useRef(new Animated.Value(0)).current;
  const lv = useRef(LYRICS.map((_, i) => new Animated.Value(i === 0 ? 1 : 0))).current;
  useEffect(() => {
    if (!active || !playing) return undefined;
    const id = setInterval(() => setCur((c) => (c + 1) % LYRICS.length), 1900);
    return () => clearInterval(id);
  }, [active, playing]);
  useEffect(() => {
    Animated.timing(ty, { toValue: -cur * LINE_H, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    lv.forEach((a, i) => Animated.timing(a, { toValue: i === cur ? 1 : 0, duration: 280, useNativeDriver: true }).start());
  }, [cur, ty, lv]);
  const winH = Math.min(sh - 70, LINE_H * 5);
  const secs = cur * 3;
  return (
    <View style={{ width: sw, height: sh, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: sw, height: winH, overflow: 'hidden' }}>
        <Animated.View style={{ paddingTop: winH / 2 - LINE_H / 2, transform: [{ translateY: ty }] }}>
          {LYRICS.map((l, i) => (
            <TouchableOpacity
              key={i}
              activeOpacity={0.8}
              onPress={() => {
                tick(6);
                setCur(i);
              }}
              style={{ height: LINE_H, alignItems: 'center', justifyContent: 'center' }}
            >
              <Animated.Text
                numberOfLines={1}
                style={{
                  color: t.text,
                  fontSize: 21,
                  fontWeight: '800',
                  opacity: lv[i].interpolate({ inputRange: [0, 1], outputRange: [0.28, 1] }),
                  transform: [{ scale: lv[i].interpolate({ inputRange: [0, 1], outputRange: [0.84, 1] }) }],
                }}
              >
                {l}
              </Animated.Text>
            </TouchableOpacity>
          ))}
        </Animated.View>
        <LinearGradient pointerEvents="none" colors={[t.bg, t.bg + '00']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: LINE_H * 1.2 }} />
        <LinearGradient pointerEvents="none" colors={[t.bg + '00', t.bg]} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: LINE_H * 1.2 }} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
        <TouchableOpacity
          onPress={() => {
            tick(6);
            setPlaying((p) => !p);
          }}
          activeOpacity={0.8}
          style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name={playing ? 'pause' : 'play'} size={18} color={t.onAccent} style={{ marginLeft: playing ? 0 : 2 }} />
        </TouchableOpacity>
        <Text style={{ color: t.muted, fontSize: 13, fontWeight: '700', marginLeft: 12 }}>{'0:' + (secs < 10 ? '0' : '') + secs + '  /  0:18'}</Text>
      </View>
    </View>
  );
}

// ---------- 5. Many versions in one song ----------
const VERSIONS = [
  { id: 'orig', name: 'Original', dur: 2400, amp: 0.85 },
  { id: 'ac', name: 'Acoustic', dur: 3200, amp: 0.45 },
  { id: 'inst', name: 'Instrumental', dur: 1700, amp: 0.95 },
  { id: 'slow', name: 'Slowed', dur: 4400, amp: 0.7 },
];
const EQ_BARS = 22;
function VersionsToy({ active, sw, sh }) {
  const { t } = useTheme();
  const [vi, setVi] = useState(0);
  const ver = VERSIONS[vi];
  const phase = useLoop(active, ver.dur);
  const bars = useMemo(() => {
    const out = [];
    for (let i = 0; i < EQ_BARS; i++) {
      const stops = [];
      const ins = [];
      for (let k = 0; k <= 8; k++) {
        ins.push(k / 8);
        stops.push(0.16 + ver.amp * 0.84 * (0.5 + 0.5 * Math.sin(2 * Math.PI * ((k / 8) * 2 + i * 0.37))));
      }
      out.push({ ins, stops });
    }
    return out;
  }, [ver]);
  const barH = Math.min(sh * 0.26, 84);
  const gap = 4;
  const bw = (sw - 36 - gap * (EQ_BARS - 1)) / EQ_BARS;
  return (
    <View style={{ width: sw, height: sh, justifyContent: 'center' }}>
      <View style={{ borderRadius: 22, backgroundColor: t.card, padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <CoverArt size={58} c1="#6D5DFB" c2="#FF6EB4" icon="musical-notes" radius={14} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: '800' }}>Midnight Drive</Text>
            <Text style={{ color: t.muted, fontSize: 12, marginTop: 2 }}>{ver.name + ' version'}</Text>
          </View>
          <View style={{ backgroundColor: t.track, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
            <Text style={{ color: t.text, fontSize: 11, fontWeight: '900' }}>1 FILE  .MKA</Text>
          </View>
        </View>
        <View style={{ height: barH, marginTop: 18, flexDirection: 'row', alignItems: 'center' }}>
          {bars.map((b, i) => (
            <Animated.View
              key={ver.id + i}
              style={{
                width: bw,
                height: barH,
                borderRadius: bw / 2,
                backgroundColor: t.accent,
                marginRight: i === EQ_BARS - 1 ? 0 : gap,
                transform: [{ scaleY: phase.interpolate({ inputRange: b.ins, outputRange: b.stops }) }],
              }}
            />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 12 }}>
        {VERSIONS.map((x, i) => {
          const on = i === vi;
          return (
            <TouchableOpacity
              key={x.id}
              activeOpacity={0.8}
              onPress={() => {
                tick(8);
                setVi(i);
              }}
              style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 20, margin: 3, backgroundColor: on ? t.accent : t.card }}
            >
              <Text style={{ color: on ? t.onAccent : t.text, fontSize: 12, fontWeight: '800' }}>{x.name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// ---------- 6. 8D audio ----------
const ORBIT_STOPS = 24;
function EightDToy({ active, lock, sw, sh }) {
  const { t } = useTheme();
  const R = Math.min(sw, sh) * 0.36;
  const cx = sw / 2;
  const cy = sh / 2;
  const orbit = useRef(new Animated.Value(0)).current;
  const pos = useRef(new Animated.ValueXY({ x: 0, y: -R })).current;
  const [manual, setManual] = useState(false);
  const back = useRef(null);
  const loopRef = useRef(null);
  const startLoc = useRef({ x: 0, y: 0 });
  const lastPos = useRef({ x: 0, y: -R });
  const pulse = useLoop(active, 1800);

  function startOrbit(from) {
    if (loopRef.current) loopRef.current.stop();
    orbit.setValue(from);
    const a = Animated.loop(Animated.timing(orbit, { toValue: 1, duration: 7000, easing: Easing.linear, useNativeDriver: true }));
    loopRef.current = a;
    a.start();
  }
  useEffect(() => {
    if (!active) {
      if (loopRef.current) loopRef.current.stop();
      return undefined;
    }
    startOrbit(0);
    return () => {
      if (loopRef.current) loopRef.current.stop();
      if (back.current) clearTimeout(back.current);
    };
  }, [active]);

  const setFromTouch = (x, y) => {
    let dx = x - cx;
    let dy = y - cy;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const maxD = R * 1.15;
    if (d > maxD) {
      dx = (dx / d) * maxD;
      dy = (dy / d) * maxD;
    }
    lastPos.current = { x: dx, y: dy };
    pos.setValue({ x: dx, y: dy });
  };
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        lock.current = true;
        if (back.current) clearTimeout(back.current);
        if (loopRef.current) loopRef.current.stop();
        startLoc.current = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        setFromTouch(startLoc.current.x, startLoc.current.y);
        setManual(true);
        tick(6);
      },
      onPanResponderMove: (e, g) => setFromTouch(startLoc.current.x + g.dx, startLoc.current.y + g.dy),
      onPanResponderRelease: () => {
        lock.current = false;
        back.current = setTimeout(() => {
          const px = lastPos.current.x;
          const py = lastPos.current.y;
          // the angle where the finger left it: the orbit goes on from there
          let a = Math.atan2(py, px) + Math.PI / 2;
          if (a < 0) a += Math.PI * 2;
          setManual(false);
          startOrbit(a / (Math.PI * 2));
        }, 2200);
      },
      onPanResponderTerminate: () => {
        lock.current = false;
      },
    })
  ).current;

  const ins = [];
  const xs = [];
  const ys = [];
  const lefts = [];
  const rights = [];
  for (let k = 0; k <= ORBIT_STOPS; k++) {
    const a = (k / ORBIT_STOPS) * Math.PI * 2 - Math.PI / 2;
    ins.push(k / ORBIT_STOPS);
    xs.push(Math.cos(a) * R);
    ys.push(Math.sin(a) * R);
    lefts.push(0.15 + 0.85 * clamp(-Math.cos(a), 0, 1));
    rights.push(0.15 + 0.85 * clamp(Math.cos(a), 0, 1));
  }
  const earBase = { position: 'absolute', top: cy - 20, width: 12, height: 40, borderRadius: 6, backgroundColor: t.accent };
  const dotStyle = { position: 'absolute', left: cx - 15, top: cy - 15, width: 30, height: 30, borderRadius: 15, backgroundColor: t.accent, elevation: 8 };
  const halo = {
    position: 'absolute',
    left: cx - 15,
    top: cy - 15,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: t.accent,
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
  };
  return (
    <View style={{ width: sw, height: sh }} {...responder.panHandlers}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={{ position: 'absolute', left: cx - R, top: cy - R, width: R * 2, height: R * 2, borderRadius: R, borderWidth: 1.5, borderColor: t.track }} />
        <View style={{ position: 'absolute', left: cx - 38, top: cy - 38, width: 76, height: 76, borderRadius: 38, backgroundColor: t.card, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="headset" size={34} color={t.text} />
        </View>
        {manual ? (
          <React.Fragment key="m">
            <Animated.View style={[earBase, { left: cx - 52, opacity: pos.x.interpolate({ inputRange: [-R, 0, R], outputRange: [1, 0.55, 0.15], extrapolate: 'clamp' }) }]} />
            <Animated.View style={[earBase, { left: cx + 40, opacity: pos.x.interpolate({ inputRange: [-R, 0, R], outputRange: [0.15, 0.55, 1], extrapolate: 'clamp' }) }]} />
            <Animated.View style={[dotStyle, { transform: [{ translateX: pos.x }, { translateY: pos.y }] }]} />
          </React.Fragment>
        ) : (
          <React.Fragment key="a">
            <Animated.View style={[earBase, { left: cx - 52, opacity: orbit.interpolate({ inputRange: ins, outputRange: lefts }) }]} />
            <Animated.View style={[earBase, { left: cx + 40, opacity: orbit.interpolate({ inputRange: ins, outputRange: rights }) }]} />
            <Animated.View style={[halo, { transform: [{ translateX: orbit.interpolate({ inputRange: ins, outputRange: xs }) }, { translateY: orbit.interpolate({ inputRange: ins, outputRange: ys }) }, { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }]} />
            <Animated.View style={[dotStyle, { transform: [{ translateX: orbit.interpolate({ inputRange: ins, outputRange: xs }) }, { translateY: orbit.interpolate({ inputRange: ins, outputRange: ys }) }] }]} />
          </React.Fragment>
        )}
        <Text style={{ position: 'absolute', left: cx - 78, top: cy + 28, color: t.muted, fontSize: 11, fontWeight: '800' }}>L</Text>
        <Text style={{ position: 'absolute', left: cx + 68, top: cy + 28, color: t.muted, fontSize: 11, fontWeight: '800' }}>R</Text>
      </View>
    </View>
  );
}

// ---------- 7. Split vocals, offline ----------
const SP_BARS = 26;
function WaveRow({ w, h, color, seed }) {
  const gap = 3;
  const bw = (w - gap * (SP_BARS - 1)) / SP_BARS;
  const out = [];
  for (let i = 0; i < SP_BARS; i++) {
    out.push(<View key={i} style={{ width: bw, height: h * (0.2 + 0.8 * wob(i, seed)), borderRadius: bw / 2, backgroundColor: color, marginRight: i === SP_BARS - 1 ? 0 : gap }} />);
  }
  return <View style={{ width: w, height: h, flexDirection: 'row', alignItems: 'center' }}>{out}</View>;
}
function SplitToy({ active, sw, sh }) {
  const { t } = useTheme();
  const [state, setState] = useState('idle'); // idle | scanning | split
  const sep = useRef(new Animated.Value(0)).current;
  const scan = useRef(new Animated.Value(0)).current;
  const mv = useRef(new Animated.Value(1)).current;
  const mm = useRef(new Animated.Value(1)).current;
  const [muted, setMuted] = useState({ v: false, m: false });
  const touched = useRef(false);
  const busy = useRef(false);
  const rowH = Math.min(sh * 0.16, 52);
  const off = Math.min(sh * 0.2, 70);

  function doSplit() {
    if (busy.current) return;
    busy.current = true;
    setState('scanning');
    scan.setValue(0);
    Animated.timing(scan, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => {
      setState('split');
      tick(14);
      Animated.spring(sep, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }).start(() => {
        busy.current = false;
      });
    });
  }
  function doMerge() {
    if (busy.current) return;
    busy.current = true;
    setMuted({ v: false, m: false });
    mv.setValue(1);
    mm.setValue(1);
    Animated.timing(sep, { toValue: 0, duration: 380, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => {
      setState('idle');
      busy.current = false;
    });
  }
  useEffect(() => {
    if (!active || state !== 'idle' || touched.current) return undefined;
    const id = setTimeout(() => {
      if (!touched.current) doSplit();
    }, 1500);
    return () => clearTimeout(id);
  }, [active, state]);

  const toggle = (which) => {
    if (state !== 'split') return;
    tick(8);
    const next = { ...muted, [which]: !muted[which] };
    setMuted(next);
    Animated.timing(which === 'v' ? mv : mm, { toValue: next[which] ? 0.18 : 1, duration: 200, useNativeDriver: true }).start();
  };
  const lane = (which, label, icon, color, seed, y, val) => (
    <Animated.View
      pointerEvents={state === 'split' ? 'auto' : 'none'}
      style={{
        position: 'absolute',
        left: 0,
        top: sh / 2 - rowH / 2 - 14,
        opacity: sep.interpolate({ inputRange: [0.3, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [{ translateY: sep.interpolate({ inputRange: [0, 1], outputRange: [0, y] }) }],
      }}
    >
      <TouchableOpacity activeOpacity={0.85} onPress={() => toggle(which)}>
        <Animated.View style={{ opacity: val }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Ionicons name={icon} size={14} color={color} />
            <Text style={{ color: t.text, fontSize: 12, fontWeight: '800', marginLeft: 6 }}>{label}</Text>
            <View style={{ flex: 1 }} />
            <Ionicons name={muted[which] ? 'volume-mute' : 'volume-high'} size={16} color={t.muted} />
          </View>
          <View style={{ width: sw }}>
            <WaveRow w={sw} h={rowH} color={color} seed={seed} />
          </View>
        </Animated.View>
      </TouchableOpacity>
    </Animated.View>
  );
  return (
    <View style={{ width: sw, height: sh }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.card, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 }}>
          <Ionicons name="airplane" size={13} color={t.muted} />
          <Text style={{ color: t.muted, fontSize: 11, fontWeight: '800', marginLeft: 6 }}>Works offline. Nothing is uploaded.</Text>
        </View>
      </View>
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          top: sh / 2 - rowH / 2 - 14,
          opacity: sep.interpolate({ inputRange: [0, 0.35], outputRange: [1, 0], extrapolate: 'clamp' }),
        }}
      >
        <View style={{ height: 20 }} />
        <WaveRow w={sw} h={rowH} color={t.accent} seed={5.3} />
        {state === 'scanning' ? (
          <Animated.View
            style={{
              position: 'absolute',
              top: 12,
              left: 0,
              width: 3,
              height: rowH + 16,
              borderRadius: 2,
              backgroundColor: t.accent,
              transform: [{ translateX: scan.interpolate({ inputRange: [0, 1], outputRange: [0, sw - 3] }) }],
            }}
          />
        ) : null}
      </Animated.View>
      {lane('v', 'Vocals', 'mic', t.accent, 3.1, -off, mv)}
      {lane('m', 'Music', 'musical-notes', t.muted, 7.7, off, mm)}
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center' }}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            touched.current = true;
            tick(8);
            if (state === 'split') doMerge();
            else if (state === 'idle') doSplit();
          }}
          style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.accent, borderRadius: 24, paddingHorizontal: 22, paddingVertical: 11 }}
        >
          <Ionicons name={state === 'split' ? 'git-merge' : 'cut'} size={16} color={t.onAccent} />
          <Text style={{ color: t.onAccent, fontSize: 14, fontWeight: '900', marginLeft: 8 }}>{state === 'split' ? 'Merge back' : state === 'scanning' ? 'Splitting…' : 'Split vocals'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ---------- 8. Share in HD with the song ----------
function ShareToy({ active, lock, sw, sh }) {
  const { t } = useTheme();
  const cw = Math.round(Math.min(sw * 0.5, (sh - 70) * 0.8, 200));
  const ch = Math.round(cw * 1.25);
  const tilt = useRef(new Animated.ValueXY()).current;
  const fly = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const [sent, setSent] = useState(false);
  const busy = useRef(false);
  const sentRef = useRef(false);
  sentRef.current = sent;

  useEffect(() => {
    if (!active) return undefined;
    const id = setTimeout(() => {
      Animated.sequence([
        Animated.timing(tilt.x, { toValue: 0.7, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(tilt.x, { toValue: -0.7, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.spring(tilt.x, { toValue: 0, friction: 6, tension: 90, useNativeDriver: true }),
      ]).start();
    }, 700);
    return () => clearTimeout(id);
  }, [active, tilt]);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        lock.current = true;
        tilt.stopAnimation();
      },
      onPanResponderMove: (e, g) => {
        if (sentRef.current) return;
        tilt.setValue({ x: clamp(g.dx / 110, -1, 1), y: clamp(g.dy / 110, -1, 1) });
      },
      onPanResponderRelease: () => {
        lock.current = false;
        Animated.spring(tilt, { toValue: { x: 0, y: 0 }, friction: 5, tension: 90, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => {
        lock.current = false;
        Animated.spring(tilt, { toValue: { x: 0, y: 0 }, friction: 5, tension: 90, useNativeDriver: true }).start();
      },
    })
  ).current;

  function send() {
    if (busy.current) return;
    busy.current = true;
    tick(12);
    if (!sent) {
      setSent(true);
      Animated.timing(fly, { toValue: 1, duration: 520, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => {
        Animated.spring(pop, { toValue: 1, friction: 6, tension: 110, useNativeDriver: true }).start(() => {
          busy.current = false;
        });
      });
    } else {
      Animated.timing(pop, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
        Animated.timing(fly, { toValue: 0, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
          setSent(false);
          busy.current = false;
        });
      });
    }
  }
  const bubbleW = Math.min(sw * 0.86, 330);
  return (
    <View style={{ width: sw, height: sh, alignItems: 'center' }}>
      <View style={{ width: sw, height: sh - 56, alignItems: 'center', justifyContent: 'center' }} {...responder.panHandlers}>
        <Animated.View
          pointerEvents="none"
          style={{
            width: cw,
            height: ch,
            borderRadius: 20,
            overflow: 'hidden',
            elevation: 10,
            opacity: fly.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
            transform: [
              { perspective: 900 },
              { translateX: fly.interpolate({ inputRange: [0, 1], outputRange: [0, sw * 0.28] }) },
              { translateY: fly.interpolate({ inputRange: [0, 1], outputRange: [0, (sh - 56) * 0.45] }) },
              { scale: fly.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] }) },
              { rotateY: tilt.x.interpolate({ inputRange: [-1, 1], outputRange: ['-20deg', '20deg'] }) },
              { rotateX: tilt.y.interpolate({ inputRange: [-1, 1], outputRange: ['16deg', '-16deg'] }) },
            ],
          }}
        >
          <LinearGradient colors={['#6D5DFB', '#FF6EB4']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <View style={{ alignItems: 'center', paddingTop: ch * 0.1 }}>
            <CoverArt size={cw * 0.72} c1="#1E3A8A" c2="#4C9AFF" icon="musical-notes" radius={14} />
          </View>
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '900', marginTop: 10, marginHorizontal: 14 }} numberOfLines={1}>Midnight Drive</Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 11, marginHorizontal: 14, marginTop: 1 }} numberOfLines={1}>Aria Vale</Text>
          <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 7, paddingHorizontal: 6, paddingVertical: 2 }}>
            <Text style={{ color: '#fff', fontSize: 9, fontWeight: '900' }}>HD</Text>
          </View>
          <Animated.View
            style={{
              position: 'absolute',
              top: -20,
              bottom: -20,
              width: cw * 0.45,
              backgroundColor: 'rgba(255,255,255,0.22)',
              transform: [{ translateX: tilt.x.interpolate({ inputRange: [-1, 1], outputRange: [-cw * 0.4, cw * 0.9] }) }, { rotate: '18deg' }],
            }}
          />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 4,
            width: bubbleW,
            borderRadius: 18,
            backgroundColor: t.card,
            padding: 12,
            opacity: pop,
            transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }, { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }],
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <CoverArt size={44} c1="#6D5DFB" c2="#FF6EB4" icon="image" radius={10} />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 13, fontWeight: '800' }}>song-card.png</Text>
              <Text style={{ color: t.muted, fontSize: 11 }}>HD card  ·  sent as a file, not squashed</Text>
            </View>
          </View>
          <View style={{ height: 1, backgroundColor: t.track, marginVertical: 10 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="play" size={16} color={t.onAccent} style={{ marginLeft: 2 }} />
            </View>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 13, fontWeight: '800' }}>Midnight Drive.mp3</Text>
              <Text style={{ color: t.muted, fontSize: 11 }}>The real song, playable  ·  4:12</Text>
            </View>
            <Ionicons name="checkmark-done" size={18} color={t.accent} />
          </View>
        </Animated.View>
      </View>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={send}
        style={{ position: 'absolute', bottom: 0, flexDirection: 'row', alignItems: 'center', backgroundColor: t.accent, borderRadius: 24, paddingHorizontal: 24, paddingVertical: 11 }}
      >
        <Ionicons name={sent ? 'refresh' : 'send'} size={15} color={t.onAccent} />
        <Text style={{ color: t.onAccent, fontSize: 14, fontWeight: '900', marginLeft: 8 }}>{sent ? 'Again' : 'Send'}</Text>
      </TouchableOpacity>
    </View>
  );
}

// ---------- 9. Start ----------
function FinaleToy({ active, sw, sh, songCount }) {
  const { t } = useTheme();
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (!active) {
      rings.forEach((r) => r.stopAnimation());
      return undefined;
    }
    const anims = rings.map((r, i) => {
      r.setValue(0);
      return Animated.sequence([Animated.delay(i * 800), Animated.loop(Animated.timing(r, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: true }))]);
    });
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [active, rings]);
  const core = Math.min(sh * 0.34, 120);
  return (
    <View style={{ width: sw, height: sh, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: core, height: core, alignItems: 'center', justifyContent: 'center' }}>
        {rings.map((r, i) => (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: core,
              height: core,
              borderRadius: core / 2,
              borderWidth: 2,
              borderColor: t.accent,
              opacity: r.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
              transform: [{ scale: r.interpolate({ inputRange: [0, 1], outputRange: [1, 2.5] }) }],
            }}
          />
        ))}
        <View style={{ width: core, height: core, borderRadius: core / 2, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', elevation: 8 }}>
          <Ionicons name="musical-notes" size={core * 0.5} color={t.onAccent} />
        </View>
      </View>
      {songCount === 0 ? (
        <View style={{ marginTop: 36, backgroundColor: t.card, borderRadius: 16, padding: 14, width: Math.min(sw, 320) }}>
          <Text style={{ color: t.text, fontSize: 13, fontWeight: '800' }}>No songs found yet</Text>
          <Text style={{ color: t.muted, fontSize: 12, lineHeight: 18, marginTop: 4 }}>
            Copy your music files onto your phone (for example the Music or Download folder), then tap Scan again in the app. They will show up on the home screen.
          </Text>
        </View>
      ) : (
        <Text style={{ color: t.muted, fontSize: 13, marginTop: 36, fontWeight: '700' }}>{songCount + (songCount === 1 ? ' song is' : ' songs are') + ' waiting for you.'}</Text>
      )}
    </View>
  );
}

// ---------- the pages ----------
const PAGES = [
  { key: 'own', title: 'Rent it, or own it?', sub: 'Streaming charges you every month, plays ads, and can pull a song any day. Your own files stay yours, for good.', hint: 'Drag time forward', Toy: RentOwnToy },
  { key: 'sound', title: 'Your files. Untouched.', sub: 'No squeezing to save data. Hear every detail, exactly as it was made.', hint: 'Drag the line', Toy: QualityToy },
  { key: 'covers', title: 'Covers in full resolution', sub: 'Give a song more than one cover, and keep each one sharp. Nothing gets shrunk.', hint: 'Swipe the covers', Toy: CoversToy },
  { key: 'lyrics', title: 'Lyrics that follow along', sub: 'Synced line by line, right in the player.', hint: 'Tap any line', Toy: LyricsToy },
  { key: 'mka', title: 'Many versions, one song', sub: 'Keep the original, acoustic, instrumental and more together inside a single file.', hint: 'Switch the version', Toy: VersionsToy },
  { key: '8d', title: '8D audio', sub: 'Sound that moves around your head. Best with headphones.', hint: 'Drag the sound', Toy: EightDToy },
  { key: 'split', title: 'Split vocals, offline', sub: 'Separate the singer from the music on your own phone.', hint: 'Tap a lane to mute it', Toy: SplitToy },
  { key: 'share', title: 'Share in HD, with the song', sub: 'A crisp song card and the real, playable track, sent together.', hint: 'Tilt the card, then send', Toy: ShareToy },
  { key: 'start', title: 'Your music. Forever.', sub: 'No fees. No ads. No songs disappearing.', hint: '', Toy: FinaleToy },
];
const N = PAGES.length;

function Page({ page, active, near, w, h, sw, sh, lock, songCount }) {
  const { t } = useTheme();
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (active) Animated.timing(enter, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    else enter.setValue(0);
  }, [active, enter]);
  if (!near) return <View style={{ width: w, height: h }} />;
  const Toy = page.Toy;
  const rise = (d) => ({
    opacity: enter,
    transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [d, 0] }) }],
  });
  return (
    <View style={{ width: w, height: h, alignItems: 'center' }}>
      <Animated.View style={[{ marginTop: 6 }, { opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }), transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] }) }] }]}>
        <Toy active={active} lock={lock} sw={sw} sh={sh} songCount={songCount} />
      </Animated.View>
      <Animated.Text style={[{ color: t.text, fontSize: 27, fontWeight: '900', textAlign: 'center', marginTop: 22, paddingHorizontal: 28 }, rise(18)]}>{page.title}</Animated.Text>
      <Animated.Text style={[{ color: t.muted, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 10, paddingHorizontal: 34 }, rise(26)]}>{page.sub}</Animated.Text>
      {page.hint ? (
        <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', marginTop: 14, backgroundColor: t.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 }, rise(32)]}>
          <Ionicons name="sparkles" size={13} color={t.accent} />
          <Text style={{ color: t.muted, fontSize: 12, fontWeight: '800', marginLeft: 6 }}>{page.hint}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

// songCount: how many songs were found (0 shows a short "add some music" tip on the last page)
// onDone: called when the tour is over (Skip or Start listening); backRef.current = a function for the phone's back button
export default function Onboarding({ songCount, onDone, backRef }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const idx = useRef(0);
  const pageX = useRef(new Animated.Value(0)).current; // the whole row of pages (JS driven, so the dots can follow it)
  const fade = useRef(new Animated.Value(0)).current;
  const lock = useRef(false); // true while a finger is playing with something on a page: then the page must not swipe
  const closing = useRef(false);
  const wRef = useRef(W);
  wRef.current = W;

  const sw = Math.min(W - 40, 400);
  const bottomH = 96 + insets.bottom;
  const topH = insets.top + 46;
  const pageH = H - topH - bottomH;
  const sh = Math.round(clamp(pageH - 190, 250, 340));

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 420, useNativeDriver: true }).start();
  }, [fade]);

  function finish() {
    if (closing.current) return;
    closing.current = true;
    markOnboardingDone();
    Animated.timing(fade, { toValue: 0, duration: 320, useNativeDriver: true }).start(() => {
      if (onDone) onDone();
    });
  }
  function goTo(i) {
    const to = clamp(i, 0, N - 1);
    idx.current = to;
    setIndex(to);
    Animated.spring(pageX, { toValue: -to * wRef.current, stiffness: 260, damping: 30, mass: 1, overshootClamping: false, useNativeDriver: false }).start();
  }
  const goRef = useRef(goTo);
  goRef.current = goTo;
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    pageX.setValue(-idx.current * W);
  }, [W, pageX]);

  // the phone's back button: one page back, or leave the tour on the first page
  useEffect(() => {
    if (!backRef) return undefined;
    backRef.current = () => {
      if (idx.current > 0) goRef.current(idx.current - 1);
      else finishRef.current();
    };
    return () => {
      backRef.current = null;
    };
  }, [backRef]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (e, g) => !lock.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (e, g) => {
        const w = wRef.current;
        let dx = g.dx;
        if ((idx.current === 0 && dx > 0) || (idx.current === N - 1 && dx < 0)) dx *= 0.25;
        pageX.setValue(-idx.current * w + dx);
      },
      onPanResponderRelease: (e, g) => {
        const w = wRef.current;
        let to = idx.current;
        if (g.dx < -w * 0.2 || g.vx < -0.6) to = idx.current + 1;
        else if (g.dx > w * 0.2 || g.vx > 0.6) to = idx.current - 1;
        goRef.current(to);
      },
      onPanResponderTerminate: () => goRef.current(idx.current),
    })
  ).current;

  const last = index === N - 1;
  return (
    <Animated.View style={[StyleSheet.absoluteFillObject, { backgroundColor: t.bg, opacity: fade, zIndex: 1100, elevation: 1100 }]}>
      <View style={{ height: topH, paddingTop: insets.top, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
        {!last ? (
          <TouchableOpacity onPress={finish} hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }} activeOpacity={0.6}>
            <Text style={{ color: t.muted, fontSize: 13, fontWeight: '700', opacity: 0.8 }}>Skip</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={{ flex: 1, overflow: 'hidden' }} {...pan.panHandlers}>
        <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: W * N, flexDirection: 'row', transform: [{ translateX: pageX }] }}>
          {PAGES.map((p, i) => (
            <Page key={p.key} page={p} active={i === index} near={Math.abs(i - index) <= 1} w={W} h={pageH} sw={sw} sh={sh} lock={lock} songCount={songCount} />
          ))}
        </Animated.View>
      </View>

      <View style={{ height: bottomH, paddingBottom: insets.bottom, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
          {PAGES.map((p, i) => (
            <Animated.View
              key={p.key}
              style={{
                height: 6,
                borderRadius: 3,
                marginHorizontal: 3,
                backgroundColor: t.accent,
                width: pageX.interpolate({ inputRange: [-(i + 1) * W, -i * W, -(i - 1) * W], outputRange: [6, 20, 6], extrapolate: 'clamp' }),
                opacity: pageX.interpolate({ inputRange: [-(i + 1) * W, -i * W, -(i - 1) * W], outputRange: [0.3, 1, 0.3], extrapolate: 'clamp' }),
              }}
            />
          ))}
        </View>
        {last ? (
          <TouchableOpacity onPress={finish} activeOpacity={0.85} style={{ backgroundColor: t.accent, borderRadius: 28, paddingHorizontal: 34, height: 52, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }}>
            <Text style={{ color: t.onAccent, fontSize: 16, fontWeight: '900' }}>Start listening</Text>
            <Ionicons name="arrow-forward" size={18} color={t.onAccent} style={{ marginLeft: 8 }} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => goTo(index + 1)}
            activeOpacity={0.85}
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', elevation: 4 }}
          >
            <Ionicons name="arrow-forward" size={22} color={t.onAccent} />
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );
}
