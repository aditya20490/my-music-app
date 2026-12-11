// The share screen that opens from the long-press menu (Share). It is built to look like the Spotify one:
// a dark sheet with swipeable cards (Song card, Lyrics card, Cover), a switch under them,
// and a row of apps at the bottom. The difference: the REAL audio file goes along, not a link.
//  - Song card   : a picture of the song card + the audio file
//  - Lyrics card : a picture of the lyrics card you chose + the audio file
// The card pictures are NOT taken from the small card you see on the screen. A second, big copy of the card is drawn
// out of sight at the real picture size (EXPORT_W pixels wide) with the ORIGINAL cover, and that copy is photographed.
// That is why the finished picture is sharp. Every picture is saved straight into the Download folder, and everything
// (pictures and song) goes out as a document, so nothing gets shrunk and big songs are not refused.
//  - Cover       : the original cover picture, exactly as it is stored (full size, never shrunk) + the audio file
// (Instagram Stories cannot take a song, so there only the picture goes.)
import React, { useEffect, useRef, useState } from 'react';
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
  Image,
  PixelRatio,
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
import { shareFiles, toContentUri, fileSizeOf, copyForShare, clearShareCache, saveToDownloads } from './songTools';

// Turns a card into a picture file (needs the react-native-view-shot library in the build)
let captureRef = null;
try {
  captureRef = require('react-native-view-shot').captureRef;
} catch (e) {
  captureRef = null;
}

const SHEET = '#1F1F1F';
const TRACK = '#3A3A3A';
const GAP = 16; // space between two cards
const MAX_LINES = 8;
const CARD_RADIUS = 20;
const EXPORT_W = 1440; // width in real pixels of the finished card picture (song card 1440 x 2560, lyrics card 1440 x 1440)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// waits until test() is true, or until ms have passed
function waitFor(test, ms) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      let ok = false;
      try {
        ok = !!test();
      } catch (e) {}
      if (ok) resolve(true);
      else if (Date.now() - t0 > ms) resolve(false);
      else setTimeout(tick, 60);
    };
    tick();
  });
}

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
  const d = w * 0.075;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="musical-notes" size={d * 0.62} color="#111111" />
      </View>
      <Text style={{ color: '#FFFFFF', fontSize: w * 0.05, fontWeight: '800', marginLeft: w * 0.02 }}>Music Plus</Text>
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

// The cover for the finished (big) card: the ORIGINAL picture straight from its file, drawn at the size it is shown at,
// so it stays sharp. (The normal Art picture is the small copy the lists use; blown up it looks blurry.)
// Works like Art: the whole cover is shown, and a blurred copy fills the empty space when the cover is not square.
function HiResArt({ song, size, radius, uri, onReady }) {
  const [wide, setWide] = useState(false);
  if (!uri) return <Art song={song} size={size} radius={radius} />;
  const blur = Math.max(10, Math.min(80, Math.round(size * PixelRatio.get() * 0.05)));
  const ready = () => {
    if (onReady) onReady();
  };
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: '#111111' }}>
      {wide ? (
        <>
          {/* onReady is called once everything this cover needs has loaded: a square cover = when it is loaded, a
              cover that is not square = when its blurred backdrop is loaded too */}
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" blurRadius={blur} fadeDuration={0} onLoad={ready} onError={ready} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.3)' }]} />
        </>
      ) : null}
      <Image
        source={{ uri }}
        style={{ width: size, height: size }}
        resizeMode="contain"
        resizeMethod="resize"
        fadeDuration={0}
        onLoad={(e) => {
          const src = e && e.nativeEvent ? e.nativeEvent.source : null;
          const notSquare = !!src && src.width > 0 && src.height > 0 && Math.abs(src.width / src.height - 1) > 0.03;
          if (notSquare) setWide(true);
          else ready();
        }}
        onError={ready}
      />
    </View>
  );
}

