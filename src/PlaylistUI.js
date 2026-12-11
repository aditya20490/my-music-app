// Everything for playlists and the long-press song menu:
//  - PlaylistTile / PlaylistCover: how a playlist looks (your chosen cover photo, or the songs' covers)
//  - PlaylistEditor: type a name, a short description and choose a cover photo (Find pictures = web page in Chrome, Select from device = gallery)
//  - SongMenu: the iOS-style menu (screen blurs, the pressed cover grows a little, Share / Delete / Add to playlist on its side)
//  - AddToPlaylistSheet: pick a playlist for one song
//  - MoveBar: the bar at the bottom of a playlist page while you move one song up / down / to a number
//  - PickBar / PickTray: the bars shown on the home screen while you pick songs
//  - Toast: a small message at the bottom
// Playlists live inside the app only. The songs on the phone are never touched (except Delete, which asks first).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  Modal,
  FlatList,
  TextInput,
  TouchableOpacity,
  Pressable,
  Animated,
  Easing,
  Keyboard,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { Art } from './ui';
import { gradientFor, formatTime } from './utils';
import { blurTo, BLUR_AVAILABLE, openInChrome } from './songTools';
import ShareSheet from './ShareSheet';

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
if (FS && typeof FS.copyAsync !== 'function') FS = null;

let ImagePicker = null;
try {
  ImagePicker = require('expo-image-picker');
} catch (e) {
  ImagePicker = null;
}

// The website "Find pictures" opens (in Chrome). Save a picture from there, then use "Select from device".
export const FIND_PICTURES_URL = 'https://wallpaperaccess.com/';

// Longest playlist description (it is shown next to the cover, so it has to stay short)
export const PLAYLIST_DESC_MAX = 150;

// How long the cover takes to fly from the playlist tile to the playlist page
const FLIGHT_MS = 380;

// ---------- cover photo files ----------
// Opens the gallery, copies the chosen photo into the app. Returns { uri } or { cancelled: true } or { error }.
export async function pickPlaylistCover() {
  if (!ImagePicker) return { error: 'The picture picker is not part of this build.' };
  if (!FS) return { error: 'File access is not part of this build.' };
  try {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (res.canceled || !res.assets || !res.assets[0]) return { cancelled: true };
    const dir = (FS.documentDirectory || FS.cacheDirectory) + 'covers/';
    try {
      await FS.makeDirectoryAsync(dir, { intermediates: true });
    } catch (e) {}
    const dest = dir + 'playlist_' + Date.now() + '.jpg';
    await FS.copyAsync({ from: res.assets[0].uri, to: dest });
    return { uri: dest };
  } catch (e) {
    return { error: e && e.message ? String(e.message).slice(0, 160) : 'Could not read that picture.' };
  }
}

export async function deletePlaylistCover(uri) {
  try {
    if (FS && uri && String(uri).indexOf('/covers/playlist_') >= 0) {
      await FS.deleteAsync(uri, { idempotent: true });
    }
  } catch (e) {}
}

// ---------- how a playlist looks ----------
export function PlaylistCover({ playlist, songs, size, radius = 16 }) {
  const { t } = useTheme();
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setBad(false);
  }, [playlist ? playlist.cover : '']);

  if (playlist && playlist.cover && !bad) {
    return (
      <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: t.card }}>
        <Image
          source={{ uri: playlist.cover }}
          style={{ width: size, height: size }}
          resizeMode="cover"
          onError={() => setBad(true)}
        />
      </View>
    );
  }
  if (songs && songs.length > 0) {
    return <Art song={songs[0]} size={size} radius={radius} />;
  }
  const g = gradientFor((playlist && playlist.name) || '?');
  return (
    <LinearGradient
      colors={g}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name="musical-notes" size={size * 0.38} color="rgba(255,255,255,0.92)" />
    </LinearGradient>
  );
}

