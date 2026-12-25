// Piano Tiles: the game (made with Gemini, see pianoGameHtml.js) shown full screen in a WebView.
// This file is only the host. It is mounted (invisible) as soon as the person scrolls into the Mini games area, so the page
// can read the song and build the level quietly in the background; `active` shows it. It pauses the player while the game
// is open (the game plays its own sound) and closes the game again. The game itself is not touched. It is full screen
// (no padding for the phone's bars: the game's own background reaches the top and the bottom edge, as in Magic Tiles).
// While the game is open the phone's status bar and navigation bar are hidden (ImmersiveModule.kt, native-android).
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, ActivityIndicator, StatusBar, NativeModules, AppState, findNodeHandle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import PIANO_HTML from './pianoGameHtml';
import HOME_SKIN from './pianoHomeSkin';
import { loadArt } from './library';

let WebView = null;
try {
  WebView = require('react-native-webview').WebView;
} catch (e) {
  WebView = null;
}

let FS = null;
try {
  FS = require('expo-file-system/legacy');
} catch (e) {
  try {
    FS = require('expo-file-system');
  } catch (e2) {
    FS = null;
  }
}
if (FS && typeof FS.readAsStringAsync !== 'function') FS = null;

// A real address for the page, so the game's settings and its saved levels stay between visits.
const BASE_URL = 'https://pianotiles.musicplus.local/';

// Hides / shows the phone's status bar and navigation bar for the window this view lives in (the player is a pop-up window,
// so the normal StatusBar component can not reach it). Resolves true when it worked, false when it could not.
export function setImmersive(tag, on) {
  try {
    const mod = NativeModules && NativeModules.ImmersiveMode;
    if (!tag || !mod || typeof mod.setImmersive !== 'function') return Promise.resolve(false);
    return Promise.resolve(mod.setImmersive(tag, !!on)).then(
      (ok) => !!ok,
      () => false
    );
  } catch (e) {
    return Promise.resolve(false);
  }
}
const CHUNK = 3 * 1024 * 1024; // bytes per piece (a multiple of 3, so every piece is clean base64)

function extOf(uri) {
  const m = /\.([A-Za-z0-9]{2,5})(?:\?.*)?$/.exec(String(uri || ''));
  return m ? m[1].toLowerCase() : 'mp3';
}

