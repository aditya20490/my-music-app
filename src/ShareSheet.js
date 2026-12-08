// The share screen that opens from the long-press menu. It looks like the Spotify one:
// a dark sheet with swipeable cards (Song card, Lyrics card, Cover), a switch under them,
// and a row of apps at the bottom. The difference: the REAL audio file goes along, not a link.
//  - Song card   : a picture of the song card + the audio file
//  - Lyrics card : a picture of the lyrics card you chose + the audio file
//  - Cover       : the original cover picture, exactly as it is stored (full size, never shrunk) + the audio file
// (Instagram Stories cannot take a song, so there only the picture goes.)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  FlatList,
  Animated,
  Easing,
  PanResponder,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Art } from './ui';
import { fetchLyrics, loadArt } from './library';
import { getCoverColors } from './coverColors';
import { getEditCover } from './edits';
import { extractEmbeddedArt, extractMkaCover } from './embeddedArt';
import { shareFiles, toContentUri, fileSizeOf } from './songTools';

// Turns a card into a picture file (needs the react-native-view-shot library in the build)
let captureRef = null;
try {
  captureRef = require('react-native-view-shot').captureRef;
} catch (e) {
  captureRef = null;
}

const SHEET = '#1F1F1F';
const TRACK = '#3A3A3A';
const GAP = 14;
const MAX_LINES = 8;

const SWATCH_CUSTOM = ['#7C3AED', '#DC2626', '#059669', '#2563EB', '#D97706', '#DB2777'];

const TARGETS = [
  { key: 'whatsapp', label: 'WhatsApp', pkg: 'com.whatsapp', icon: 'logo-whatsapp', bg: '#25D366' },
  { key: 'stories', label: 'Stories', pkg: 'com.instagram.android', icon: 'logo-instagram', grad: ['#FEDA75', '#FA7E1E', '#D62976', '#962FBF', '#4F5BD5'], imageOnly: true },
  { key: 'telegram', label: 'Telegram', pkg: 'org.telegram.messenger', icon: 'paper-plane', bg: '#2AABEE' },
  { key: 'sms', label: 'SMS', pkg: 'sms', icon: 'chatbubble-ellipses', bg: '#3A3A3A' },
  { key: 'more', label: 'More', pkg: '', icon: 'ellipsis-horizontal', bg: '#3A3A3A' },
];

const asUrl = (u) => (String(u).indexOf('://') >= 0 ? String(u) : 'file://' + u);

// The cover exactly as it is stored in the file (not the small copy the lists use)
async function originalCover(song) {
  const ec = getEditCover(song.id); // your own cover picture wins (or "no cover")
  if (ec !== undefined) return ec ? asUrl(ec) : null;
  try {
    const r = song.mka ? await extractMkaCover(song) : await extractEmbeddedArt(song);
    if (r) return asUrl(r);
  } catch (e) {}
  // last resort: the cover the app already has
  return new Promise((resolve) => {
    try {
      loadArt(song, (u) => resolve(u ? asUrl(u) : null));
    } catch (e) {
      resolve(null);
    }
  });
}

function sizeText(bytes) {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

function parseLyrics(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim())
    .filter((l) => l.length > 0);
}

// a darker version of a color, so white text always reads well on it
function shade(hex, k) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  const h = (v) => ('0' + f(v).toString(16)).slice(-2);
  return '#' + h((n >> 16) & 255) + h((n >> 8) & 255) + h(n & 255);
}

function Brand({ w }) {
  const d = w * 0.06;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="musical-notes" size={d * 0.62} color="#111111" />
      </View>
      <Text style={{ color: '#FFFFFF', fontSize: w * 0.052, fontWeight: '800', marginLeft: w * 0.02 }}>Music Plus</Text>
    </View>
  );
}

function Bg({ bg, style, children }) {
  if (bg.grad) {
    return (
      <LinearGradient colors={bg.grad} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={style}>
        {children}
      </LinearGradient>
    );
  }
  return <View style={[style, { backgroundColor: bg.color }]}>{children}</View>;
}