// onPress(group, rect): rect = where the cover is on the screen right now { x, y, w, h } (or null). The playlist page uses it
// to fly the cover from the tile to its place on the page.
export const PlaylistTile = React.memo(function PlaylistTile({ group, size, onPress }) {
  const { s } = useTheme();
  const n = group.songs.length;
  const coverRef = useRef(null);
  function press() {
    const v = coverRef.current;
    if (v && typeof v.measureInWindow === 'function') {
      v.measureInWindow((x, y, w, h) => onPress(group, w > 0 && h > 0 ? { x: x, y: y, w: w, h: h } : null));
    } else {
      onPress(group, null);
    }
  }
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={press} style={{ width: size }}>
      <View ref={coverRef} collapsable={false}>
        <PlaylistCover playlist={group} songs={group.songs} size={size} radius={16} />
      </View>
      <Text style={[s.groupTitle, { marginTop: 8 }]} numberOfLines={1}>
        {group.title}
      </Text>
      <Text style={s.groupSub} numberOfLines={1}>
        {n + (n === 1 ? ' song' : ' songs')}
      </Text>
    </TouchableOpacity>
  );
});

// The cover that flies from the playlist tile to its place on the opened playlist page.
// from / to = { x, y, w } (the cover's top-left corner and its size, both squares, in the same coordinates as the layer it sits in).
export function CoverFlight({ playlist, songs, from, to, radius, onDone }) {
  const p = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    Animated.timing(p, { toValue: 1, duration: FLIGHT_MS, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start(({ finished }) => {
      if (finished && done.current) done.current();
    });
  }, [p]);
  const s0 = from.w / to.w;
  const dx = from.x + from.w / 2 - (to.x + to.w / 2);
  const dy = from.y + from.w / 2 - (to.y + to.w / 2);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: to.x,
        top: to.y,
        width: to.w,
        height: to.w,
        transform: [
          { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
          { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
          { scale: p.interpolate({ inputRange: [0, 1], outputRange: [s0, 1] }) },
        ],
      }}
    >
      <PlaylistCover playlist={playlist} songs={songs} size={to.w} radius={radius} />
    </Animated.View>
  );
}