// ---------- the three cards ----------
// k = 1 for the card on the screen. The big hidden copy uses k = (its width / the screen card's width), so the corners
// and gaps that are fixed numbers grow in step with everything else. coverUri = the original cover (big copy only).
// Song card: tall (9:16). A darker panel in the middle holds the cover, the title and the artist.
function SongCard({ song, w, h, bg, k = 1, coverUri, onReady }) {
  const pad = w * 0.04;
  const inner = w * 0.885;
  return (
    <Bg bg={bg} style={{ width: w, height: h, borderRadius: CARD_RADIUS * k, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <View style={{ width: inner, backgroundColor: 'rgba(0,0,0,0.42)', borderRadius: 12 * k, padding: pad }}>
        {coverUri !== undefined ? (
          <HiResArt song={song} size={inner - pad * 2} radius={8 * k} uri={coverUri} onReady={onReady} />
        ) : (
          <Art song={song} size={inner - pad * 2} radius={8} />
        )}
        <Text style={{ color: '#FFFFFF', fontSize: w * 0.066, fontWeight: '800', marginTop: pad * 1.1 }} numberOfLines={2}>
          {song.title}
        </Text>
        <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: w * 0.056, marginTop: k }} numberOfLines={2}>
          {song.artist || 'Unknown artist'}
        </Text>
        <View style={{ marginTop: pad * 1.1 }}>
          <Brand w={w} />
        </View>
      </View>
    </Bg>
  );
}

