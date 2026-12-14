// Piano Tiles: the Magic Tiles Studio game (made with Gemini, see pianoGameHtml.js) shown full screen in a WebView.
// This file is only the host: it hands the song that is playing to the game, pauses the player while the game plays
// its own sound, and closes the game again. The game itself (beat analysis, tiles, rules, screens) is not touched.
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PIANO_HTML from './pianoGameHtml';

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
const CHUNK = 3 * 1024 * 1024; // bytes per piece (a multiple of 3, so every piece is clean base64)

function extOf(uri) {
  const m = /\.([A-Za-z0-9]{2,5})(?:\?.*)?$/.exec(String(uri || ''));
  return m ? m[1].toLowerCase() : 'mp3';
}

const PianoGame = forwardRef(function PianoGame({ song, playing, onTogglePlay, onClose }, ref) {
  const insets = useSafeAreaInsets();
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
  const wasPlaying = useRef(!!playing);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;

  // fade in
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [fade]);

  // The game plays its own sound: pause the player while the game is open, and bring it back after.
  useEffect(() => {
    if (wasPlaying.current && toggleRef.current) toggleRef.current();
    return () => {
      cancelRef.current = true;
      if (ackRef.current) ackRef.current();
      if (wasPlaying.current && toggleRef.current) toggleRef.current();
    };
  }, []);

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

  // The phone's back button: the game decides (pause, back to its home, or close).
  useImperativeHandle(
    ref,
    () => ({
      back: () => {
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
    <Animated.View style={[StyleSheet.absoluteFillObject, { zIndex: 60, elevation: 60, backgroundColor: '#101528', opacity: fade }]}>
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>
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
            style={{ flex: 1, backgroundColor: '#101528' }}
            containerStyle={{ backgroundColor: '#101528' }}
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
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
            <Ionicons name="musical-notes" size={54} color="#7d79ff" />
            <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center', marginTop: 14 }}>Piano Tiles</Text>
            <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: 14, textAlign: 'center', marginTop: 8, lineHeight: 20 }}>
              {error || 'Piano Tiles needs the web view part of the app, which is missing in this build.'}
            </Text>
            <TouchableOpacity
              onPress={() => closeRef.current && closeRef.current()}
              style={{ marginTop: 22, paddingHorizontal: 26, height: 44, borderRadius: 22, backgroundColor: '#7d79ff', alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800' }}>Close</Text>
            </TouchableOpacity>
          </View>
        )}
        {WebView && !error && !ready ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#101528' }]}>
            <ActivityIndicator color="#7d79ff" />
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
});

export default PianoGame;