// ---------- New playlist / Edit playlist: a name and a cover photo ----------
// playlist: { id (null when new), name, cover, desc }. Create: "Next" goes on to choosing songs. Edit: "Save".
export function PlaylistEditor({ visible, playlist, songs, onClose, onSubmit }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const st = useMemo(() => makeStyles(t), [t]);

  const [name, setName] = useState('');
  const [cover, setCover] = useState('');
  const [desc, setDesc] = useState('');
  const [note, setNote] = useState('');
  const [tip, setTip] = useState('');
  const [busy, setBusy] = useState(false);
  const firstCover = useRef('');

  const pid = playlist ? playlist.id : null;
  useEffect(() => {
    if (!visible || !playlist) return;
    setName(playlist.name || '');
    setCover(playlist.cover || '');
    setDesc(playlist.desc || '');
    firstCover.current = playlist.cover || '';
    setNote('');
    setTip('');
  }, [visible, pid]);

  if (!playlist) return null;
  const isNew = !playlist.id;
  const canGo = name.trim().length > 0 && !busy;
  const box = Math.min(width * 0.5, 210);

  // "Find pictures": opens the picture website in Chrome. The photo you save there is then picked with "Select from device".
  async function findPictures() {
    setNote('');
    const ok = await openInChrome(FIND_PICTURES_URL);
    if (ok) setTip('Save a picture you like from the website, come back here and tap "Select from device".');
    else setNote('Could not open the website. Check that a browser is installed.');
  }

  async function choose() {
    if (busy) return;
    setBusy(true);
    setNote('');
    setTip('');
    const r = await pickPlaylistCover();
    setBusy(false);
    if (r.uri) {
      // a photo picked earlier in this same screen is no longer needed
      if (cover && cover !== firstCover.current) deletePlaylistCover(cover);
      setCover(r.uri);
    } else if (r.error) {
      setNote(r.error);
    }
  }

  function close() {
    // photos picked here but never used are removed
    if (cover && cover !== firstCover.current) deletePlaylistCover(cover);
    onClose();
  }

  function go() {
    if (!canGo) return;
    onSubmit({ id: playlist.id, name: name.trim(), cover: cover, desc: desc.trim() });
  }

  const preview = { id: 'x', name: name || playlist.name || '?', cover: cover };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <View style={[st.screen, { paddingTop: insets.top + 8 }]}>
        <View style={st.top}>
          <TouchableOpacity onPress={close} style={st.topBtn}>
            <Ionicons name="close" size={26} color={t.text} />
          </TouchableOpacity>
          <Text style={st.topTitle}>{isNew ? 'New playlist' : 'Edit playlist'}</Text>
          <TouchableOpacity onPress={go} style={[st.goBtn, !canGo && { opacity: 0.4 }]} disabled={!canGo}>
            <Text style={st.goText}>{isNew ? 'Next' : 'Save'}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: 'center', paddingBottom: insets.bottom + 40 }}>
          <View style={{ marginTop: 18 }}>
            <TouchableOpacity activeOpacity={0.85} onPress={choose}>
              <PlaylistCover playlist={preview} songs={songs} size={box} radius={22} />
              <View style={st.camera}>
                <Ionicons name="camera" size={20} color={t.onAccent} />
              </View>
            </TouchableOpacity>
            {cover ? (
              <TouchableOpacity
                onPress={() => {
                  if (cover !== firstCover.current) deletePlaylistCover(cover);
                  setCover('');
                }}
                style={st.trashBadge}
                activeOpacity={0.8}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="trash-outline" size={18} color="#F87171" />
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 14, paddingHorizontal: 12 }}>
            <TouchableOpacity onPress={findPictures} style={[st.pill, { margin: 4 }]} activeOpacity={0.8}>
              <Ionicons name="globe-outline" size={16} color={t.text} />
              <Text style={st.pillText}>Find pictures</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={choose} style={[st.pill, { margin: 4 }]} activeOpacity={0.8}>
              <Ionicons name="image-outline" size={16} color={t.text} />
              <Text style={st.pillText}>Select from device</Text>
            </TouchableOpacity>
          </View>
          {tip ? <Text style={{ color: t.muted, fontSize: 13, marginTop: 8, paddingHorizontal: 28, textAlign: 'center' }}>{tip}</Text> : null}
          {note ? <Text style={{ color: '#F87171', fontSize: 13, marginTop: 10, paddingHorizontal: 24, textAlign: 'center' }}>{note}</Text> : null}

          <View style={{ alignSelf: 'stretch', paddingHorizontal: 16 }}>
            <TextInput
              style={st.input}
              value={name}
              onChangeText={setName}
              placeholder="Playlist name"
              placeholderTextColor={t.muted}
              autoCorrect={false}
              maxLength={60}
              returnKeyType="done"
              onSubmitEditing={go}
            />
            <TextInput
              style={[st.input, { marginTop: 12, minHeight: 92, fontSize: 15, textAlignVertical: 'top' }]}
              value={desc}
              onChangeText={(v) => setDesc(String(v).replace(/\s*\n\s*/g, ' ').slice(0, PLAYLIST_DESC_MAX))}
              placeholder="Description (optional)"
              placeholderTextColor={t.muted}
              multiline
              maxLength={PLAYLIST_DESC_MAX}
            />
            <Text style={[st.hint, { textAlign: 'right', marginRight: 4 }]}>{desc.length + ' / ' + PLAYLIST_DESC_MAX}</Text>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