// ---------- the three cards ----------
function SongCard({ song, w, h, bg }) {
  const pad = w * 0.045;
  const inner = w * 0.885;
  return (
    <Bg bg={bg} style={{ width: w, height: h, borderRadius: 26, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <View style={{ width: inner, backgroundColor: 'rgba(0,0,0,0.42)', borderRadius: 18, padding: pad }}>
        <Art song={song} size={inner - pad * 2} radius={12} />
        <Text style={{ color: '#FFFFFF', fontSize: w * 0.07, fontWeight: '800', marginTop: pad }} numberOfLines={2}>
          {song.title}
        </Text>
        <Text style={{ color: 'rgba(255,255,255,0.82)', fontSize: w * 0.06, marginTop: 2 }} numberOfLines={2}>
          {song.artist || 'Unknown artist'}
        </Text>
        <View style={{ marginTop: pad * 1.2 }}>
          <Brand w={w} />
        </View>
      </View>
    </Bg>
  );
}

function LyricsCard({ song, w, bg, text }) {
  const pad = w * 0.07;
  const n = text.length;
  const fs = w * (n < 50 ? 0.105 : n < 90 ? 0.088 : n < 140 ? 0.072 : n < 200 ? 0.06 : 0.05);
  return (
    <Bg bg={bg} style={{ width: w, height: w, borderRadius: 26, overflow: 'hidden' }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.22)' }]} />
      <View style={{ flex: 1, padding: pad }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Art song={song} size={w * 0.1} radius={8} />
          <View style={{ flex: 1, marginLeft: w * 0.03 }}>
            <Text style={{ color: '#FFFFFF', fontSize: w * 0.046, fontWeight: '800' }} numberOfLines={1}>
              {song.title}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: w * 0.04 }} numberOfLines={1}>
              {'Song · ' + (song.artist || 'Unknown artist')}
            </Text>
          </View>
        </View>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          {text ? (
            <Text style={{ color: '#FFFFFF', fontSize: fs, lineHeight: fs * 1.14, fontWeight: '900', letterSpacing: -fs * 0.02 }}>{text}</Text>
          ) : (
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: w * 0.06, fontWeight: '700' }}>No lyrics saved for this song.</Text>
          )}
        </View>
        <Brand w={w} />
      </View>
    </Bg>
  );
}

function CoverCard({ song, w, bg, uri, size }) {
  return (
    <Bg bg={bg} style={{ width: w, height: w, borderRadius: 26, overflow: 'hidden' }}>
      {uri ? (
        <Art song={song} size={w} radius={0} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="image-outline" size={w * 0.2} color="rgba(255,255,255,0.6)" />
          <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: w * 0.05, fontWeight: '700', marginTop: 8 }}>No cover picture</Text>
        </View>
      )}
      {uri ? (
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.75)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: w * 0.05, paddingTop: w * 0.2 }}>
          <Text style={{ color: '#FFFFFF', fontSize: w * 0.055, fontWeight: '800' }}>Original cover</Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: w * 0.042 }}>{size ? 'Full size, ' + sizeText(size) : 'Full size'}</Text>
        </LinearGradient>
      ) : null}
    </Bg>
  );
}

// ---------- pick the lyric lines for the card ----------
function LyricsPicker({ lines, chosen, onClose, onDone }) {
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState(chosen);
  const [hint, setHint] = useState(false);
  const toggle = (i) => {
    setSel((prev) => {
      if (prev.indexOf(i) >= 0) return prev.filter((x) => x !== i);
      if (prev.length >= MAX_LINES) {
        setHint(true);
        return prev;
      }
      setHint(false);
      return [...prev, i];
    });
  };
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#121212', paddingTop: insets.top + 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 6 }}>
          <TouchableOpacity onPress={onClose} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '800' }}>Pick lyrics</Text>
            <Text style={{ color: hint ? '#F87171' : '#A0A0A0', fontSize: 12 }}>
              {hint ? 'You can pick up to ' + MAX_LINES + ' lines' : sel.length + ' of ' + MAX_LINES + ' lines picked'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => onDone(sel.slice().sort((a, b) => a - b))}
            style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 20, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#111111', fontSize: 14, fontWeight: '800' }}>Done</Text>
          </TouchableOpacity>
        </View>
        <FlatList
          data={lines}
          keyExtractor={(item, i) => String(i)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24, paddingTop: 8 }}
          renderItem={({ item, index }) => {
            const on = sel.indexOf(index) >= 0;
            return (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => toggle(index)}
                style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: on ? '#FFFFFF' : 'transparent', marginBottom: 2 }}
              >
                <Text style={{ color: on ? '#111111' : '#FFFFFF', fontSize: 20, fontWeight: '800' }}>{item}</Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>
    </Modal>
  );
}

