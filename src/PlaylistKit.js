// Playlists for the home screen: the Playlists tab tiles, the create / edit sheet, the "add to playlist" chooser,
// the bar shown while picking songs, and the iOS-style press menu (blurred screen, the cover grows a little, three actions beside it).
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  Modal,
  Pressable,
  TextInput,
  FlatList,
  Animated,
  Easing,
  StyleSheet,
  BackHandler,
  Alert,
  Dimensions,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { Art } from './ui';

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
let Picker = null;
try {
  Picker = require('expo-image-picker');
} catch (e) {
  Picker = null;
}
let Shot = null;
try {
  Shot = require('react-native-view-shot');
} catch (e) {
  Shot = null;
}
let Sharing = null;
try {
  Sharing = require('expo-sharing');
} catch (e) {
  Sharing = null;
}

// ---------- helpers used by App.js ----------

// A small picture of the screen, used as the blurred background of the press menu. null if it is not possible.
export async function captureShot(ref) {
  try {
    if (!Shot || !ref || !ref.current) return null;
    const d = Dimensions.get('window');
    const job = Shot.captureRef(ref.current, {
      format: 'jpg',
      quality: 0.5,
      result: 'tmpfile',
      width: Math.round(d.width * 0.4),
      height: Math.round(d.height * 0.4),
    });
    return await Promise.race([job, new Promise((r) => setTimeout(() => r(null), 600))]);
  } catch (e) {
    return null;
  }
}

// Shares the real song file (a copy goes to the cache first, because Android only shares file:// paths)
export async function shareSong(song) {
  if (!Sharing || !FS) throw new Error('Sharing is not in this build yet.');
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(song.filename || '') || [])[1] || 'mp3';
  const base = String(song.title || 'song').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'song';
  const dest = FS.cacheDirectory + base + '.' + ext;
  try {
    await FS.deleteAsync(dest, { idempotent: true });
  } catch (e) {}
  await FS.copyAsync({ from: song.uri, to: dest });
  await Sharing.shareAsync(dest, { mimeType: 'audio/*', dialogTitle: 'Share song' });
}

// ---------- cover pictures ----------
export function PlaylistCover({ cover, songs, size, radius = 16 }) {
  const { t } = useTheme();
  const list = songs || [];
  const box = { width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: t.card };
  if (cover) return <Image source={{ uri: cover }} style={box} resizeMode="cover" />;
  if (list.length >= 4) {
    const h = size / 2;
    return (
      <View style={[box, { flexDirection: 'row', flexWrap: 'wrap' }]}>
        {list.slice(0, 4).map((s, i) => (
          <Art key={s.id + ':' + i} song={s} size={h} radius={0} />
        ))}
      </View>
    );
  }
  if (list.length >= 1) return <Art song={list[0]} size={size} radius={radius} />;
  return (
    <View style={[box, { alignItems: 'center', justifyContent: 'center' }]}>
      <Ionicons name="musical-notes" size={Math.round(size * 0.34)} color={t.muted} />
    </View>
  );
}

// the cover at the top of an opened album / artist / playlist page
export function GroupCover({ group, size, radius }) {
  if (group.custom) return <PlaylistCover cover={group.cover} songs={group.songs} size={size} radius={radius} />;
  if (group.songs && group.songs[0]) return <Art song={group.songs[0]} size={size} radius={radius} />;
  return <PlaylistCover cover={null} songs={[]} size={size} radius={radius} />;
}