// ---------- Moving one song inside a playlist ----------
// Shown at the bottom of a playlist page after a short press on a song. Up / Down move the song one place (hold to go
// faster), or type the number you want it at. pos = its place now (1 = first), total = songs in the playlist.
export function MoveBar({ bottom, pos, total, onUp, onDown, onGoTo }) {
  const { t } = useTheme();
  const st = useMemo(() => makeStyles(t), [t]);
  const [text, setText] = useState(String(pos));
  const [focus, setFocus] = useState(false);
  const cb = useRef({});
  cb.current = { onUp: onUp, onDown: onDown };
  const timers = useRef({ a: null, b: null });

  useEffect(() => {
    if (!focus) setText(String(pos));
  }, [pos, focus]);

  function stop() {
    if (timers.current.a) clearTimeout(timers.current.a);
    if (timers.current.b) clearInterval(timers.current.b);
    timers.current.a = null;
    timers.current.b = null;
  }
  useEffect(() => stop, []);

  // one move at once, and while the button stays pressed it keeps moving
  function hold(dir) {
    stop();
    const fire = () => (dir < 0 ? cb.current.onUp() : cb.current.onDown());
    fire();
    timers.current.a = setTimeout(() => {
      timers.current.b = setInterval(fire, 110);
    }, 380);
  }

  function apply() {
    const n = parseInt(text, 10);
    if (isFinite(n)) onGoTo(Math.max(1, Math.min(total, n)));
    else setText(String(pos));
  }

  // a small bar that slides up (no title, no Done: tap the selected song again or go back to leave)
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [enter]);

  const typed = parseInt(text, 10);
  const changed = focus && isFinite(typed) && typed !== pos;
  const circle = (icon, dir, off) => (
    <TouchableOpacity
      activeOpacity={0.6}
      onPressIn={() => hold(dir)}
      onPressOut={stop}
      style={[st.moveBtn, off && { opacity: 0.35 }]}
    >
      <Ionicons name={icon} size={22} color={t.text} />
    </TouchableOpacity>
  );

  return (
    <View pointerEvents="box-none" style={[st.moveWrap, { bottom: bottom }]}>
      <Animated.View
        style={[
          st.moveBar,
          { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] },
        ]}
      >
        {circle('chevron-up', -1, pos <= 1)}
        <TextInput
          style={st.moveInput}
          value={text}
          onChangeText={(v) => setText(String(v).replace(/[^0-9]/g, '').slice(0, 5))}
          keyboardType="number-pad"
          selectTextOnFocus
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false);
            apply();
          }}
          onSubmitEditing={apply}
          maxLength={5}
        />
        <Text style={{ color: t.muted, fontSize: 14, fontWeight: '700', marginHorizontal: 8 }}>{'of ' + total}</Text>
        {changed ? (
          <TouchableOpacity activeOpacity={0.8} onPress={apply} style={st.moveDone}>
            <Text style={st.moveDoneText}>Go</Text>
          </TouchableOpacity>
        ) : null}
        {circle('chevron-down', 1, pos >= total)}
      </Animated.View>
    </View>
  );
}