// Lyrics card: square. Small cover + title on top, the picked lines big and bold, the app name at the bottom.
function LyricsCard({ song, w, bg, text, k = 1, coverUri, onReady }) {
  const pad = w * 0.05;
  const n = text.length;
  const fs = w * (n < 40 ? 0.12 : n < 70 ? 0.105 : n < 100 ? 0.088 : n < 140 ? 0.074 : n < 200 ? 0.062 : 0.052);
  return (
    <Bg bg={bg} style={{ width: w, height: w, borderRadius: CARD_RADIUS * k, overflow: 'hidden' }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.22)' }]} />
      <View style={{ flex: 1, padding: pad }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {coverUri !== undefined ? (
            <HiResArt song={song} size={w * 0.097} radius={6 * k} uri={coverUri} onReady={onReady} />
          ) : (
            <Art song={song} size={w * 0.097} radius={6} />
          )}
          <View style={{ flex: 1, marginLeft: w * 0.03 }}>
            <Text style={{ color: '#FFFFFF', fontSize: w * 0.044, fontWeight: '800' }} numberOfLines={1}>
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

// Cover card: square. Shows the album cover; the real file that goes out is the original one, never shrunk.
function CoverCard({ song, w, bg, uri, size }) {
  return (
    <Bg bg={bg} style={{ width: w, height: w, borderRadius: CARD_RADIUS, overflow: 'hidden' }}>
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
  const scrollRef = useRef(null);
  const songRef = useRef(null); // the cards on the screen (only used as a last resort)
  const lyrRef = useRef(null);
  const songShotRef = useRef(null); // the big hidden copies that really get photographed
  const lyrShotRef = useRef(null);
  const coverRef = useRef({ loading: true, uri: null, size: 0 }); // always the latest cover info (for the async work below)
  const readyRef = useRef(0); // how many big cover pictures have finished loading
  coverRef.current = cover; // keep it current on every render
  const closing = useRef(false);
  const msgTimer = useRef(null);
  const pageRef = useRef(0);
  const lockRef = useRef(null); // the card a tap on the switch is scrolling to (so the switch does not flicker on the way)

  // ----- sizes of the cards: the Song card is tall (9:16), the other two are square, all sitting on the same bottom line like Spotify -----
  const carouselH = Math.max(240, Math.min(374, Math.round(H - insets.top - insets.bottom - 280)));
  const songH = carouselH;
  const songW = Math.round(songH * 0.5625);
  const sqW = Math.min(Math.round(W - 66), Math.round(carouselH * 0.894));
  const widths = [songW, sqW, sqW];
  const padL = (W - songW) / 2;
  const padR = (W - sqW) / 2;
  const xs = [padL, padL + songW + GAP, padL + songW + GAP + sqW + GAP];
  const offsets = xs.map((x, i) => Math.round(x + widths[i] / 2 - W / 2));

  // ----- the big hidden copies: EXPORT_W real pixels wide (the size in dp is that divided by the phone's pixel density) -----
  const exW = EXPORT_W / PixelRatio.get();
  const exSongH = (exW * 16) / 9;
  const kSong = exW / songW;
  const kSq = exW / sqW;
  const onShotReady = () => {
    readyRef.current += 1;
  };

  // ----- open / close -----
  useEffect(() => {
    clearShareCache(); // pictures from an earlier share are no longer needed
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

  const lyricText = lines ? chosen.map((i) => lines[i]).filter(Boolean).join('\n') : '';

  function goTo(i) {
    lockRef.current = i;
    pageRef.current = i;
    setPage(i);
    if (scrollRef.current) scrollRef.current.scrollTo({ x: offsets[i], y: 0, animated: true });
  }

  // follows your finger: the switch under the cards always shows the card that is in the middle
  function onScroll(x) {
    if (lockRef.current !== null) {
      if (Math.abs(x - offsets[lockRef.current]) < 3) lockRef.current = null;
      return;
    }
    let best = 0;
    for (let i = 1; i < offsets.length; i++) if (Math.abs(x - offsets[i]) < Math.abs(x - offsets[best])) best = i;
    if (best !== pageRef.current) {
      pageRef.current = best;
      setPage(best);
    }
  }

  // ----- sending -----
  // Turns a card into a picture file. 1) the big hidden copy, photographed at its own size (nothing is stretched, the
  // cover is the original). 2) only if that fails: the small card on the screen, stretched to 1080 wide (the old way).
  async function capture(which) {
    if (!captureRef) return null;
    try {
      // wait until the cover is known and the big cover pictures have finished loading
      await waitFor(() => !coverRef.current.loading && readyRef.current >= (coverRef.current.uri ? 2 : 0), 6000);
      await sleep(180); // one more moment so the picture is really painted
      const big = await captureRef(which === 0 ? songShotRef : lyrShotRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      });
      if (big) return asUrl(big);
    } catch (e) {}
    try {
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
    } catch (e) {
      return null;
    }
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
      const name = song.title || 'Song';
      let file = null;
      if (page === 2) {
        // the original cover, copied byte for byte under a readable name (nothing is resized or compressed)
        file = await copyForShare(cover.uri, name + ' - album cover');
      } else {
        const shot = await capture(page);
        file = shot ? await copyForShare(shot, name + (page === 0 ? ' - song card' : ' - lyrics card')) : null;
      }
      if (!file && target.imageOnly) {
        say('Could not make the picture');
        return;
      }
      const uris = [];
      if (file) {
        // The picture is saved straight into the Download folder and that copy is what gets sent.
        // (If saving there is not possible, it is sent from the app's own folder, as before.)
        const saved = await saveToDownloads(file);
        uris.push(saved || (await toContentUri(file)));
      }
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
  const circle = { width: 57, height: 57, borderRadius: 28.5, alignItems: 'center', justifyContent: 'center' };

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
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingBottom: insets.bottom + 14,
            transform: [{ translateY: slide }],
          }}
        >
          {/* the handle (drag it down to close) */}
          <View {...pan.panHandlers} style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 11 }}>
            <View style={{ width: 37, height: 4, borderRadius: 2, backgroundColor: '#5A5A5A' }} />
          </View>

          {/* the cards: all sit on the same bottom line, the next one peeks in from the side */}
          <View style={{ height: carouselH }}>
            <ScrollView
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToOffsets={offsets}
              snapToAlignment="start"
              decelerationRate="fast"
              disableIntervalMomentum
              scrollEventThrottle={16}
              onScroll={(e) => onScroll(e.nativeEvent.contentOffset.x)}
              onScrollBeginDrag={() => {
                lockRef.current = null;
              }}
              onMomentumScrollEnd={() => {
                lockRef.current = null;
              }}
              contentContainerStyle={{ paddingLeft: padL, paddingRight: padR, alignItems: 'flex-end' }}
            >
              <View ref={songRef} collapsable={false} style={{ marginRight: GAP }}>
                <SongCard song={song} w={songW} h={songH} bg={bg} />
              </View>
              <View ref={lyrRef} collapsable={false} style={{ marginRight: GAP }}>
                <LyricsCard song={song} w={sqW} bg={bg} text={lines === null ? '' : lyricText} />
              </View>
              <View>
                <CoverCard song={song} w={sqW} bg={bg} uri={cover.uri} size={cover.size} />
              </View>
            </ScrollView>
          </View>

          {/* Song | Lyrics | Cover */}
          <View style={{ marginHorizontal: 44, marginTop: 17, height: 34, borderRadius: 17, backgroundColor: TRACK, flexDirection: 'row', padding: 2 }}>
            {tabs.map((label, i) => {
              const on = page === i;
              return (
                <TouchableOpacity
                  key={label}
                  activeOpacity={0.8}
                  onPress={() => goTo(i)}
                  style={{ flex: 1, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#FFFFFF' : 'transparent' }}
                >
                  <Text style={{ color: on ? '#111111' : 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '700' }}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* under the switch: colors / edit lyrics / cover info */}
          <View style={{ height: 71, paddingTop: 16, alignItems: 'center' }}>
            {page === 0 ? (
              <View style={{ flexDirection: 'row' }}>
                {[0, 1, 2, 3].map((i) => {
                  const on = swatch === i;
                  const ring = { width: 34, height: 34, borderRadius: 17, marginHorizontal: 9.5, borderWidth: on ? 3 : 2, borderColor: on ? '#FFFFFF' : '#555555', overflow: 'hidden' };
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
                          <Ionicons name="create-outline" size={18} color="#FFFFFF" />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
            {page === 1 ? (
              lines === null ? (
                <ActivityIndicator color="#FFFFFF" style={{ marginTop: 6 }} />
              ) : lines.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setPicker(true)}
                  style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: TRACK, height: 37, borderRadius: 18.5, paddingHorizontal: 22 }}
                >
                  <Ionicons name="pencil-outline" size={18} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800', marginLeft: 9 }}>Edit lyrics</Text>
                </TouchableOpacity>
              ) : (
                <Text style={{ color: '#A0A0A0', fontSize: 14, marginTop: 8 }}>This song has no lyrics saved.</Text>
              )
            ) : null}
            {page === 2 ? (
              cover.loading ? (
                <ActivityIndicator color="#FFFFFF" style={{ marginTop: 6 }} />
              ) : cover.uri ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: TRACK, height: 37, borderRadius: 18.5, paddingHorizontal: 20 }}>
                  <Ionicons name="image-outline" size={18} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800', marginLeft: 9 }}>
                    {'Original cover' + (cover.size ? '  ·  ' + sizeText(cover.size) : '')}
                  </Text>
                </View>
              ) : (
                <Text style={{ color: '#A0A0A0', fontSize: 14, marginTop: 8 }}>This song has no cover picture.</Text>
              )
            ) : null}
          </View>

          <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: '#3A3A3A' }} />

          {/* apps */}
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 9, paddingTop: 14 }}>
              {TARGETS.map((tg) => (
                <TouchableOpacity key={tg.key} activeOpacity={0.8} onPress={() => send(tg)} style={{ width: 80, alignItems: 'center', opacity: busy && busy !== tg.key ? 0.45 : 1 }}>
                  {tg.grad ? (
                    <LinearGradient colors={tg.grad} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={circle}>
                      {busy === tg.key ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name={tg.icon} size={30} color="#FFFFFF" />}
                    </LinearGradient>
                  ) : (
                    <View style={[circle, { backgroundColor: tg.bg }]}>
                      {busy === tg.key ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name={tg.icon} size={tg.key === 'more' ? 28 : 30} color="#FFFFFF" />}
                    </View>
                  )}
                  <Text style={{ color: '#FFFFFF', fontSize: 13, marginTop: 9 }} numberOfLines={1}>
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

      {/* The big copies of the two cards, drawn out of sight (far to the left of the screen). They are only ever photographed. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: -(exW + 80), width: exW }}>
        <View ref={songShotRef} collapsable={false} style={{ width: exW, height: exSongH }}>
          <SongCard song={song} w={exW} h={exSongH} bg={bg} k={kSong} coverUri={cover.uri} onReady={onShotReady} />
        </View>
        <View ref={lyrShotRef} collapsable={false} style={{ width: exW, height: exW, marginTop: 24 }}>
          <LyricsCard song={song} w={exW} bg={bg} text={lines === null ? '' : lyricText} k={kSq} coverUri={cover.uri} onReady={onShotReady} />
        </View>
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