// ---------- the share screen ----------
export default function ShareSheet({ song, onClose }) {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();

  const [page, setPage] = useState(0); // 0 song card, 1 lyrics card, 2 cover
  const [swatch, setSwatch] = useState(0);
  const [custom, setCustom] = useState(0);
  const [coverColor, setCoverColor] = useState(null);
  const [lines, setLines] = useState(null); // null = still loading
  const [chosen, setChosen] = useState([]);
  const [picker, setPicker] = useState(false);
  const [cover, setCover] = useState({ loading: true, uri: null, size: 0 });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const slide = useRef(new Animated.Value(H)).current;
  const scrollX = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef(null);
  const songRef = useRef(null);
  const lyrRef = useRef(null);
  const closing = useRef(false);
  const msgTimer = useRef(null);

  // ----- sizes of the cards (the Song card is tall, the other two are square, like Spotify) -----
  const carouselH = Math.min(368, Math.round(H * 0.4));
  const songH = carouselH;
  const songW = Math.round(songH * 0.5625);
  const sqW = Math.min(Math.round(W * 0.84), carouselH);
  const widths = [songW, sqW, sqW];
  const padL = (W - songW) / 2;
  const padR = (W - sqW) / 2;
  const offsets = useMemo(() => {
    const xs = [padL, padL + songW + GAP, padL + songW + GAP + sqW + GAP];
    return xs.map((x, i) => x + widths[i] / 2 - W / 2);
  }, [W, songW, sqW]);

  // ----- open / close -----
  useEffect(() => {
    Animated.timing(slide, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    return () => {
      if (msgTimer.current) clearTimeout(msgTimer.current);
    };
  }, []);

  function close() {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(slide, { toValue: H, duration: 210, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => onClose());
  }
  const closeRef = useRef(close);
  closeRef.current = close;

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (e, g) => g.dy > 6,
      onPanResponderMove: (e, g) => {
        if (g.dy > 0) slide.setValue(g.dy);
      },
      onPanResponderRelease: (e, g) => {
        if (g.dy > 90 || g.vy > 0.8) closeRef.current();
        else Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start(),
    })
  ).current;

  function say(text) {
    setMsg(text);
    if (msgTimer.current) clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setMsg(''), 2600);
  }

  // ----- load: lyrics, original cover, cover color -----
  useEffect(() => {
    let alive = true;
    (async () => {
      let text = '';
      if (typeof song.lyricsEdit === 'string') text = song.lyricsEdit;
      else {
        const r = await fetchLyrics(song.uri);
        text = r && r.text ? r.text : '';
      }
      if (!alive) return;
      const list = parseLyrics(text);
      setLines(list);
      setChosen(list.slice(0, 4).map((x, i) => i));
    })();
    (async () => {
      const uri = await originalCover(song);
      const size = uri ? await fileSizeOf(uri) : 0;
      if (!alive) return;
      setCover({ loading: false, uri: uri, size: size });
      if (uri) {
        try {
          const c = await getCoverColors(uri);
          if (alive && c && c.main) setCoverColor(shade(c.main, 0.62));
        } catch (e) {}
      }
    })();
    return () => {
      alive = false;
    };
  }, [song.id]);

  // ----- the card background chosen with the round buttons -----
  const bg =
    swatch === 0
      ? { color: coverColor || '#4B5563' }
      : swatch === 1
      ? { grad: ['#4A4A4A', '#0C0C0C'] }
      : swatch === 2
      ? { color: '#000000' }
      : { color: SWATCH_CUSTOM[custom] };

  const lyricText = useMemo(() => (lines ? chosen.map((i) => lines[i]).filter(Boolean).join('\n') : ''), [lines, chosen]);

  function goTo(i) {
    setPage(i);
    if (scrollRef.current) scrollRef.current.scrollTo({ x: offsets[i], animated: true });
  }

  function onScrollEnd(x) {
    let best = 0;
    for (let i = 1; i < offsets.length; i++) if (Math.abs(x - offsets[i]) < Math.abs(x - offsets[best])) best = i;
    setPage(best);
  }

  // ----- sending -----
  async function capture(which) {
    if (!captureRef) return null;
    const ref = which === 0 ? songRef : lyrRef;
    const w = which === 0 ? songW : sqW;
    const h = which === 0 ? songH : sqW;
    const outW = 1080;
    const uri = await captureRef(ref, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
      width: outW,
      height: Math.round((outW * h) / w),
    });
    return uri ? asUrl(uri) : null;
  }

  async function send(target) {
    if (busy) return;
    if (page === 1 && !lyricText) {
      say('This song has no lyrics to share');
      return;
    }
    if (page === 2 && !cover.uri) {
      say(cover.loading ? 'The cover is still loading' : 'This song has no cover picture');
      return;
    }
    setBusy(target.key);
    try {
      let file = null;
      if (page === 2) file = cover.uri;
      else file = await capture(page);
      if (!file && target.imageOnly) {
        say('Could not make the picture');
        return;
      }
      const uris = [];
      if (file) uris.push(await toContentUri(file));
      const res = await shareFiles(song, uris, { pkg: target.pkg, audio: !target.imageOnly });
      if (res.ok) {
        close();
      } else if (res.notInstalled) {
        say(target.label + ' is not installed on this phone');
      } else {
        say('Could not share this song');
      }
    } catch (e) {
      say('Could not share this song');
    } finally {
      setBusy('');
    }
  }

  // ----- pieces of the screen -----
  const tabs = ['Song', 'Lyrics', 'Cover'];
  const cardScale = (i) => {
    const d = Math.abs(offsets[1] - offsets[0]);
    return scrollX.interpolate({ inputRange: [offsets[i] - d, offsets[i], offsets[i] + d], outputRange: [0.86, 1, 0.86], extrapolate: 'clamp' });
  };
  // (a plain function, not a component, so the cards are never rebuilt while you swipe)
  const wrap = (i, child, last) => (
    <Animated.View key={i} style={{ marginRight: last ? 0 : GAP, transform: [{ scale: cardScale(i) }] }}>
      {child}
    </Animated.View>
  );

  return (
    <Modal visible transparent animationType="none" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)', opacity: slide.interpolate({ inputRange: [0, H * 0.5], outputRange: [1, 0], extrapolate: 'clamp' }) }]}
        >
          <Pressable style={{ flex: 1 }} onPress={close} />
        </Animated.View>

        <Animated.View
          style={{
            backgroundColor: SHEET,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingBottom: insets.bottom + 14,
            transform: [{ translateY: slide }],
          }}
        >
          {/* the handle (drag it down to close) */}
          <View {...pan.panHandlers} style={{ alignItems: 'center', paddingTop: 12, paddingBottom: 14 }}>
            <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: '#5A5A5A' }} />
          </View>

          {/* the cards */}
          <View style={{ height: carouselH + 8 }}>
            <Animated.ScrollView
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToOffsets={offsets}
              snapToAlignment="start"
              decelerationRate="fast"
              disableIntervalMomentum
              scrollEventThrottle={16}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
                useNativeDriver: true,
                listener: (e) => onScrollEnd(e.nativeEvent.contentOffset.x),
              })}
              contentContainerStyle={{ paddingLeft: padL, paddingRight: padR, alignItems: 'center' }}
            >
              {wrap(
                0,
                <View ref={songRef} collapsable={false}>
                  <SongCard song={song} w={songW} h={songH} bg={bg} />
                </View>
              )}
              {wrap(
                1,
                <View ref={lyrRef} collapsable={false}>
                  <LyricsCard song={song} w={sqW} bg={bg} text={lines === null ? '' : lyricText} />
                </View>
              )}
              {wrap(2, <CoverCard song={song} w={sqW} bg={bg} uri={cover.uri} size={cover.size} />, true)}
            </Animated.ScrollView>
          </View>

          {/* Song | Lyrics | Cover */}
          <View style={{ marginHorizontal: 48, marginTop: 14, height: 46, borderRadius: 23, backgroundColor: TRACK, flexDirection: 'row', padding: 3 }}>
            {tabs.map((label, i) => {
              const on = page === i;
              return (
                <TouchableOpacity
                  key={label}
                  activeOpacity={0.8}
                  onPress={() => goTo(i)}
                  style={{ flex: 1, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#FFFFFF' : 'transparent' }}
                >
                  <Text style={{ color: on ? '#111111' : 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: '700' }}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* under the switch: colors / edit lyrics / cover info */}
          <View style={{ height: 76, alignItems: 'center', justifyContent: 'center' }}>
            {page === 0 ? (
              <View style={{ flexDirection: 'row' }}>
                {[0, 1, 2, 3].map((i) => {
                  const on = swatch === i;
                  const ring = { width: 40, height: 40, borderRadius: 20, marginHorizontal: 9, borderWidth: on ? 3 : 2, borderColor: on ? '#FFFFFF' : '#555555', overflow: 'hidden' };
                  const press = () => {
                    if (i === 3) {
                      if (swatch === 3) setCustom((c) => (c + 1) % SWATCH_CUSTOM.length);
                      setSwatch(3);
                    } else setSwatch(i);
                  };
                  return (
                    <TouchableOpacity key={i} activeOpacity={0.8} onPress={press} style={ring}>
                      {i === 0 ? (
                        <View style={{ flex: 1, backgroundColor: coverColor || '#4B5563' }} />
                      ) : i === 1 ? (
                        <LinearGradient colors={['#4A4A4A', '#0C0C0C']} style={{ flex: 1 }} />
                      ) : i === 2 ? (
                        <View style={{ flex: 1, backgroundColor: '#000000' }} />
                      ) : (
                        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: swatch === 3 ? SWATCH_CUSTOM[custom] : '#2A2A2A' }}>
                          <Ionicons name="create-outline" size={20} color="#FFFFFF" />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
            {page === 1 ? (
              lines === null ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : lines.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setPicker(true)}
                  style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: TRACK, height: 50, borderRadius: 25, paddingHorizontal: 26 }}
                >
                  <Ionicons name="pencil-outline" size={20} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginLeft: 10 }}>Edit lyrics</Text>
                </TouchableOpacity>
              ) : (
                <Text style={{ color: '#A0A0A0', fontSize: 14 }}>This song has no lyrics saved.</Text>
              )
            ) : null}
            {page === 2 ? (
              cover.loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={{ color: '#A0A0A0', fontSize: 14, textAlign: 'center', paddingHorizontal: 30 }}>
                  {cover.uri
                    ? 'The original cover picture is sent with the song' + (cover.size ? ' (' + sizeText(cover.size) + ')' : '') + ', exactly as it is stored.'
                    : 'This song has no cover picture.'}
                </Text>
              )
            ) : null}
          </View>

          <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: '#3A3A3A' }} />

          {/* apps */}
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 16 }}>
              {TARGETS.map((tg) => (
                <TouchableOpacity key={tg.key} activeOpacity={0.8} onPress={() => send(tg)} style={{ width: 78, alignItems: 'center', opacity: busy && busy !== tg.key ? 0.45 : 1 }}>
                  {tg.grad ? (
                    <LinearGradient colors={tg.grad} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={circle}>
                      {busy === tg.key ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name={tg.icon} size={30} color="#FFFFFF" />}
                    </LinearGradient>
                  ) : (
                    <View style={[circle, { backgroundColor: tg.bg }]}>
                      {busy === tg.key ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name={tg.icon} size={tg.key === 'more' ? 28 : 30} color="#FFFFFF" />}
                    </View>
                  )}
                  <Text style={{ color: '#FFFFFF', fontSize: 13, marginTop: 8 }} numberOfLines={1}>
                    {tg.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {msg ? (
              <View pointerEvents="none" style={{ position: 'absolute', left: 20, right: 20, top: -34, alignItems: 'center' }}>
                <View style={{ backgroundColor: '#FFFFFF', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 }}>
                  <Text style={{ color: '#111111', fontSize: 13, fontWeight: '700' }}>{msg}</Text>
                </View>
              </View>
            ) : null}
          </View>
        </Animated.View>
      </View>

      {picker && lines ? (
        <LyricsPicker
          lines={lines}
          chosen={chosen}
          onClose={() => setPicker(false)}
          onDone={(sel) => {
            setChosen(sel);
            setPicker(false);
          }}
        />
      ) : null}
    </Modal>
  );
}

const circle = { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' };