// ---------- Add one song to a playlist ----------
export function AddToPlaylistSheet({ visible, song, playlists, songsById, onClose, onPick, onNew }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const st = useMemo(() => makeStyles(t), [t]);
  if (!visible || !song) return null;

  const rows = playlists.map((p) => ({
    ...p,
    songs: p.songIds.map((id) => songsById[id]).filter(Boolean),
    has: p.songIds.indexOf(song.id) >= 0,
  }));

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]} onPress={onClose} />
        <View style={[st.sheet, { maxHeight: height * 0.7, paddingBottom: insets.bottom + 12 }]}>
          <View style={st.handle} />
          <Text style={st.sheetTitle}>Add to playlist</Text>
          <Text style={st.sheetSub} numberOfLines={1}>
            {song.title}
          </Text>
          <FlatList
            data={rows}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <TouchableOpacity style={st.sheetRow} activeOpacity={0.7} onPress={onNew}>
                <View style={[st.thumb, { backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }]}>
                  <Ionicons name="add" size={26} color={t.onAccent} />
                </View>
                <Text style={[st.sheetRowTitle, { marginLeft: 12 }]}>New playlist</Text>
              </TouchableOpacity>
            }
            renderItem={({ item }) => (
              <TouchableOpacity style={[st.sheetRow, item.has && { opacity: 0.55 }]} activeOpacity={0.7} onPress={() => onPick(item)}>
                <PlaylistCover playlist={{ id: item.id, name: item.name, cover: item.cover }} songs={item.songs} size={46} radius={10} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={st.sheetRowTitle} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={st.sheetRowSub} numberOfLines={1}>
                    {item.has ? 'Already in this playlist' : item.songs.length + (item.songs.length === 1 ? ' song' : ' songs')}
                  </Text>
                </View>
                {item.has ? <Ionicons name="checkmark-circle" size={22} color={t.accent} /> : null}
              </TouchableOpacity>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

// ---------- The long-press song menu (like the iOS touch-and-hold menu) ----------
// rect = where the pressed tile sits on the screen. The rest of the screen blurs, the cover grows a little,
// and Share / Delete / Add to playlist appear on its side.
// Share: the menu fades away and the Spotify-style share screen (ShareSheet) opens. It lives inside this menu, so
// the menu stays until the share screen is closed.
const GROW = 1.07;
const MIN_H = 138; // the grown cover and the options box are always the same height (never shorter than this)
const PANEL_W = 190;

export function SongMenu({ song, rect, onClose, onShare, onDelete, onAdd }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const open = useRef(new Animated.Value(0)).current; // 0 = closed, 1 = open
  const grow = useRef(new Animated.Value(0)).current; // the cover growing
  const closing = useRef(false);
  const [sharing, setSharing] = useState(false); // true while the share screen is open

  const size = rect.w;
  const gap = 14;
  const edge = 8;
  // the cover grows to this height, and the options box is exactly this tall, top and bottom lined up with the cover
  const bigH = Math.max(size * GROW, MIN_H);
  const scale = bigH / size;
  const pad = (bigH - size) / 2; // how far the grown cover sticks out on every side
  const rowH = bigH / 3;

  // where the cover should sit: not under the status bar or the bottom edge
  const topLimit = insets.top + 10;
  const bottomLimit = height - insets.bottom - 14 - bigH;
  const grownTop = Math.max(topLimit, Math.min(rect.y - pad, bottomLimit));
  const ty = grownTop + pad;

  // The cover and the options box are one pair, and the pair always sits exactly in the middle of the screen
  // (never stuck to the left or right edge, never cut off). A tile from the left half keeps the options on its right,
  // a tile from the right half keeps them on its left.
  const panelW = Math.min(PANEL_W, width - edge * 2 - gap - bigH);
  const pairW = bigH + gap + panelW;
  const pairX = Math.round((width - pairW) / 2); // left edge of the pair
  const side = rect.x + size / 2 < width / 2 ? 'right' : 'left';
  const coverX = side === 'right' ? pairX : pairX + panelW + gap; // where the grown cover's left edge lands
  const tx = coverX + pad; // the same spot, for the cover before it grows
  const panelX = side === 'right' ? pairX + bigH + gap : pairX;
  const panelY = grownTop;

  const moveX = tx - rect.x;
  const moveY = ty - rect.y;

  useEffect(() => {
    blurTo(22, 240);
    Animated.parallel([
      Animated.timing(open, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.spring(grow, { toValue: 1, friction: 7, tension: 90, useNativeDriver: true }),
    ]).start();
    return () => {
      blurTo(0, 0);
    };
  }, []);

  function close(then) {
    if (closing.current) return;
    closing.current = true;
    blurTo(0, 180);
    Animated.parallel([
      Animated.timing(open, { toValue: 0, duration: 170, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(grow, { toValue: 0, duration: 170, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => {
      onClose();
      if (then) then();
    });
  }

  // Share: the menu animates away (like when it closes), then the share screen opens on the normal, un-blurred screen
  function openShare() {
    if (closing.current) return;
    closing.current = true;
    blurTo(0, 180);
    Animated.parallel([
      Animated.timing(open, { toValue: 0, duration: 170, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(grow, { toValue: 0, duration: 170, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => setSharing(true));
  }

  const tint = BLUR_AVAILABLE ? (t.isDark ? 'rgba(0,0,0,0.30)' : 'rgba(255,255,255,0.35)') : t.isDark ? 'rgba(0,0,0,0.72)' : 'rgba(255,255,255,0.78)';
  const panelBg = t.isDark ? 'rgba(38,38,40,0.97)' : 'rgba(250,250,252,0.98)';
  const line = t.isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';

  // A plain function that returns the row (NOT a component declared inside this component). A component declared here
  // would be a brand new component on every re-render, so the buttons were torn down and rebuilt each time the app
  // refreshed in the background, and taps on Share / Add / Delete were sometimes lost.
  const row = (key, icon, label, color, onPress, last) => (
    <TouchableOpacity
      key={key}
      activeOpacity={0.6}
      onPress={onPress}
      style={{
        height: rowH,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: line,
      }}
    >
      <Text style={{ flex: 1, color: color, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>
        {label}
      </Text>
      <Ionicons name={icon} size={21} color={color} />
    </TouchableOpacity>
  );

  return (
    <>
      <Modal visible={!sharing} transparent animationType="none" onRequestClose={() => close()} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1 }}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: tint, opacity: open }]}>
            <Pressable style={{ flex: 1 }} onPress={() => close()} />
          </Animated.View>

          {/* the pressed cover: it lifts and grows a tiny bit */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: rect.x,
              top: rect.y,
              width: size,
              height: size,
              borderRadius: 12,
              overflow: 'hidden',
              backgroundColor: t.card,
              elevation: 18,
              shadowColor: '#000',
              shadowOpacity: 0.45,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 10 },
              transform: [
                { translateX: grow.interpolate({ inputRange: [0, 1], outputRange: [0, moveX] }) },
                { translateY: grow.interpolate({ inputRange: [0, 1], outputRange: [0, moveY] }) },
                { scale: grow.interpolate({ inputRange: [0, 1], outputRange: [1, scale] }) },
              ],
            }}
          >
            <Art song={song} size={size} radius={0} />
            <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.82)']} style={tileScrim}>
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '600' }} numberOfLines={1}>
                {song.title}
              </Text>
            </LinearGradient>
          </Animated.View>

          {/* the three options, on the side of the cover */}
          <Animated.View
            style={{
              position: 'absolute',
              left: panelX,
              top: panelY,
              width: panelW,
              height: bigH,
              borderRadius: 14,
              backgroundColor: panelBg,
              overflow: 'hidden',
              elevation: 20,
              shadowColor: '#000',
              shadowOpacity: 0.35,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 8 },
              opacity: open,
              transform: [
                { translateX: open.interpolate({ inputRange: [0, 1], outputRange: [side === 'right' ? -14 : 14, 0] }) },
                { scale: open.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
              ],
            }}
          >
            {row('share', 'share-outline', 'Share', t.text, openShare)}
            {row('add', 'add-circle-outline', 'Add to playlist', t.text, () => close(() => onAdd(song)))}
            {row('delete', 'trash-outline', 'Delete', '#FF5A5F', () => close(() => onDelete(song)), true)}
          </Animated.View>
        </View>
      </Modal>
      {sharing ? <ShareSheet song={song} onClose={onClose} /> : null}
    </>
  );
}

const tileScrim = { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 6, paddingBottom: 5, paddingTop: 22 };

// ---------- Bars shown on the home screen while you pick songs for a playlist ----------
export function PickBar({ top, title, count, canDone, doneLabel, onCancel, onAll, onDone }) {
  const { t, s } = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: top,
        paddingTop: top - 56,
        paddingHorizontal: 12,
        backgroundColor: t.card,
        flexDirection: 'row',
        alignItems: 'center',
        zIndex: 20,
        elevation: 20,
      }}
    >
      <TouchableOpacity style={s.headerBtn} onPress={onCancel}>
        <Ionicons name="close" size={22} color={t.text} />
      </TouchableOpacity>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '800' }} numberOfLines={1}>
          {title}
        </Text>
        <Text style={{ color: t.muted, fontSize: 12 }} numberOfLines={1}>
          {count + (count === 1 ? ' song selected' : ' songs selected')}
        </Text>
      </View>
      <TouchableOpacity onPress={onAll} style={{ paddingHorizontal: 12, height: 38, justifyContent: 'center' }}>
        <Text style={{ color: t.accent, fontSize: 14, fontWeight: '800' }}>All</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={onDone}
        disabled={!canDone}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 16,
          height: 38,
          borderRadius: 19,
          backgroundColor: t.accent,
          opacity: canDone ? 1 : 0.4,
        }}
      >
        <Ionicons name="checkmark" size={18} color={t.onAccent} />
        <Text style={{ color: t.onAccent, fontSize: 14, fontWeight: '800' }}>{doneLabel}</Text>
      </TouchableOpacity>
    </View>
  );
}