const PianoGame = forwardRef(function PianoGame({ song, playing, active, onTogglePlay, onClose, keepFull }, ref) {
  const keepFullRef = useRef(keepFull);
  keepFullRef.current = keepFull;
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const web = useRef(null);
  const readyRef = useRef(false);
  const cancelRef = useRef(false);
  const busyRef = useRef(false);
  const ackRef = useRef(null);
  const songRef = useRef(song);
  songRef.current = song;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const toggleRef = useRef(onTogglePlay);
  toggleRef.current = onTogglePlay;
  const wasPlaying = useRef(false);
  const playingRef = useRef(!!playing);
  playingRef.current = !!playing;
  const activeRef = useRef(!!active);
  activeRef.current = !!active;
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [immFailed, setImmFailed] = useState(false);
  const rootRef = useRef(null);
  const fade = useRef(new Animated.Value(0)).current;

  // shown / hidden (the page keeps living while it is hidden)
  useEffect(() => {
    if (active) Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    else fade.setValue(0);
  }, [active, fade]);

  // The game plays its own sound: pause the player while the game is open, and bring it back after.
  useEffect(() => {
    if (!active) return undefined;
    wasPlaying.current = playingRef.current;
    if (wasPlaying.current && toggleRef.current) toggleRef.current();
    return () => {
      if (wasPlaying.current && toggleRef.current) toggleRef.current();
      wasPlaying.current = false;
    };
  }, [active]);

  // Full screen like Magic Tiles: hide the status bar and the navigation bar while the game is open, show them again after.
  useEffect(() => {
    if (!active) return undefined;
    let tag = null;
    try {
      tag = rootRef.current ? findNodeHandle(rootRef.current) : null;
    } catch (e) {
      tag = null;
    }
    let stopped = false;
    const apply = () => {
      if (stopped) return;
      setImmersive(tag, true).then((ok) => {
        if (!ok && !stopped) setImmFailed(true);
      });
    };
    apply();
    const timer = setTimeout(apply, 350); // some phones ignore the first request while the window is still opening
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        apply();
        setTimeout(apply, 350);
      }
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (sub && sub.remove) sub.remove();
      if (!keepFullRef.current) setImmersive(tag, false); // a full screen player keeps the bars hidden
    };
  }, [active]);

  useEffect(
    () => () => {
      cancelRef.current = true;
      if (ackRef.current) ackRef.current();
    },
    []
  );

  const run = useCallback((code) => {
    if (web.current) web.current.injectJavaScript(code + ';true;');
  }, []);

  // Reads the song file in pieces and gives them to the page one by one (the page confirms each piece).
  const sendSong = useCallback(async () => {
    const sg = songRef.current;
    if (!sg || busyRef.current) return;
    busyRef.current = true;
    cancelRef.current = false;
    try {
      if (!FS) throw new Error('The file reader is not available in this build.');
      let size = 0;
      try {
        const info = await FS.getInfoAsync(sg.uri);
        size = info && info.size ? info.size : 0;
      } catch (e) {
        size = 0;
      }
      const meta = { id: String(sg.id), title: sg.title || 'Song', ext: extOf(sg.uri), size };
      run('window.__mtHost.begin(' + JSON.stringify(meta) + ')');
      for (let pos = 0; !cancelRef.current; pos += CHUNK) {
        let b64 = '';
        try {
          b64 = await FS.readAsStringAsync(sg.uri, { encoding: 'base64', position: pos, length: CHUNK });
        } catch (e) {
          if (pos === 0) throw e; // the end of a file of unknown size can end with an error: that is the end
          b64 = '';
        }
        if (!b64 || cancelRef.current) break;
        await new Promise((resolve) => {
          ackRef.current = resolve;
          run('window.__mtHost.chunk(' + JSON.stringify(b64) + ')');
        });
        ackRef.current = null;
        if (size > 0 && pos + CHUNK >= size) break;
        if (size === 0 && b64.length < (CHUNK / 3) * 4) break;
      }
      if (!cancelRef.current) run('window.__mtHost.end()');
    } catch (e) {
      run('window.__mtHost.fail(' + JSON.stringify('Could not read this song: ' + (e && e.message ? e.message : e)) + ')');
    } finally {
      busyRef.current = false;
    }
  }, [run]);

  const onMessage = useCallback(
    (ev) => {
      let m = null;
      try {
        m = JSON.parse(ev.nativeEvent.data);
      } catch (e) {
        return;
      }
      if (!m) return;
      if (m.type === 'ready') {
        readyRef.current = true;
        setReady(true);
        sendSong();
      } else if (m.type === 'ack') {
        if (ackRef.current) ackRef.current();
      } else if (m.type === 'need-song') {
        sendSong();
      } else if (m.type === 'cancel') {
        cancelRef.current = true;
        if (ackRef.current) ackRef.current();
      } else if (m.type === 'close') {
        if (closeRef.current) closeRef.current();
      }
    },
    [sendSong]
  );

  // The game fills the whole screen (under the phone's top and bottom bars, like Magic Tiles). The page only needs to know how
  // tall the bars are for its settings page. The biggest value ever seen is kept, so it does not jump when a bar hides.
  const topSeen = useRef(0);
  const bottomSeen = useRef(0);
  topSeen.current = Math.max(topSeen.current, insets.top || 0);
  bottomSeen.current = Math.max(bottomSeen.current, insets.bottom || 0);
  useEffect(() => {
    if (!ready) return;
    run('window.__mtHost.insets(' + JSON.stringify({ top: Math.round(topSeen.current), bottom: Math.round(bottomSeen.current) }) + ')');
  }, [ready, insets.top, insets.bottom, run]);

  // the game page wears the app's colours
  useEffect(() => {
    if (!ready || !t) return;
    const colors = { bg: t.bg, card: t.card, text: t.text, muted: t.muted, accent: t.accent, onAccent: t.onAccent, track: t.track };
    run('window.__mtHost.theme(' + JSON.stringify(colors) + ')');
  }, [ready, t, run]);

  // the new look of the first screen, with this song's name
  useEffect(() => {
    if (!ready) return;
    run(HOME_SKIN + ';window.__skin.song(' + JSON.stringify((song && song.title) || 'Song') + ')');
  }, [ready, song && song.title, run]);

  // if the phone's bars could not be hidden, the first screen keeps clear of the bottom one
  useEffect(() => {
    if (ready) run('document.body.classList.toggle("sk-bars", ' + !!immFailed + ')');
  }, [ready, immFailed, run]);

  // the song's main cover (a web page can not open the phone's files, so the picture is handed over as data)
  useEffect(() => {
    if (!ready || !song) return undefined;
    let alive = true;
    const cancel = loadArt(song, async (uri) => {
      if (!uri || !alive) return;
      try {
        let src = uri;
        if (!/^(data|https?):/.test(uri)) {
          if (!FS) return;
          src = 'data:image/jpeg;base64,' + (await FS.readAsStringAsync(uri, { encoding: 'base64' }));
        }
        if (alive) run('window.__skin && window.__skin.cover(' + JSON.stringify(src) + ')');
      } catch (e) {
        // no picture: the record drawing stays
      }
    });
    return () => {
      alive = false;
      cancel();
    };
  }, [ready, song && song.id, song && song.coverKey, run]);

  // The phone's back button: the game decides (pause, back to its home, or close).
  useImperativeHandle(
    ref,
    () => ({
      back: () => {
        if (!activeRef.current) return;
        if (error || !readyRef.current) {
          if (closeRef.current) closeRef.current();
        } else {
          run('window.__mtHost.back()');
        }
      },
    }),
    [error, run]
  );

  return (
    <Animated.View
      pointerEvents={active ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFillObject, { zIndex: 60, elevation: 60, backgroundColor: t && t.bg ? t.bg : '#000000', opacity: fade }]}
    >
      {active && immFailed ? <StatusBar hidden animated /> : null}
      <View ref={rootRef} collapsable={false} style={{ flex: 1 }}>
        {WebView && !error ? (
          <WebView
            ref={web}
            source={{ html: PIANO_HTML, baseUrl: BASE_URL }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            setSupportMultipleWindows={false}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            androidLayerType="hardware"
            style={{ flex: 1, backgroundColor: t && t.bg ? t.bg : '#000000' }}
            containerStyle={{ backgroundColor: t && t.bg ? t.bg : '#000000' }}
            onMessage={onMessage}
            onShouldStartLoadWithRequest={(req) => !req.url || req.url.indexOf(BASE_URL) === 0 || req.url === 'about:blank'}
            onError={() => setError('The game page could not be opened.')}
            onRenderProcessGone={() => {
              cancelRef.current = true;
              if (ackRef.current) ackRef.current();
              setError('The game ran out of memory while reading this song. Try a shorter song, or close other apps.');
            }}
          />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, paddingTop: 32 + insets.top, paddingBottom: 32 + insets.bottom }}>
            <Ionicons name="musical-notes" size={54} color={t && t.accent ? t.accent : '#ffffff'} />
            <Text style={{ color: t.text, fontSize: 17, fontWeight: '800', textAlign: 'center', marginTop: 14 }}>Piano Tiles</Text>
            <Text style={{ color: t.muted, fontSize: 14, textAlign: 'center', marginTop: 8, lineHeight: 20 }}>
              {error || 'Piano Tiles needs the web view part of the app, which is missing in this build.'}
            </Text>
            <TouchableOpacity
              onPress={() => closeRef.current && closeRef.current()}
              style={{ marginTop: 22, paddingHorizontal: 26, height: 44, borderRadius: 22, backgroundColor: t && t.accent ? t.accent : '#ffffff', alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: t && t.onAccent ? t.onAccent : '#000', fontSize: 15, fontWeight: '800' }}>Close</Text>
            </TouchableOpacity>
          </View>
        )}
        {WebView && !error && !ready ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { alignItems: 'center', justifyContent: 'center', backgroundColor: t && t.bg ? t.bg : '#000000' }]}>
            <ActivityIndicator color={t && t.accent ? t.accent : '#ffffff'} />
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
});

export default PianoGame;