export function PlaylistTile({ pl, size, onPress }) {
  const { t } = useTheme();
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={() => onPress(pl)} style={{ width: size }}>
      <PlaylistCover cover={pl.cover} songs={pl.songs} size={size} radius={18} />
      <Text style={{ color: t.text, fontSize: 15, fontWeight: '800', marginTop: 8 }} numberOfLines={1}>
        {pl.title}
      </Text>
      <Text style={{ color: t.muted, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
        {pl.songs.length + (pl.songs.length === 1 ? ' song' : ' songs')}
      </Text>
    </TouchableOpacity>
  );
}

// ---------- create / edit sheet ----------
export function PlaylistSheet({ sheet, onClose, onSave, onPickSongs }) {
  const { t } = useTheme();
  const [name, setName] = useState('');
  const [cover, setCover] = useState(null);

  useEffect(() => {
    if (sheet) {
      setName(sheet.name || '');
      setCover(sheet.cover || null);
    }
  }, [sheet]);

  if (!sheet) return null;
  const isNew = !sheet.id;
  const hasSongs = (sheet.songIds || []).length > 0;
  const ok = name.trim().length > 0;
  const current = () => ({ id: sheet.id, name: name.trim(), cover: cover, songIds: sheet.songIds || [] });

  async function chooseCover() {
    if (!Picker) {
      Alert.alert('Not available', 'Choosing a photo needs the newest build of the app.');
      return;
    }
    try {
      const r = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
      if (!r || r.canceled || !r.assets || !r.assets.length) return;
      let uri = r.assets[0].uri;
      if (FS && FS.documentDirectory) {
        try {
          const dir = FS.documentDirectory + 'playlist-covers/';
          await FS.makeDirectoryAsync(dir, { intermediates: true });
          const dest = dir + 'c' + Date.now() + '.jpg';
          await FS.copyAsync({ from: uri, to: dest });
          uri = dest;
        } catch (e) {}
      }
      setCover(uri);
    } catch (e) {
      Alert.alert('Could not open your photos', e && e.message ? e.message : 'Try again.');
    }
  }

  const btn = (label, onPress, main, disabled) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        flex: 1,
        height: 48,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: main ? t.accent : t.track,
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ color: main ? t.onAccent : t.text, fontSize: 15, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <View style={{ width: '100%', maxWidth: 380, backgroundColor: t.bg, borderRadius: 24, padding: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, color: t.text, fontSize: 20, fontWeight: '800' }}>{isNew ? 'New playlist' : 'Edit playlist'}</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={t.muted} />
            </Pressable>
          </View>

          <Pressable onPress={chooseCover} style={{ alignSelf: 'center', marginTop: 18 }}>
            <PlaylistCover cover={cover} songs={[]} size={140} radius={22} />
            <View style={{ position: 'absolute', right: 8, bottom: 8, width: 36, height: 36, borderRadius: 18, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="camera" size={19} color={t.onAccent} />
            </View>
          </Pressable>
          <Text style={{ color: t.muted, fontSize: 13, textAlign: 'center', marginTop: 10 }}>
            {cover ? 'Tap to change the cover photo' : 'Tap to choose a cover photo'}
          </Text>
          {cover ? (
            <Pressable onPress={() => setCover(null)} hitSlop={8}>
              <Text style={{ color: t.accent, fontSize: 13, fontWeight: '700', textAlign: 'center', marginTop: 4 }}>Remove photo</Text>
            </Pressable>
          ) : null}

          <TextInput
            style={{ backgroundColor: t.card, color: t.text, borderRadius: 14, paddingHorizontal: 14, height: 48, fontSize: 16, marginTop: 16 }}
            value={name}
            onChangeText={setName}
            placeholder="Playlist name"
            placeholderTextColor={t.muted}
            autoCorrect={false}
            maxLength={60}
          />

          <View style={{ flexDirection: 'row', marginTop: 18 }}>
            {isNew && !hasSongs ? btn('Choose songs', () => onPickSongs(current()), true, !ok) : null}
            {isNew && hasSongs ? (
              <>
                {btn('Add more songs', () => onPickSongs(current()), false, !ok)}
                <View style={{ width: 10 }} />
                {btn('Create', () => onSave(current()), true, !ok)}
              </>
            ) : null}
            {!isNew ? (
              <>
                {btn('Edit songs', () => onPickSongs(current()), false, !ok)}
                <View style={{ width: 10 }} />
                {btn('Save', () => onSave(current()), true, !ok)}
              </>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------- "Add to playlist" chooser ----------
export function PlaylistPicker({ picker, playlists, onClose, onPick, onNew }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  if (!picker) return null;
  const row = (key, left, title, sub, onPress) => (
    <Pressable key={key} onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 18, backgroundColor: pressed ? t.track : 'transparent' })}>
      {left}
      <View style={{ flex: 1, marginLeft: 14 }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }} numberOfLines={1}>
          {title}
        </Text>
        {sub ? (
          <Text style={{ color: t.muted, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} />
        </Pressable>
        <View style={{ maxHeight: '70%', backgroundColor: t.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 16, paddingBottom: insets.bottom + 10 }}>
          <Text style={{ color: t.text, fontSize: 19, fontWeight: '800', marginHorizontal: 18, marginBottom: 8 }}>Add to playlist</Text>
          <FlatList
            data={playlists}
            keyExtractor={(p) => p.id}
            ListHeaderComponent={row(
              'new',
              <View style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="add" size={28} color={t.onAccent} />
              </View>,
              'New playlist',
              null,
              onNew
            )}
            renderItem={({ item }) =>
              row(
                item.id,
                <PlaylistCover cover={item.cover} songs={item.songs} size={52} radius={14} />,
                item.title,
                item.songs.length + (item.songs.length === 1 ? ' song' : ' songs'),
                () => onPick(item)
              )
            }
          />
        </View>
      </View>
    </Modal>
  );
}

// ---------- bar shown while choosing songs for a playlist ----------
export function PickBar({ count, bottom, title, onCancel, onDone, onAll }) {
  const { t } = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom,
        height: 60,
        borderRadius: 22,
        backgroundColor: t.card,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        elevation: 12,
        zIndex: 40,
      }}
    >
      <Pressable onPress={onCancel} hitSlop={8}>
        <Text style={{ color: t.muted, fontSize: 15, fontWeight: '700' }}>Cancel</Text>
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Text style={{ color: t.text, fontSize: 15, fontWeight: '800' }} numberOfLines={1}>
          {count === 0 ? 'Choose songs' : count + (count === 1 ? ' song' : ' songs')}
        </Text>
        <Pressable onPress={onAll} hitSlop={8}>
          <Text style={{ color: t.accent, fontSize: 12.5, fontWeight: '700' }}>Select all shown</Text>
        </Pressable>
      </View>
      <Pressable
        onPress={onDone}
        disabled={count === 0}
        style={{ height: 40, paddingHorizontal: 20, borderRadius: 20, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', opacity: count === 0 ? 0.4 : 1 }}
      >
        <Text style={{ color: t.onAccent, fontSize: 15, fontWeight: '800' }}>{title || 'Done'}</Text>
      </Pressable>
    </View>
  );
}

// ---------- press menu: blurred screen, the cover grows a little, three actions beside it ----------
const MENU_W = 78;
const ITEM_H = 64;

export function PressMenu({ press, onClose, onShare, onAdd, onDelete }) {
  const { t } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const p = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const pressRef = useRef(press);
  pressRef.current = press;

  useEffect(() => {
    if (!press) return undefined;
    closing.current = false;
    p.setValue(0);
    Animated.spring(p, { toValue: 1, friction: 9, tension: 55, useNativeDriver: true }).start();
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [press]);

  if (!press) return null;

  function close(after) {
    if (closing.current) return;
    closing.current = true;
    const cur = pressRef.current;
    Animated.timing(p, { toValue: 0, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
      onClose();
      if (after) after(cur);
    });
  }

  const r = press.rect;
  const small = r.w < 100;
  const grow = r.w < 70 ? 1.4 : r.w < 110 ? 1.2 : 1.08;
  const pad = ((grow - 1) * r.w) / 2;
  const menuH = ITEM_H * 3 + 12;
  let mx = r.x + r.w + pad + 12;
  let dir = 1;
  if (mx + MENU_W > width - 8) {
    mx = r.x - pad - 12 - MENU_W;
    dir = -1;
  }
  mx = Math.max(8, Math.min(width - MENU_W - 8, mx));
  const my = Math.max(insets.top + 8, Math.min(height - insets.bottom - menuH - 8, r.y - ((grow - 1) * r.h) / 2));

  const fade = p.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  const scale = p.interpolate({ inputRange: [0, 1], outputRange: [1, grow] });
  const menuX = p.interpolate({ inputRange: [0, 1], outputRange: [-dir * 14, 0] });
  const menuScale = p.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1], extrapolate: 'clamp' });

  const item = (icon, label, color, fn, last) => (
    <Pressable
      key={label}
      onPress={() => close(fn)}
      style={({ pressed }) => ({
        height: ITEM_H,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? 'rgba(255,255,255,0.12)' : 'transparent',
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.18)',
      })}
    >
      <Ionicons name={icon} size={24} color={color} />
      <Text style={{ color: color, fontSize: 11.5, fontWeight: '700', marginTop: 4 }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 200, elevation: 200 }]}>
      {/* the screen behind, blurred (falls back to just darker if a picture of the screen could not be taken) */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        {press.shot ? <Image source={{ uri: press.shot }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={11} /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: press.shot ? 'rgba(0,0,0,0.30)' : 'rgba(0,0,0,0.72)' }]} />
      </Animated.View>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} />

      {/* the chosen cover, a little bigger */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: r.x,
          top: r.y,
          width: r.w,
          height: r.h,
          transform: [{ scale }],
          borderRadius: small ? 12 : 12,
          overflow: 'hidden',
          elevation: 24,
          backgroundColor: t.card,
        }}
      >
        <Art song={press.song} size={r.w} radius={0} />
      </Animated.View>

      {/* the three actions, beside it */}
      <Animated.View
        style={{
          position: 'absolute',
          left: mx,
          top: my,
          width: MENU_W,
          borderRadius: 22,
          overflow: 'hidden',
          backgroundColor: 'rgba(32,32,34,0.94)',
          opacity: fade,
          transform: [{ translateX: menuX }, { scale: menuScale }],
          elevation: 26,
        }}
      >
        {item('share-outline', 'Share', '#FFFFFF', onShare)}
        {item('add-circle-outline', 'Playlist', '#FFFFFF', onAdd)}
        {item(press.plId ? 'remove-circle-outline' : 'trash-outline', press.plId ? 'Remove' : 'Delete', '#FF6B6B', onDelete, true)}
      </Animated.View>
    </View>
  );
}