// The songs you ticked, always on screen (even when your search hides them in the list). Tap one to un-tick it.
export function PickTray({ bottom, songs, onRemove }) {
  const { t } = useTheme();
  const ref = useRef(null);
  const count = songs.length;
  const lastCount = useRef(count);
  useEffect(() => {
    // a newly ticked song slides into view at the end
    if (count > lastCount.current && ref.current) {
      try {
        ref.current.scrollToEnd({ animated: true });
      } catch (e) {}
    }
    lastCount.current = count;
  }, [count]);
  if (count === 0) return null;
  return (
    <View
      style={{
        position: 'absolute',
        left: 10,
        right: 10,
        bottom: bottom,
        height: 64,
        borderRadius: 20,
        backgroundColor: t.card,
        borderWidth: 1,
        borderColor: t.track,
        flexDirection: 'row',
        alignItems: 'center',
        zIndex: 15,
        elevation: 16,
      }}
    >
      <View style={{ paddingLeft: 14, paddingRight: 6, alignItems: 'center' }}>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>{count}</Text>
        <Text style={{ color: t.muted, fontSize: 10, fontWeight: '700' }}>PICKED</Text>
      </View>
      <FlatList
        ref={ref}
        horizontal
        data={songs}
        keyExtractor={(item) => item.id}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 6 }}
        renderItem={({ item }) => (
          <TouchableOpacity activeOpacity={0.8} onPress={() => onRemove(item.id)} style={{ marginHorizontal: 4 }}>
            <Art song={item} size={46} radius={10} />
            <View
              style={{
                position: 'absolute',
                top: -5,
                right: -5,
                width: 18,
                height: 18,
                borderRadius: 9,
                backgroundColor: t.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="close" size={12} color={t.onAccent} />
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

// ---------- A small message at the bottom ----------
export function Toast({ text, bottom }) {
  const { t } = useTheme();
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!text) return undefined;
    fade.setValue(0);
    Animated.sequence([
      Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.delay(1700),
      Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }),
    ]).start();
    return undefined;
  }, [text]);
  if (!text) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 24,
        right: 24,
        bottom: bottom,
        alignItems: 'center',
        zIndex: 60,
        elevation: 60,
        opacity: fade,
      }}
    >
      <View style={{ backgroundColor: t.text, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 22, maxWidth: '100%' }}>
        <Text style={{ color: t.bg, fontSize: 14, fontWeight: '700' }} numberOfLines={2}>
          {text}
        </Text>
      </View>
    </Animated.View>
  );
}

function makeStyles(t) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, marginBottom: 8 },
    topBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    topTitle: { color: t.text, fontSize: 18, fontWeight: '800' },
    goBtn: { backgroundColor: t.accent, paddingHorizontal: 18, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
    goText: { color: t.onAccent, fontSize: 14, fontWeight: '800' },
    trashBadge: {
      position: 'absolute',
      right: -6,
      top: -6,
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: t.card,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 3,
      borderColor: t.bg,
      elevation: 3,
    },
    camera: {
      position: 'absolute',
      right: -6,
      bottom: -6,
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: t.accent,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 3,
      borderColor: t.bg,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: t.card,
      borderRadius: 20,
      paddingHorizontal: 14,
      height: 38,
    },
    pillText: { color: t.text, fontSize: 14, fontWeight: '700' },
    input: {
      backgroundColor: t.card,
      color: t.text,
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 14,
      fontSize: 17,
      marginTop: 26,
    },
    hint: { color: t.muted, fontSize: 12, marginTop: 10, marginLeft: 4 },
    moveWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 40 },
    moveBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.card,
      borderRadius: 28,
      borderWidth: 1,
      borderColor: t.track,
      paddingHorizontal: 8,
      paddingVertical: 6,
      elevation: 14,
    },
    moveDone: { backgroundColor: t.accent, borderRadius: 16, height: 32, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
    moveDoneText: { color: t.onAccent, fontSize: 13, fontWeight: '800' },
    moveBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: t.track, alignItems: 'center', justifyContent: 'center' },
    moveInput: {
      minWidth: 54,
      height: 36,
      borderRadius: 10,
      backgroundColor: t.bg,
      color: t.text,
      fontSize: 17,
      fontWeight: '800',
      textAlign: 'center',
      paddingVertical: 0,
      paddingHorizontal: 8,
      marginLeft: 8,
    },
    sheet: { backgroundColor: t.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 10 },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: t.track, marginBottom: 12 },
    sheetTitle: { color: t.text, fontSize: 18, fontWeight: '800', paddingHorizontal: 20 },
    sheetSub: { color: t.muted, fontSize: 13, paddingHorizontal: 20, marginTop: 2, marginBottom: 8 },
    sheetRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8 },
    thumb: { width: 46, height: 46, borderRadius: 10 },
    sheetRowTitle: { color: t.text, fontSize: 16, fontWeight: '700' },
    sheetRowSub: { color: t.muted, fontSize: 12, marginTop: 2 },
  });
}
