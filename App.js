import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  StatusBar,
  ActivityIndicator,
  Linking,
  Alert,
  useWindowDimensions,
  BackHandler,
  Keyboard,
  AppState,
  PanResponder,
  Animated,
  Easing,
  DeviceEventEmitter,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import TrackPlayer from 'react-native-track-player';
import * as Engine from './src/audioEngine';

import { ThemeContext, getTheme, makeStyles, useTheme } from './src/theme';
import * as Lib from './src/library';
import * as Collections from './src/collections';
import * as Sizes from './src/sizes';
import { sortByMode, SORT_MODES, hasReleaseYear } from './src/utils';
import {
  Art,
  SongRow,
  SongTile,
  MiniPlayer,
  ROW_H,
} from './src/ui';
import NowPlaying from './src/NowPlaying';
import EditSong from './src/EditSong';
import FastScroll from './src/FastScroll';
import {
  PlaylistEditor,
  PlaylistTile,
  PlaylistCover,
  CoverFlight,
  AddToPlaylistSheet,
  SongMenu,
  PickBar,
  PickTray,
  MoveBar,
  Toast,
  deletePlaylistCover,
  PLAYLIST_DESC_MAX,
} from './src/PlaylistUI';
import * as SongTools from './src/songTools';
import { clearEdit } from './src/edits';
import DynamicIsland from './src/DynamicIsland';
import SettingsScreen from './src/SettingsScreen';
import * as ForYouStore from './src/foryou/store';
import * as ForYouEnrich from './src/foryou/enrich';
import { buildMixes } from './src/foryou/engine';
import { MixTile, ForYouHeader } from './src/foryou/ForYouUI';
import * as FirstRun from './src/firstRun';
import PrepScreen from './src/PrepScreen';
import Onboarding, { isOnboardingDone } from './src/Onboarding';
import { tr, setLanguage } from './src/i18n';

// Lets the phone's media notification / island control the player, even with the screen off
TrackPlayer.registerPlaybackService(() => Engine.playbackService);

const PAD = 16;
const GAP = 12;
const GRID_GAP = 2; // tiny gap between grid tiles, none at the screen edges

const TABS = [
  { key: 'songs', label: 'Songs', icon: 'musical-notes' },
  { key: 'playlists', label: 'Playlists', icon: 'albums' },
  { key: 'favs', label: 'Favorites', icon: 'heart' },
  { key: 'foryou', label: 'For You', icon: 'sparkles' },
];

// The tab bar. Text only, so the tabs fit on one line.
function TabBar({ items, value, onChange }) {
  const { t, s } = useTheme();
  return (
    <View style={s.segment}>
      {items.map((it) => {
        const on = value === it.key;
        return (
          <TouchableOpacity
            key={it.key}
            style={[s.segItem, { paddingHorizontal: 0 }, on && { backgroundColor: t.accent }]}
            onPress={() => onChange(it.key)}
            activeOpacity={0.8}
          >
            <Text style={[s.segText, { fontSize: 12 }, on && { color: t.onAccent }]} numberOfLines={1}>
              {tr(it.label)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// Mixes a list into a random order. If firstId is given, that song goes first.
// If avoidFirstId is given (the song that just played), the new order never starts with it.
function shuffleList(list, firstId, avoidFirstId) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  if (firstId !== null && firstId !== undefined) {
    const at = arr.findIndex((x) => x.id === firstId);
    if (at > 0) {
      const item = arr.splice(at, 1)[0];
      arr.unshift(item);
    }
  } else if (avoidFirstId !== null && avoidFirstId !== undefined && arr.length > 1 && arr[0].id === avoidFirstId) {
    const j = 1 + Math.floor(Math.random() * (arr.length - 1));
    const tmp = arr[0];
    arr[0] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function MusicApp({ settings, updateSettings }) {
  const { t, s } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [permission, setPermission] = useState('checking'); // checking | granted | denied
  const [loading, setLoading] = useState(false);
  const [songs, setSongs] = useState([]);
  const [sizes, setSizes] = useState({}); // song id -> file size
  const [scan, setScan] = useState(null); // { done, total } while reading song details
  const [errorText, setErrorText] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('songs');
  const [openGroup, setOpenGroup] = useState(null); // { type, key }
  const [queue, setQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editSong, setEditSong] = useState(null);
  const [favs, setFavs] = useState(() => new Set()); // favorite song ids (saved inside the app only)
  const [playlists, setPlaylists] = useState([]); // your playlists: [{ id, name, cover, desc, songIds }] (saved inside the app only)
  const [playlistEditor, setPlaylistEditor] = useState(null); // null, or { id, name, cover, preIds } (name + cover photo screen)
  const [picking, setPicking] = useState(null); // null, or { mode: 'new' | 'edit', id, name, cover }: choosing songs on the home screen
  const [picked, setPicked] = useState([]); // the song ids picked so far (kept while you search)
  const [songMenu, setSongMenu] = useState(null); // null, or { song, rect }: the long-press menu on a cover
  const [addTo, setAddTo] = useState(null); // null, or the song that is being added to a playlist
  const [toast, setToast] = useState({ text: '', n: 0 });
  const [plMenu, setPlMenu] = useState(false); // the three-dot menu on a playlist page
  const [moveId, setMoveId] = useState(null); // null, or the id of the song being moved inside the open playlist
  const groupListRef = useRef(null); // the song list of the open playlist page
  const pageRefs = useRef({}); // the song list of every drawn page (by playlist key)
  const closeGroupRef = useRef(null); // closes the open playlist page with its animation
  const groupScrollY = useRef(0); // how far that list is scrolled
  const groupHeadH = useRef(0); // height of the cover / title block above the songs
  const songsByIdRef = useRef({}); // always the latest songsById (for the move buttons that repeat while held)
  const [forYouStamp, setForYouStamp] = useState(0); // changes each time the For You tab is opened, so the playlists are rebuilt then
  const [refreshNo, setRefreshNo] = useState(0); // the Refresh button mixes the playlists again
  const [enrichTick, setEnrichTick] = useState(0); // lets the page show the online learning progress
  const [firstRun, setFirstRun] = useState(false); // true only the very first time: shows the Preparing screen
  const [prepPhase, setPrepPhase] = useState('find'); // find | read | finish
  const firstRunRef = useRef(false);
  const [onboard, setOnboard] = useState(false); // true while the first-time welcome tour is on screen (after the Preparing screen)
  const onboardSeenRef = useRef(true); // true = the tour was already shown, so it never shows again
  const onboardBackRef = useRef(null); // the tour's own back-button handler

  const originalRef = useRef([]); // the song order before shuffle was turned on
  const scanRef = useRef(0);
  const playingIdRef = useRef(null);
  const listRef = useRef(null);
  const fastRef = useRef(null);
  const volumeRef = useRef(1);
  const favsRef = useRef(new Set());
  const lastMixRef = useRef(null);
  const playlistsRef = useRef([]);
  const deletingRef = useRef(false); // true while a song delete is running (so two deletes can never overlap)

  const player = Engine.player;
  const status = Engine.usePlayerStatus();

  // Every song by id. The versions inside a bundle are included too (the bundle's own entry wins for the first version).
  const songsById = useMemo(() => {
    const m = {};
    for (const sg of songs) {
      if (sg.versions) for (const v of sg.versions) m[v.id] = v;
    }
    for (const sg of songs) m[sg.id] = sg;
    return m;
  }, [songs]);

  const queued = currentIndex >= 0 ? queue[currentIndex] : null;
  const current = queued ? songsById[queued.id] || queued : null;
  favsRef.current = favs;

  // ---------- Learning from your listening (feeds the For You tab; never changes your songs) ----------
  const listenRef = useRef({ id: null, started: 0, dur: 0, max: 0 });
  const curKey = current ? current.bundleId || current.id : null;
  useEffect(() => {
    const r = listenRef.current;
    if (r.id && r.id === curKey) {
      r.max = Math.max(r.max, status.currentTime || 0);
      if (status.duration > 0) r.dur = status.duration;
    }
  }, [status.currentTime]);
  useEffect(() => {
    const r = listenRef.current;
    if (r.id === curKey) return;
    if (r.id) {
      // listened to half of it (or a minute) = a play. Left in the first moments = a skip.
      const dur = r.dur > 0 ? r.dur : 0;
      if (dur > 0 && (r.max >= Math.min(dur * 0.5, 60) || r.max >= dur - 3)) ForYouStore.recordListen(r.id, 'play', r.started);
      else if (r.max < Math.min(20, dur * 0.3 || 20)) ForYouStore.recordListen(r.id, 'skip', r.started);
    }
    listenRef.current = { id: curKey, started: Date.now(), dur: current ? current.duration || 0 : 0, max: 0 };
  }, [curKey]);

  // Saves what was learned when the app goes to the background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') ForYouStore.flushNow();
    });
    return () => sub.remove();
  }, []);

  // Asks the internet about your artists in the background, once songs are read. Skips quietly when offline.
  useEffect(() => {
    if (songs.length === 0 || scan) return undefined;
    const timer = setTimeout(() => {
      const count = new Map();
      for (const sg of songs) {
        const k = ForYouEnrich.artistKeyOf(sg.artist);
        if (!k) continue;
        const e = count.get(k);
        if (e) e.n++;
        else count.set(k, { name: sg.artist, n: 1 });
      }
      const names = Array.from(count.values())
        .sort((a, b) => b.n - a.n)
        .map((x) => x.name);
      ForYouEnrich.enrichArtists(names, () => setEnrichTick((n) => n + 1)).catch(() => {});
    }, 6000);
    return () => clearTimeout(timer);
  }, [songs.length, scan === null]);

  // The For You tab is rebuilt every time it is opened
  useEffect(() => {
    if (tab === 'foryou') setForYouStamp(Date.now());
  }, [tab]);

  // While you pick songs for a playlist, the floating + (tools) button of the build is hidden
  useEffect(() => {
    DeviceEventEmitter.emit('musicPickMode', !!picking);
  }, [!!picking]);
  useEffect(
    () => () => {
      DeviceEventEmitter.emit('musicPickMode', false);
    },
    []
  );

  // The floating button of the build (bottom right) is only for the Songs tab ('plus'), turns into "New" on the Playlists tab,
  // and is gone on every other screen (an opened playlist, For You, Favourites, picking songs ...)
  const fabMode = firstRun || onboard || picking || openGroup ? 'none' : tab === 'songs' ? 'plus' : tab === 'playlists' ? 'new' : 'none';
  useEffect(() => {
    try {
      global.__musicFabMode = fabMode;
    } catch (e) {}
    DeviceEventEmitter.emit('musicFabMode', fabMode);
  }, [fabMode]);
  const newPlaylistRef = useRef(null);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('musicNewPlaylist', () => {
      if (newPlaylistRef.current) newPlaylistRef.current();
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    setPlMenu(false);
    setMoveId(null);
  }, [openGroup]);

  // ---------- Start up ----------
  useEffect(() => {
    (async () => {
      try {
        await Engine.setupAudio();
      } catch (e) {}
      try {
        const c = await Collections.loadCollections();
        setFavs(c.favs);
        playlistsRef.current = c.playlists;
        setPlaylists(c.playlists);
      } catch (e) {}
      try {
        setSizes(await Sizes.loadSizes());
      } catch (e) {}
      try {
        await ForYouStore.loadForYouData();
        setRefreshNo(ForYouStore.getMeta().refresh || 0);
      } catch (e) {}
      await Lib.loadCaches();
      try {
        const need = await FirstRun.needsSetup();
        firstRunRef.current = need;
        if (need) onboardSeenRef.current = await isOnboardingDone();
        setFirstRun(need);
      } catch (e) {}
      await ensurePermission();
    })();
  }, []);

  // Safety: the Preparing screen can never stay longer than 2 minutes
  useEffect(() => {
    if (!firstRun) return undefined;
    const timer = setTimeout(() => endSetup(false), 120000);
    return () => clearTimeout(timer);
  }, [firstRun]);

  // ---------- Search box focus ----------
  // There are two search boxes (the one in the header and the one in the sliding bar).
  // dismissSearch takes the focus away from both, so the keyboard closes and the cursor stops blinking.
  const headerSearchRef = useRef(null);
  const barSearchRef = useRef(null);
  const searchFocus = useRef(false);
  const dismissSearch = useCallback(() => {
    [headerSearchRef, barSearchRef].forEach((r) => {
      const el = r.current;
      try {
        if (el && el.isFocused && el.isFocused()) el.blur();
      } catch (e) {}
    });
    searchFocus.current = false;
  }, []);

  // If the keyboard gets closed some other way (for example the phone's back gesture), the box must not stay focused
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', dismissSearch);
    return () => sub.remove();
  }, [dismissSearch]);

  // Whenever something opens on top of the home screen (player, editor, settings, playlist page),
  // the search box lets go of the focus, so the keyboard does not pop up again when you come back
  useEffect(() => {
    if (playerOpen || editSong || playlistEditor || sheetOpen || openGroup || songMenu || addTo) dismissSearch();
  }, [playerOpen, editSong, playlistEditor, sheetOpen, openGroup, songMenu, addTo, dismissSearch]);

  // Android back button: closes Settings, stops picking songs (first it clears the search, if you typed one),
  // closes the playlist page, or undoes the current search (clears the search and goes back to the normal home screen)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onboard) {
        if (onboardBackRef.current) onboardBackRef.current();
        else setOnboard(false);
        return true;
      }
      if (sheetOpen) {
        setSheetOpen(false);
        return true;
      }
      if (picking) {
        if (query.length > 0) {
          dismissSearch();
          setQuery('');
        } else {
          cancelPicking();
        }
        return true;
      }
      if (moveId) {
        setMoveId(null); // first the "move a song" bar closes, then the playlist
        return true;
      }
      if (openGroup) {
        if (closeGroupRef.current) closeGroupRef.current();
        else setOpenGroup(null);
        return true;
      }
      if (query.length > 0) {
        dismissSearch();
        setQuery('');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [openGroup, picking, sheetOpen, query, dismissSearch, moveId, onboard]);

  async function ensurePermission() {
    try {
      const ok = await Lib.ensureMediaPermission();
      if (ok) {
        setPermission('granted');
        Lib.requestNotificationPermission();
        loadSongs();
      } else {
        setPermission('denied');
      }
    } catch (e) {
      setErrorText('Permission problem: ' + (e && e.message ? e.message : String(e)));
      setPermission('denied');
    }
  }

  // Ends the first-time Preparing screen. save = remember that it was done, so it never shows again.
  function endSetup(save) {
    if (!firstRunRef.current) return;
    firstRunRef.current = false;
    if (save) FirstRun.markSetupDone();
    setFirstRun(false);
    if (!onboardSeenRef.current) setOnboard(true); // the welcome tour comes right after the Preparing screen
  }

  async function loadSongs() {
    const myScan = ++scanRef.current;
    setLoading(true);
    setErrorText('');
    setScan(null);
    if (firstRunRef.current) setPrepPhase('find');
    let list = [];
    try {
      list = await Lib.scanSongs();
      setSongs(list);
      if (list.length === 0) {
        setErrorText('The phone returned 0 audio files. Tap "Scan again" or check the music permission.');
      }
    } catch (e) {
      setErrorText('Could not read songs: ' + (e && e.message ? e.message : String(e)));
    }
    setLoading(false);

    if (list.length > 0) {
      if (firstRunRef.current) setPrepPhase('read');
      const out = await Lib.enrichSongs(
        list,
        () => scanRef.current !== myScan,
        (partial, done, total) => {
          if (scanRef.current === myScan) {
            setSongs(partial);
            setScan({ done, total });
          }
        }
      );
      if (scanRef.current === myScan) {
        setSongs(out);
        setScan(null);
        const missing = out.filter((x) => !x.hasMeta).length;
        if (missing > 0 && Lib.getDiagnostics().metaOk + Lib.getDiagnostics().metaJs === 0) {
          setErrorText('Artist, album and cover info could not be read. Open Settings > Library info to see why.');
        }
      }
      // File sizes (for "Largest first / Smallest first"), read quietly in the background
      const sizesJob = Sizes.fillSizes(list, () => scanRef.current !== myScan, (m) => setSizes(m));
      if (firstRunRef.current) {
        // first time only: finish this work behind the Preparing screen, so the app is smooth when it opens
        setPrepPhase('finish');
        try {
          await sizesJob;
        } catch (e) {}
        await new Promise((r) => setTimeout(r, 700));
        endSetup(true);
      }
    } else {
      endSetup(false);
    }
  }

  async function rescan() {
    setSheetOpen(false);
    await Lib.clearCaches();
    setSongs([]);
    loadSongs();
  }

  // ---------- Favorites ----------
  const toggleFav = useCallback((id) => {
    setFavs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      Collections.saveFavs(next);
      return next;
    });
  }, []);

  // ---------- Playlists ----------
  const playlistGroups = useMemo(
    () =>
      playlists.map((p) => ({
        key: 'pl:' + p.id,
        id: p.id,
        title: p.name,
        sub: '',
        cover: p.cover,
        desc: p.desc || '',
        playlist: true,
        songs: p.songIds.map((id) => songsById[id]).filter(Boolean),
      })),
    [playlists, songsById]
  );

  // Every change to the playlists goes through here, so it is always saved
  function commitPlaylists(update) {
    const next = update(playlistsRef.current);
    playlistsRef.current = next;
    setPlaylists(next);
    Collections.savePlaylists(next);
  }

  songsByIdRef.current = songsById;

  // Moves one song inside a playlist. to = the place it should get (1 = first). Saved at once.
  // Only the songs you can see count for the places; songs that are gone from the phone keep their spot at the end.
  function movePlaylistSong(plId, songId, to) {
    const pl = playlistsRef.current.find((p) => p.id === plId);
    if (!pl) return;
    const byId = songsByIdRef.current;
    const visible = pl.songIds.filter((id) => byId[id]);
    const from = visible.indexOf(songId);
    if (from < 0) return;
    const target = Math.max(0, Math.min(visible.length - 1, Math.round(to) - 1));
    if (target === from) return;
    const next = visible.slice();
    next.splice(from, 1);
    next.splice(target, 0, songId);
    const hidden = pl.songIds.filter((id) => !byId[id]);
    commitPlaylists((list) => list.map((p) => (p.id === plId ? { ...p, songIds: [...next, ...hidden] } : p)));
    keepRowInView(target);
  }

  // One place up (delta -1) or down (+1), worked out from the saved order each time, so holding the button stays correct
  function nudgePlaylistSong(plId, songId, delta) {
    const pl = playlistsRef.current.find((p) => p.id === plId);
    if (!pl) return;
    const byId = songsByIdRef.current;
    const from = pl.songIds.filter((id) => byId[id]).indexOf(songId);
    if (from < 0) return;
    movePlaylistSong(plId, songId, from + 1 + delta);
  }

  // After a move: scroll only when the moved row would be hidden (behind the top edge or the move bar)
  function keepRowInView(index) {
    const list = groupListRef.current;
    if (!list || typeof list.scrollToOffset !== 'function') return;
    const rowTop = groupHeadH.current + ROW_H * index;
    const viewH = height - insets.top - 56 - 100; // the list area without the top bar and the (small) move bar
    const y = groupScrollY.current;
    if (rowTop < y) list.scrollToOffset({ offset: Math.max(0, rowTop - ROW_H), animated: true });
    else if (rowTop + ROW_H > y + viewH) list.scrollToOffset({ offset: rowTop + ROW_H * 2 - viewH, animated: true });
  }

  function showToast(text) {
    setToast({ text: text, n: Date.now() });
  }

  // song id -> the number it was picked as (1, 2, 3...), shown inside the circle on the cover
  const pickIndex = useMemo(() => {
    const m = {};
    picked.forEach((id, i) => {
      m[id] = i + 1;
    });
    return m;
  }, [picked]);
  const pickedSongs = useMemo(() => picked.map((id) => songsById[id]).filter(Boolean), [picked, songsById]);

  // Step 1 of a new playlist: the name and the cover photo
  function startNewPlaylist(preIds) {
    setPlaylistEditor({ id: null, name: '', cover: '', desc: '', preIds: preIds || [] });
  }
  newPlaylistRef.current = () => startNewPlaylist([]);

  // Step 2: you are taken to the home screen to pick the songs (the songs in preIds are already ticked)
  function beginPicking(info, ids) {
    setPicking(info);
    setPicked(ids || []);
    setOpenGroup(null);
    setQuery('');
    setTab('songs');
  }

  function onEditorSubmit(r) {
    const editor = playlistEditor;
    setPlaylistEditor(null);
    if (r.id) {
      const old = playlistsRef.current.find((p) => p.id === r.id);
      if (old && old.cover && old.cover !== r.cover) deletePlaylistCover(old.cover);
      commitPlaylists((list) => list.map((p) => (p.id === r.id ? { ...p, name: r.name, cover: r.cover, desc: r.desc || '' } : p)));
    } else {
      beginPicking({ mode: 'new', id: null, name: r.name, cover: r.cover, desc: r.desc || '' }, editor ? editor.preIds : []);
    }
  }

  // Tick / un-tick one song. The ticks do not depend on the search, so they stay while you search.
  const togglePick = useCallback((id) => {
    setPicked((prev) => (prev.indexOf(id) >= 0 ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  // "All": ticks every song you can see right now (the ones already ticked stay ticked)
  function pickAllVisible() {
    setPicked((prev) => {
      const have = new Set(prev);
      const add = songList.map((x) => x.id).filter((id) => !have.has(id));
      return add.length > 0 ? [...prev, ...add] : prev;
    });
  }

  function cancelPicking() {
    const p = picking;
    setPicking(null);
    setPicked([]);
    if (p && p.mode === 'new' && p.cover) deletePlaylistCover(p.cover);
    if (p && p.mode === 'edit') {
      setTab('playlists');
      setOpenGroup({ type: 'playlist', key: 'pl:' + p.id });
    }
  }

  function finishPicking() {
    const p = picking;
    if (!p) return;
    if (p.mode === 'new') {
      if (picked.length === 0) return;
      const pl = { id: 'p' + Date.now(), name: p.name, cover: p.cover || '', desc: p.desc || '', songIds: picked };
      commitPlaylists((list) => [...list, pl]);
      setPicking(null);
      setPicked([]);
      setQuery('');
      setTab('playlists');
      showToast('Playlist "' + p.name + '" created');
    } else {
      commitPlaylists((list) => list.map((x) => (x.id === p.id ? { ...x, songIds: picked } : x)));
      setPicking(null);
      setPicked([]);
      setQuery('');
      setTab('playlists');
      setOpenGroup({ type: 'playlist', key: 'pl:' + p.id });
      showToast('Playlist updated');
    }
  }

  function deletePlaylist(id) {
    Alert.alert('Delete this playlist?', 'Only the playlist is removed. The songs stay on your phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const old = playlistsRef.current.find((p) => p.id === id);
          if (old && old.cover) deletePlaylistCover(old.cover);
          commitPlaylists((list) => list.filter((p) => p.id !== id));
          setOpenGroup(null);
        },
      },
    ]);
  }

  // From the long-press menu: put one song in a playlist you already have
  function addSongToPlaylist(pl, song) {
    setAddTo(null);
    if (pl.songIds.indexOf(song.id) >= 0) {
      showToast('Already in "' + pl.name + '"');
      return;
    }
    commitPlaylists((list) => list.map((x) => (x.id === pl.id ? { ...x, songIds: [...x.songIds, song.id] } : x)));
    showToast('Added to "' + pl.name + '"');
  }

  // From the long-press menu: delete the song from the phone (asks first)
  // The song is handed in by the menu (the one that was pressed), never looked up again later.
  function confirmDeleteSong(song) {
    if (!song || deletingRef.current) return;
    const bundle = song.versions && song.versions.length > 1;
    // the file name is shown too, so it can be matched with the name Android shows in its own confirm box
    const fileLine = song.filename ? '\n\nFile: ' + song.filename : '';
    Alert.alert(
      'Delete this song?',
      (bundle
        ? 'The whole bundle file (all ' + song.versions.length + ' versions) will be deleted from your phone.'
        : '"' + song.title + '"' + (song.artist ? ' by ' + song.artist : '') + ' will be deleted from your phone.') +
        fileLine +
        '\n\nAndroid may ask you to confirm. Check that the name it shows is the same. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteSongNow(song) },
      ]
    );
  }

  async function deleteSongNow(song) {
    // one delete at a time: a second one started while Android's confirm box is open could get mixed up with the first
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      await deleteSongNowInner(song);
    } finally {
      deletingRef.current = false;
    }
  }

  async function deleteSongNowInner(song) {
    const res = await SongTools.deleteSongFile(song);
    if (!res.ok) {
      showToast(
        res.reason === 'mismatch'
          ? 'Stopped: the file on the phone is not this song. Nothing was deleted.'
          : 'The song was not deleted'
      );
      return;
    }
    const ids = new Set([song.id]);
    if (song.versions) song.versions.forEach((v) => ids.add(v.id));
    const gone = (x) => !!x && (ids.has(x.id) || (!!x.bundleId && ids.has(x.bundleId)));
    // if it is playing (or waiting in the queue), take it out first
    if (current && gone(current)) {
      try {
        player.pause();
      } catch (e) {}
      setPlayerOpen(false);
      setQueue([]);
      setCurrentIndex(-1);
    } else if (queue.some(gone)) {
      const keep = queue.filter((x) => !gone(x));
      setQueue(keep);
      setCurrentIndex(queued ? keep.findIndex((x) => x.id === queued.id) : -1);
    }
    setSongs((prev) => prev.filter((x) => !gone(x)));
    commitPlaylists((list) => list.map((p) => ({ ...p, songIds: p.songIds.filter((id) => !ids.has(id)) })));
    setFavs((prev) => {
      let changed = false;
      const next = new Set(prev);
      ids.forEach((id) => {
        if (next.delete(id)) changed = true;
      });
      if (!changed) return prev;
      Collections.saveFavs(next);
      return next;
    });
    try {
      clearEdit(song.id);
    } catch (e) {}
    showToast('Song deleted');
  }

  // ---------- Lists ----------
  const sortMode = SORT_MODES.some((m) => m.key === settings.sort) ? settings.sort : 'az';
  const sizeDep = sortMode === 'largest' || sortMode === 'smallest' ? sizes : null;

  const sorted = useMemo(() => sortByMode(songs, sortMode, sizes), [songs, sortMode, sizeDep]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    const hit = (x) =>
      x.title.toLowerCase().includes(q) ||
      x.artist.toLowerCase().includes(q) ||
      x.album.toLowerCase().includes(q) ||
      x.genre.toLowerCase().includes(q) ||
      (x.versionLabel || '').toLowerCase().includes(q);
    // A match inside a bundle (an edit, a remix...) shows the bundle's main song, never the version itself
    return sorted.filter((x) => hit(x) || (x.versions && x.versions.some(hit)));
  }, [sorted, query]);

  const favSongs = useMemo(() => filtered.filter((x) => favs.has(x.id)), [filtered, favs]);

  // The songs shown on the current tab (Songs or Favorites)
  const songList = tab === 'favs' ? favSongs : filtered;

  const visiblePlaylists = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return playlistGroups;
    return playlistGroups.filter((g) => g.title.toLowerCase().includes(q));
  }, [playlistGroups, query]);

  // The For You playlists (worked out from your songs, your listening and what the internet knows about your artists)
  const mixes = useMemo(() => {
    if (forYouStamp === 0) return [];
    try {
      return buildMixes(songs, favsRef.current, { refresh: refreshNo });
    } catch (e) {
      return [];
    }
  }, [forYouStamp, songs, refreshNo]);

  useEffect(() => {
    if (tab === 'foryou' && mixes.length > 0) ForYouStore.markShown(mixes.map((m) => m.mixId));
  }, [mixes, tab]);

  const visibleMixes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mixes;
    return mixes.filter((m) => m.title.toLowerCase().includes(q) || m.sub.toLowerCase().includes(q));
  }, [mixes, query]);

  const openedGroup = useMemo(() => {
    if (!openGroup) return null;
    if (openGroup.type === 'mix') {
      const found = mixes.find((g) => g.key === openGroup.key);
      if (found) lastMixRef.current = found;
      return found || (lastMixRef.current && lastMixRef.current.key === openGroup.key ? lastMixRef.current : null);
    }
    return playlistGroups.find((g) => g.key === openGroup.key) || null;
  }, [openGroup, playlistGroups, mixes]);

  // ---------- Opening a playlist: the cover flies from its tile into its place; swiping sideways opens the next / previous ----------
  const openFrom = useRef(null); // where the tapped tile's cover was (window coordinates)
  const overlayRef = useRef(null);
  const coverBoxRef = useRef(null);
  const [coverHidden, setCoverHidden] = useState(false); // the page's own cover waits while the flying copy is on its way
  const [flight, setFlight] = useState(null);
  const openAnim = useRef(new Animated.Value(0)).current; // the page fading in
  const pageX = useRef(new Animated.Value(0)).current; // the page sliding sideways
  const swipeBusy = useRef(false);
  const swipeEnter = useRef(false);
  const isOpen = !!openedGroup;
  const closeAnim = useRef(new Animated.Value(0)).current; // the page leaving (back button)
  const closing = useRef(false);
  const fadeDone = useRef(false);
  const [pagesReady, setPagesReady] = useState(false); // the pages next to the open one are drawn (a moment after opening)

  // the page fades in; when a cover is flying in, the fade starts together with the flight
  const fadeNow = useRef(() => {
    if (fadeDone.current) return;
    fadeDone.current = true;
    Animated.timing(openAnim, { toValue: 1, duration: OPEN_FADE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }).current;

  // the neighbours of the opened page (in the order of the tab it came from)
  const swipeList =
    openGroup && openGroup.type === 'mix'
      ? visibleMixes.some((g) => g.key === openGroup.key)
        ? visibleMixes
        : mixes
      : visiblePlaylists.some((g) => openGroup && g.key === openGroup.key)
      ? visiblePlaylists
      : playlistGroups;
  const swipeIdx = openGroup ? swipeList.findIndex((g) => g.key === openGroup.key) : -1;
  const baseIdx = Math.max(0, swipeIdx); // the page number of the open playlist in that row
  const listsRef = useRef({});
  listsRef.current = { playlists: visiblePlaylists, mixes: visibleMixes, width: width };

  // the row of pages is moved so that the open playlist is in the middle of the screen
  useEffect(() => {
    if (!isOpen) return;
    if (!swipeBusy.current || swipeEnter.current) pageX.setValue(-baseIdx * width);
    if (swipeEnter.current) {
      swipeEnter.current = false;
      swipeBusy.current = false;
    }
  }, [isOpen, baseIdx, width, openGroup ? openGroup.key : '']);

  useEffect(() => {
    if (!isOpen) {
      openAnim.setValue(0);
      closeAnim.setValue(0);
      closing.current = false;
      fadeDone.current = false;
      swipeBusy.current = false;
      swipeEnter.current = false;
      openFrom.current = null;
      setFlight(null);
      setCoverHidden(false);
      setPagesReady(false);
      return undefined;
    }
    fadeDone.current = false;
    let late = null;
    if (openFrom.current) late = setTimeout(fadeNow, 320); // waits for the flight, but never longer than this
    else fadeNow();
    const ready = setTimeout(() => setPagesReady(true), OPEN_FADE_MS + 350);
    return () => {
      if (late) clearTimeout(late);
      clearTimeout(ready);
    };
  }, [isOpen]);

  // back: the page fades and sinks away, then it is closed
  function closeGroup() {
    if (closing.current || !openGroup) return;
    closing.current = true;
    setPlMenu(false);
    Animated.parallel([
      Animated.timing(openAnim, { toValue: 0, duration: CLOSE_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(closeAnim, { toValue: 1, duration: CLOSE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start(() => {
      closing.current = false;
      setOpenGroup(null);
    });
  }
  closeGroupRef.current = closeGroup;

  // safety: the real cover is never left hidden
  useEffect(() => {
    if (!coverHidden) return undefined;
    const timer = setTimeout(() => {
      setCoverHidden(false);
      setFlight(null);
    }, 1200);
    return () => clearTimeout(timer);
  }, [coverHidden]);

  // the page's cover has its place: measure it, then the flying copy starts
  const onCoverLayout = useCallback(() => {
    const from = openFrom.current;
    if (!from) return;
    openFrom.current = null;
    const cover = coverBoxRef.current;
    const layer = overlayRef.current;
    if (!cover || !layer || typeof cover.measureInWindow !== 'function' || typeof layer.measureInWindow !== 'function') {
      setCoverHidden(false);
      fadeNow();
      return;
    }
    cover.measureInWindow((x, y, w) => {
      layer.measureInWindow((ox, oy) => {
        if (!(w > 0)) {
          setCoverHidden(false);
          fadeNow();
          return;
        }
        setFlight({ from: { x: from.x - ox, y: from.y - oy, w: from.w }, to: { x: x - ox, y: y - oy, w: w } });
        fadeNow();
      });
    });
  }, []);

  const swipeRef = useRef({});
  swipeRef.current = {
    can: !!openedGroup && !moveId && !plMenu && !picking && pagesReady && swipeIdx >= 0,
    idx: baseIdx,
    type: openGroup ? openGroup.type : 'playlist',
    prev: swipeIdx > 0 ? swipeList[swipeIdx - 1].key : null,
    next: swipeIdx >= 0 && swipeIdx < swipeList.length - 1 ? swipeList[swipeIdx + 1].key : null,
    width: width,
  };

  const springPage = useRef((to, cb) => {
    Animated.spring(pageX, {
      toValue: to,
      stiffness: SWIPE_STIFFNESS,
      damping: SWIPE_DAMPING,
      mass: SWIPE_MASS,
      overshootClamping: true,
      useNativeDriver: true,
    }).start(cb);
  }).current;

  const swipePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (e, g) =>
        swipeRef.current.can && !swipeBusy.current && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (e, g) => {
        const sw = swipeRef.current;
        const nb = g.dx < 0 ? sw.next : sw.prev;
        pageX.setValue(-sw.idx * sw.width + g.dx * (nb ? SWIPE_DRAG : SWIPE_EDGE_DRAG));
      },
      onPanResponderRelease: (e, g) => swipeEnd(g.dx, g.vx),
      onPanResponderTerminate: () => swipeEnd(0, 0),
    })
  ).current;

  function swipeEnd(dx, vx) {
    const sw = swipeRef.current;
    const dir = dx < 0 ? 1 : -1; // 1 = the next playlist (swipe left), -1 = the previous one (swipe right)
    const nb = dir > 0 ? sw.next : sw.prev;
    const far = Math.abs(dx) > sw.width * SWIPE_COMMIT_FRACTION || (Math.abs(vx) > SWIPE_COMMIT_VELOCITY && vx * dx > 0 && Math.abs(dx) > 30);
    if (!nb || !far) {
      springPage(-sw.idx * sw.width);
      return;
    }
    swipeBusy.current = true;
    springPage(-(sw.idx + dir) * sw.width, (r) => {
      if (r && r.finished === false) {
        swipeBusy.current = false;
        return;
      }
      // the neighbour page is already in the middle: it just becomes the open one (nothing moves on screen)
      groupScrollY.current = 0;
      groupHeadH.current = 0;
      openFrom.current = null;
      swipeEnter.current = true;
      setOpenGroup({ type: sw.type, key: nb });
    });
  }

  // a page that is not the open one starts from its top again
  useEffect(() => {
    const open = openGroup ? openGroup.key : '';
    Object.keys(pageRefs.current).forEach((k) => {
      const r = pageRefs.current[k];
      if (k !== open && r && typeof r.scrollToOffset === 'function') r.scrollToOffset({ offset: 0, animated: false });
    });
  }, [openGroup ? openGroup.key : '']);

  // The place (1, 2, 3...) of the song that is being moved, 0 when there is none
  const movePos = useMemo(() => {
    if (!moveId || !openedGroup || !openedGroup.playlist) return 0;
    return openedGroup.songs.findIndex((x) => x.id === moveId) + 1;
  }, [moveId, openedGroup]);
  useEffect(() => {
    if (moveId && movePos === 0) setMoveId(null); // the song is gone (or the playlist closed): leave the move mode
  }, [moveId, movePos]);

  const refreshMixes = useCallback(() => {
    setRefreshNo(ForYouStore.bumpRefresh());
    setForYouStamp(Date.now());
  }, []);

  // ---------- Playback ----------
  const playAt = useCallback(
    (list, idx) => {
      const song = list[idx];
      if (!song) return;
      playingIdRef.current = song.id;
      setQueue(list);
      setCurrentIndex(idx);
      const meta = {
        title: song.title,
        artist: song.artist || 'My Music',
        album: song.album || undefined,
      };
      try {
        player.load(song, meta, volumeRef.current).catch(() => {});
      } catch (e) {}
      // Put the cover on the notification / lock screen once it is ready
      Lib.loadArt(song, (u) => {
        if (u && playingIdRef.current === song.id) {
          player.setArtwork(u, meta);
        }
      });
    },
    [player]
  );

  // The player's own volume (swipe up / down on the player screen)
  const setVolume = useCallback(
    (v) => {
      volumeRef.current = v;
      try {
        player.setVolume(v);
      } catch (e) {}
    },
    [player]
  );

  // Tapping a song plays the list in its normal order (shuffle is switched off)
  const onSongPress = useCallback(
    (index) => {
      if (picking) {
        // picking songs for a playlist: a tap ticks / un-ticks the song
        const sg = songList[index];
        if (sg) togglePick(sg.id);
        return;
      }
      originalRef.current = songList;
      if (settings.shuffle) updateSettings({ shuffle: false });
      playAt(songList, index);
      setPlayerOpen(true); // the player opens with its cover-grow animation
    },
    [songList, playAt, settings.shuffle, updateSettings, picking, togglePick]
  );

  const onGroupSongPress = useCallback(
    (index) => {
      if (!openedGroup) return;
      if (moveId) {
        // while a song is being moved, a tap picks which song to move (a tap on the same one finishes)
        const sg = openedGroup.songs[index];
        if (sg) setMoveId(sg.id === moveId ? null : sg.id);
        return;
      }
      originalRef.current = openedGroup.songs;
      if (settings.shuffle) updateSettings({ shuffle: false });
      playAt(openedGroup.songs, index);
      setPlayerOpen(true);
    },
    [openedGroup, playAt, settings.shuffle, updateSettings, moveId]
  );

  // Long press on a cover in the grid: the screen blurs, the cover grows a little and the song menu appears on its side.
  // (A long press on a row in the list view still opens the song editor.)
  // `pressed` is the very song that was pressed (sent by the tile / row). The list position is only used when it is missing.
  const onSongLong = useCallback(
    (index, rect, pressed) => {
      const sg = pressed || songList[index];
      if (!sg || picking) return;
      // Only one menu at a time: a second long press while a menu is open (or still closing) is ignored,
      // so the menu can never switch to another song under your finger.
      if (rect && rect.w > 0) setSongMenu((cur) => (cur ? cur : { song: sg, rect: rect }));
      else setEditSong(sg);
    },
    [songList, picking]
  );

  // Long press on a song inside a playlist you made: the song gets selected and can be moved to another place.
  // (On the For You playlists, which you cannot rearrange, it still opens the song editor.)
  const onGroupSongLong = useCallback(
    (index, rect, pressed) => {
      const sg = pressed || (openedGroup ? openedGroup.songs[index] : null);
      if (!sg) return;
      if (openedGroup && openedGroup.playlist) setMoveId(sg.id);
      else setEditSong(sg);
    },
    [openedGroup]
  );

  const onEditChange = useCallback((newSong) => {
    setSongs((prev) =>
      prev.map((x) => {
        if (!x.versions) return x.id === newSong.id ? newSong : x;
        if (!x.versions.some((v) => v.id === newSong.id)) return x;
        // a song inside a bundle was edited: keep the bundle's version list in step
        const plain = { ...newSong };
        delete plain.versions;
        const nv = x.versions.map((v) => (v.id === newSong.id ? plain : v));
        if (x.id === newSong.id) return { ...plain, versions: nv };
        return { ...x, versions: nv };
      })
    );
  }, []);

  // Switch the playing song to another version of the same bundle (the queue keeps its place)
  const playVersion = useCallback(
    (v) => {
      if (!v || currentIndex < 0 || queue.length === 0) return;
      const q = queue.slice();
      q[currentIndex] = v;
      playAt(q, currentIndex);
    },
    [queue, currentIndex, playAt]
  );

  function playList(list, shuffleMode) {
    if (list.length === 0) return;
    originalRef.current = list;
    updateSettings({ shuffle: shuffleMode });
    if (shuffleMode) {
      playAt(shuffleList(list, null), 0);
    } else {
      playAt(list, 0);
    }
  }

  // The shuffle button inside the player
  function toggleShuffle() {
    const turnOn = !settings.shuffle;
    updateSettings({ shuffle: turnOn });
    if (!current || queue.length === 0) return;
    if (turnOn) {
      originalRef.current = queue;
      setQueue(shuffleList(queue, current.id));
      setCurrentIndex(0);
    } else {
      const orig = originalRef.current.length > 0 ? originalRef.current : queue;
      const at = orig.findIndex((x) => x.id === (current.bundleId || current.id));
      setQueue(orig);
      setCurrentIndex(at >= 0 ? at : 0);
    }
  }

  function togglePlay() {
    if (!current) {
      // nothing is loaded yet: start like the shuffle button says (shuffle stays on, a random first song)
      playList(songList, !!settings.shuffle);
      return;
    }
    if (status.playing) {
      player.pause();
    } else {
      player.play();
    }
  }

  // Next song: always the next one in the queue order
  function goNext(auto) {
    if (queue.length === 0) return;
    if (auto && settings.repeat === 'one') {
      player.seekTo(0);
      player.play();
      return;
    }
    let nextIdx = currentIndex + 1;
    if (nextIdx >= queue.length) {
      if (settings.repeat === 'all' || !auto) {
        if (settings.shuffle && queue.length > 1) {
          // End of a shuffled round: mix again (a fresh random order, never starting with the song that just played),
          // instead of repeating the same order over and over
          const last = queue[currentIndex];
          playAt(shuffleList(queue, null, last ? last.id : null), 0);
          return;
        }
        nextIdx = 0;
      } else {
        player.pause();
        player.seekTo(0);
        return;
      }
    }
    playAt(queue, nextIdx);
  }

  // Previous song: the one before it in the queue order.
  // The button restarts the song first if it already played for 3 seconds. A swipe always goes back (force = true).
  function goPrev(force) {
    if (queue.length === 0) return;
    if (!force && status.currentTime > 3) {
      player.seekTo(0);
      return;
    }
    let prevIdx = currentIndex - 1;
    if (prevIdx < 0) prevIdx = queue.length - 1;
    playAt(queue, prevIdx);
  }

  // Auto-play the next song when one finishes.
  useEffect(() => {
    if (status.finishCount > 0) {
      goNext(true);
    }
  }, [status.finishCount]);

  // The next / previous buttons on the notification and the island call these
  const remoteRef = useRef({});
  remoteRef.current = { next: () => goNext(false), prev: () => goPrev(false) };
  useEffect(() => {
    Engine.setRemoteHandlers({
      next: () => remoteRef.current.next(),
      prev: () => remoteRef.current.prev(),
    });
    return () => Engine.setRemoteHandlers(null);
  }, []);

  function cycleRepeat() {
    const r = settings.repeat;
    updateSettings({ repeat: r === 'off' ? 'all' : r === 'all' ? 'one' : 'off' });
  }

  function cycleView() {
    const v = settings.view;
    updateSettings({ view: v === 'list' ? 'grid3' : 'list' });
  }

  // Two-finger squeeze (zoom out) = 3 columns -> 4 columns, spread = back to 3
  const pinchRef = useRef({ d: 0, done: false });
  function pinchDist(touches) {
    const dx = touches[0].pageX - touches[1].pageX;
    const dy = touches[0].pageY - touches[1].pageY;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function onPinchStart(e) {
    const touches = e.nativeEvent.touches;
    if (touches && touches.length === 2) pinchRef.current = { d: pinchDist(touches), done: false };
  }
  function onPinchMove(e) {
    const touches = e.nativeEvent.touches;
    const pr = pinchRef.current;
    if (!touches || touches.length !== 2 || !pr.d || pr.done) return;
    const ratio = pinchDist(touches) / pr.d;
    if (ratio < 0.8 && settings.view === 'grid3') {
      pr.done = true;
      updateSettings({ view: 'grid4' });
    } else if (ratio > 1.25 && settings.view === 'grid4') {
      pr.done = true;
      updateSettings({ view: 'grid3' });
    }
  }
  function onPinchEnd(e) {
    const touches = e.nativeEvent.touches;
    if (!touches || touches.length < 2) pinchRef.current = { d: 0, done: false };
  }

  const duration = status.duration || (current ? current.duration : 0) || 0;
  const progress = duration > 0 ? Math.min(1, status.currentTime / duration) : 0;
  const currentId = current ? current.bundleId || current.id : null; // a playing version lights up its bundle's row
  const currentBundle = current && current.bundleId ? songsById[current.bundleId] : null;
  const versionList = currentBundle && currentBundle.versions && currentBundle.versions.length > 1 ? currentBundle.versions : null;
  const favId = current ? current.bundleId || current.id : null;

  // ---------- Slide bar ----------
  // The search + tabs bar: hides when you scroll down, comes back as soon as you scroll up a little
  const barY = useRef(new Animated.Value(-400)).current;
  const barShown = useRef(false);
  const [barOn, setBarOn] = useState(false);
  const lastY = useRef(0);
  const accY = useRef(0);
  const setBar = useCallback((on) => {
    if (barShown.current === on) return;
    barShown.current = on;
    setBarOn(on);
    Animated.timing(barY, { toValue: on ? 0 : -400, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, []);
  useEffect(() => {
    setBar(false);
    lastY.current = 0;
    accY.current = 0;
  }, [tab, openGroup]);

  const onListScroll = useCallback((e) => {
    const n = e.nativeEvent;
    if (fastRef.current) {
      fastRef.current.update(n.contentOffset.y, n.contentSize.height, n.layoutMeasurement.height);
    }
    const y = n.contentOffset.y;
    const dy = y - lastY.current;
    lastY.current = y;
    if (y <= 140) {
      accY.current = 0;
      setBar(false); // near the top the normal header is on screen
    } else if (!searchFocus.current) {
      accY.current = dy * accY.current > 0 ? accY.current + dy : dy;
      if (accY.current > 18) setBar(false);
      else if (accY.current < -18) setBar(true);
    }
  }, []);

  const jumpTo = useCallback((offset) => {
    if (listRef.current) listRef.current.scrollToOffset({ offset: offset, animated: false });
  }, []);

  // ---------- Layout numbers ----------
  const gridMode = tab === 'songs' && settings.view !== 'list';
  const columns = gridMode ? (settings.view === 'grid4' ? 4 : 3) : 1;
  const tileSize = Math.floor((width - GRID_GAP * (columns - 1)) / columns);
  const albumSize = Math.floor((width - PAD * 2 - GAP) / 2);
  const listBottom = (current && !picking ? 96 : 24) + insets.bottom;
  const descCover = Math.round(Math.min(width * 0.4, 170)); // cover size on a playlist page that has a description
  const DESC_LINE = 20; // line height of that description

  const listExtra = useMemo(() => ({ currentId, favs, picking: !!picking, pickIndex }), [currentId, favs, picking, pickIndex]);
  const groupExtra = useMemo(() => ({ ...listExtra, moveId }), [listExtra, moveId]);

  // Release date sorting: the songs that have a release year come first (already in order), then ONE clear divider line,
  // then the songs with no release year. In the grid the divider gets a row of its own, so a few invisible "pad" cells are
  // added. They shift the list positions of the songs below the divider, which is why `yearCut` / `yearExtra` are kept.
  const yearSort = sortMode === 'yearNewest' || sortMode === 'yearOldest';
  const yearList = useMemo(() => {
    const plain = { data: songList, cut: -1, extra: 0, noDate: 0 };
    if (!yearSort || (tab !== 'songs' && tab !== 'favs')) return plain;
    const cut = songList.findIndex((x) => !hasReleaseYear(x)); // the sort already put every song without a year last
    if (cut < 0) return plain;
    const padBefore = columns > 1 ? (columns - (cut % columns)) % columns : 0;
    const data = songList.slice(0, cut);
    for (let i = 0; i < padBefore; i++) data.push({ id: '__pad_a' + i, pad: true });
    data.push({ id: '__no_release_date', divider: true });
    for (let i = 0; i < columns - 1; i++) data.push({ id: '__pad_b' + i, pad: true });
    const extra = data.length - cut;
    for (let i = cut; i < songList.length; i++) data.push(songList[i]);
    return { data, cut, extra, noDate: songList.length - cut };
  }, [songList, yearSort, tab, columns]);
  const yearCut = yearList.cut;
  const yearExtra = yearList.extra;
  const yearNoDate = yearList.noDate;
  const dividerWidth = width - GRID_GAP * (columns - 1);

  const renderSong = useCallback(
    ({ item, index: listIndex }) => {
      if (item.pad) return <View style={{ width: 0, height: 0 }} />;
      if (item.divider) {
        const line = { flex: 1, height: 2, borderRadius: 1, backgroundColor: t.muted, opacity: 0.45 };
        return (
          <View
            style={{
              width: gridMode ? dividerWidth : undefined,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 16,
              paddingTop: 22,
              paddingBottom: 16,
            }}
          >
            <View style={line} />
            <Text style={{ color: t.muted, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.7, marginHorizontal: 12, textTransform: 'uppercase' }}>
              {tr('Files with no release date') + '  ·  ' + yearNoDate}
            </Text>
            <View style={line} />
          </View>
        );
      }
      // the position of the song in the real song list (the divider and pad cells are not songs)
      const index = yearCut >= 0 && listIndex >= yearCut ? listIndex - yearExtra : listIndex;
      return gridMode ? (
        <SongTile
          song={item}
          index={index}
          active={item.id === currentId}
          onPress={onSongPress}
          onLongPress={onSongLong}
          size={tileSize}
          pick={picking ? pickIndex[item.id] || 0 : undefined}
        />
      ) : (
        <SongRow
          song={item}
          index={index}
          active={item.id === currentId}
          onPress={onSongPress}
          onLongPress={onSongLong}
          fav={favs.has(item.id)}
          onFav={toggleFav}
          pick={picking ? pickIndex[item.id] || 0 : undefined}
        />
      );
    },
    [currentId, onSongPress, onSongLong, gridMode, tileSize, favs, toggleFav, picking, pickIndex, yearCut, yearExtra, yearNoDate, dividerWidth, t]
  );

  const renderGroupSong = useCallback(
    ({ item, index }) => (
      <SongRow
        song={item}
        index={index}
        active={item.id === currentId}
        onPress={onGroupSongPress}
        onLongPress={onGroupSongLong}
        fav={favs.has(item.id)}
        onFav={toggleFav}
        hideTime
        delayLong={openedGroup && openedGroup.playlist ? 250 : undefined}
        moveNo={moveId ? index + 1 : undefined}
        selected={!!moveId && item.id === moveId}
      />
    ),
    [currentId, onGroupSongPress, onGroupSongLong, favs, toggleFav, moveId, openedGroup]
  );

  // the pages next to the open one: the same rows, but they do nothing when touched
  const noop = useCallback(() => {}, []);
  const renderNeighborSong = useCallback(
    ({ item, index }) => <SongRow song={item} index={index} active={item.id === currentId} onPress={noop} fav={favs.has(item.id)} onFav={noop} hideTime />,
    [currentId, favs, noop]
  );

  // which pages are drawn: the open one, and (a moment after opening) the one before and the one after
  const swipePages = [];
  if (openedGroup) {
    if (swipeIdx < 0) {
      swipePages.push({ g: openedGroup, i: 0, main: true });
    } else {
      if (pagesReady && swipeIdx > 0) swipePages.push({ g: swipeList[swipeIdx - 1], i: swipeIdx - 1, main: false });
      swipePages.push({ g: openedGroup, i: swipeIdx, main: true });
      if (pagesReady && swipeIdx < swipeList.length - 1) swipePages.push({ g: swipeList[swipeIdx + 1], i: swipeIdx + 1, main: false });
    }
  }

  const openPlaylist = useCallback((g, rect) => {
    const L = listsRef.current;
    const at = L.playlists ? L.playlists.findIndex((x) => x.key === g.key) : -1;
    if (at >= 0) pageX.setValue(-at * L.width); // the row of pages is already in place when the page appears (so the cover can fly to the right spot)
    openFrom.current = rect || null;
    setCoverHidden(!!rect);
    setOpenGroup({ type: 'playlist', key: g.key });
  }, []);
  const renderPlaylist = useCallback(
    ({ item }) => <PlaylistTile group={item} size={albumSize} onPress={openPlaylist} />,
    [albumSize, openPlaylist]
  );

  const openMix = useCallback((m) => {
    const L = listsRef.current;
    const at = L.mixes ? L.mixes.findIndex((x) => x.key === m.key) : -1;
    if (at >= 0) pageX.setValue(-at * L.width);
    setOpenGroup({ type: 'mix', key: m.key });
  }, []);
  const renderMix = useCallback(({ item }) => <MixTile mix={item} size={albumSize} onPress={openMix} />, [albumSize, openMix]);

  // One page of the row (a playlist or a For You list). Only the open one scrolls and answers taps; the pages next to it are
  // drawn the same way, so they are already there while you drag sideways.
  function renderGroupPage(g, main) {
    return (
        <FlatList
          ref={(r) => {
            pageRefs.current[g.key] = r;
            if (main) groupListRef.current = r;
          }}
          data={g.songs}
          keyExtractor={(item) => item.id}
          renderItem={main ? renderGroupSong : renderNeighborSong}
          extraData={main ? groupExtra : currentId}
          getItemLayout={(data, index) => ({ length: ROW_H, offset: ROW_H * index, index })}
          windowSize={5}
          initialNumToRender={9}
          showsVerticalScrollIndicator={false}
          scrollEnabled={main}
          onScroll={
            main
              ? (e) => {
                  groupScrollY.current = e.nativeEvent.contentOffset.y;
                }
              : undefined
          }
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          // rubber band stretch at the ends (also when the page is short), but a short page does not scroll
          overScrollMode="always"
          bounces
          alwaysBounceVertical
          contentContainerStyle={{
            paddingBottom: main && moveId ? insets.bottom + 110 : listBottom,
          }}
          ListEmptyComponent={
            g.playlist ? (
              <Text style={[s.centerText, { marginTop: 24, paddingHorizontal: 32 }]}>
                This playlist is empty. Tap the music note at the top to add songs.
              </Text>
            ) : null
          }
          ListHeaderComponent={
            <View
              style={s.groupHead}
              onLayout={
                main
                  ? (e) => {
                      groupHeadH.current = e.nativeEvent.layout.height;
                    }
                  : undefined
              }
            >
              {g.playlist && g.desc ? (
                // With a description: the cover moves to the left and the description sits on its right.
                // The cover is a little smaller then, and the text is cut (...) to the height of the cover.
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'stretch' }}>
                  <View ref={main ? coverBoxRef : undefined} collapsable={false} onLayout={main ? onCoverLayout : undefined} style={{ opacity: main && coverHidden ? 0 : 1 }}>
                    <PlaylistCover playlist={g} songs={g.songs} size={descCover} radius={18} />
                  </View>
                  <Text
                    style={{ flex: 1, marginLeft: 14, color: t.muted, fontSize: 14, lineHeight: DESC_LINE, paddingTop: 2 }}
                    numberOfLines={Math.max(2, Math.floor(descCover / DESC_LINE))}
                    ellipsizeMode="tail"
                  >
                    {String(g.desc).slice(0, PLAYLIST_DESC_MAX)}
                  </Text>
                </View>
              ) : g.playlist ? (
                <View ref={main ? coverBoxRef : undefined} collapsable={false} onLayout={main ? onCoverLayout : undefined} style={{ opacity: main && coverHidden ? 0 : 1 }}>
                  <PlaylistCover playlist={g} songs={g.songs} size={Math.min(width * 0.55, 240)} radius={20} />
                </View>
              ) : (
                <Art song={g.songs[0]} size={Math.min(width * 0.55, 240)} radius={20} />
              )}
              <Text style={s.groupHeadTitle} numberOfLines={2}>
                {g.title}
              </Text>
              <Text style={s.groupHeadSub}>
                {(g.sub ? g.sub + '  •  ' : '') +
                  g.songs.length +
                  (g.songs.length === 1 ? ' song' : ' songs')}
              </Text>
              <View style={[s.actionRow, { width: '100%' }]}>
                <TouchableOpacity style={{ flex: 1 }} onPress={() => playList(g.songs, false)} activeOpacity={0.8}>
                  <LinearGradient
                    colors={[t.accent, t.accent2]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={s.actionButton}
                  >
                    <Ionicons name="play" size={18} color={t.onAccent} />
                    <Text style={s.actionTextWhite}>Play</Text>
                  </LinearGradient>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.actionButton, s.actionButtonDark, { flex: 1 }]}
                  onPress={() => playList(g.songs, true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="shuffle" size={18} color={t.text} />
                  <Text style={s.actionText}>Shuffle</Text>
                </TouchableOpacity>
              </View>
            </View>
          }
        />
    );
  }

  // ---------- Screens ----------
  const barStyle = t.isDark ? 'light-content' : 'dark-content';

  if (permission === 'checking') {
    return (
      <View style={[s.center, { backgroundColor: t.bg }]}>
        <StatusBar barStyle={barStyle} backgroundColor="transparent" translucent />
        <ActivityIndicator color={t.accent} size="large" />
      </View>
    );
  }

  if (permission === 'denied') {
    return (
      <View style={[s.center, { backgroundColor: t.bg, padding: 32 }]}>
        <StatusBar barStyle={barStyle} backgroundColor="transparent" translucent />
        <Ionicons name="musical-notes" size={64} color={t.accent} />
        <Text style={s.bigTitle}>My Music</Text>
        <Text style={s.centerText}>I need permission to see the music on your phone, so I can play it.</Text>
        {errorText ? <Text style={s.errorText}>{errorText}</Text> : null}
        <TouchableOpacity style={s.primaryButton} onPress={ensurePermission}>
          <Text style={s.primaryButtonText}>Allow access</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.linkButton} onPress={() => Linking.openSettings()}>
          <Text style={s.linkText}>Open phone settings</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const withDetails = songs.filter((x) => x.hasMeta).length;
  const headerSub = songs.length + ' songs' + (scan ? '  •  reading details ' + scan.done + '/' + scan.total : '');
  const viewIcon = settings.view === 'list' ? 'list' : 'apps';

  let emptyText = 'Nothing matches your search.';
  if (songs.length === 0) emptyText = 'No songs found yet.';
  else if (tab === 'favs' && query.trim() === '') emptyText = 'No favorites yet. Tap the heart on a song.';

  const tabItems = picking ? TABS.filter((x) => x.key === 'songs' || x.key === 'favs') : TABS;
  const pickBarH = insets.top + 56;

  const emptyBlock = (
    <View style={s.emptyWrap}>
      <Text style={s.centerText}>{emptyText}</Text>
      {errorText && songs.length === 0 ? <Text style={s.errorText}>{errorText}</Text> : null}
      {songs.length === 0 ? (
        <TouchableOpacity style={s.primaryButton} onPress={loadSongs}>
          <Text style={s.primaryButtonText}>Scan again</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  // Everything at the top. It lives inside the lists, so it scrolls away with them.
  const header = (
    <View style={{ paddingTop: insets.top + 8, paddingBottom: 4 }}>
      {/* Header */}
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.bigTitle}>My Music</Text>
          <Text style={s.headerSub} numberOfLines={1}>
            {headerSub}
          </Text>
        </View>
        {tab === 'songs' ? (
          <TouchableOpacity style={s.headerBtn} onPress={cycleView}>
            <Ionicons name={viewIcon} size={22} color={t.text} />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={s.headerBtn} onPress={() => setSheetOpen(true)}>
          <Ionicons name="settings-outline" size={22} color={t.text} />
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={s.searchBox}>
        <Ionicons name="search" size={18} color={t.muted} />
        <TextInput
          ref={headerSearchRef}
          style={s.searchInput}
          placeholder={tr("Search songs, artists, albums")}
          placeholderTextColor={t.muted}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          returnKeyType="search"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={dismissSearch}
        />
        {query.length > 0 ? (
          <TouchableOpacity onPress={() => setQuery('')}>
            <Ionicons name="close-circle" size={18} color={t.muted} />
          </TouchableOpacity>
        ) : null}
      </View>

      <TabBar items={tabItems} value={tab} onChange={setTab} />

      {picking && (tab === 'songs' || tab === 'favs') ? (
        <Text style={[s.noteText, { marginTop: 10 }]}>
          Tap songs to pick them. You can search any time, the songs you picked stay picked.
        </Text>
      ) : null}

      {(tab === 'songs' || tab === 'favs') && !picking ? (
        <View style={s.actionRow}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => playList(songList, false)} activeOpacity={0.8}>
            <LinearGradient
              colors={[t.accent, t.accent2]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={s.actionButton}
            >
              <Ionicons name="play" size={18} color={t.onAccent} />
              <Text style={s.actionTextWhite}>Play all</Text>
            </LinearGradient>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.actionButton, s.actionButtonDark, { flex: 1 }]}
            onPress={() => playList(songList, true)}
            activeOpacity={0.8}
          >
            <Ionicons name="shuffle" size={18} color={t.text} />
            <Text style={s.actionText}>Shuffle</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {tab === 'foryou' ? (
        <ForYouHeader status={ForYouEnrich.getEnrichStatus()} count={mixes.length} onRefresh={refreshMixes} />
      ) : null}

      {errorText && songs.length > 0 ? <Text style={s.noteText}>{errorText}</Text> : null}
    </View>
  );

  const forYouEmpty = (
    <View style={s.emptyWrap}>
      <Text style={s.centerText}>
        {query.trim() !== '' ? 'Nothing matches your search.' : 'Your playlists will appear here once your songs are loaded.'}
      </Text>
    </View>
  );

  const playlistEmpty = (
    <View style={s.emptyWrap}>
      <Text style={s.centerText}>
        {query.trim() !== '' ? 'Nothing matches your search.' : 'No playlists yet. Tap New to make one.'}
      </Text>
    </View>
  );

  let body;
  if (loading && songs.length === 0) {
    body = (
      <View style={{ flex: 1 }}>
        {header}
        <View style={s.center}>
          <ActivityIndicator color={t.accent} size="large" />
          <Text style={[s.centerText, { marginTop: 12 }]}>Finding your music...</Text>
        </View>
      </View>
    );
  } else if (tab === 'songs' || tab === 'favs') {
    body = (
      <View style={{ flex: 1 }} onTouchStart={onPinchStart} onTouchMove={onPinchMove} onTouchEnd={onPinchEnd} onTouchCancel={onPinchEnd}>
      <FlatList
        ref={listRef}
        key={'songs-' + tab + '-' + columns}
        data={yearList.data}
        keyExtractor={(item) => item.id}
        renderItem={renderSong}
        extraData={listExtra}
        numColumns={columns}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={dismissSearch}
        columnWrapperStyle={gridMode ? { gap: GRID_GAP, marginBottom: GRID_GAP } : undefined}
        initialNumToRender={gridMode ? 12 : 16}
        maxToRenderPerBatch={12}
        windowSize={5}
        removeClippedSubviews
        refreshing={loading && songs.length > 0}
        onRefresh={loadSongs}
        onScroll={onListScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: listBottom + (picking ? 76 : 0) }}
        ListHeaderComponent={header}
        ListEmptyComponent={emptyBlock}
      />
      </View>
    );
  } else if (tab === 'foryou') {
    body = (
      <FlatList
        ref={listRef}
        key="foryou"
        data={visibleMixes}
        keyExtractor={(item) => item.key}
        renderItem={renderMix}
        numColumns={2}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={dismissSearch}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: PAD, marginBottom: 18 }}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
        refreshing={false}
        onRefresh={refreshMixes}
        onScroll={onListScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: listBottom }}
        ListHeaderComponent={header}
        ListEmptyComponent={forYouEmpty}
      />
    );
  } else {
    body = (
      <FlatList
        ref={listRef}
        key="playlists"
        data={visiblePlaylists}
        keyExtractor={(item) => item.key}
        renderItem={renderPlaylist}
        numColumns={2}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={dismissSearch}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: PAD, marginBottom: 18 }}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews
        onScroll={onListScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: listBottom }}
        ListHeaderComponent={header}
        ListEmptyComponent={playlistEmpty}
      />
    );
  }

  return (
    <LinearGradient colors={[t.bgTop, t.bg]} style={s.container}>
      <StatusBar barStyle={barStyle} backgroundColor="transparent" translucent />

      {body}

      {/* Search + tabs: slides in when you scroll up, slides away when you scroll down */}
      <Animated.View
        pointerEvents={barOn ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: picking ? pickBarH : 0,
          paddingTop: picking ? 6 : insets.top + 8,
          paddingBottom: 8,
          backgroundColor: t.bg,
          elevation: 6,
          zIndex: 5,
          transform: [{ translateY: barY }],
        }}
      >
        <View style={s.searchBox}>
          <Ionicons name="search" size={18} color={t.muted} />
          <TextInput
            ref={barSearchRef}
            style={s.searchInput}
            placeholder={tr("Search songs, artists, albums")}
            placeholderTextColor={t.muted}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            returnKeyType="search"
            submitBehavior="blurAndSubmit"
            onSubmitEditing={dismissSearch}
            onFocus={() => {
              searchFocus.current = true;
            }}
            onBlur={() => {
              searchFocus.current = false;
            }}
          />
          {query.length > 0 ? (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={t.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TabBar items={tabItems} value={tab} onChange={setTab} />
      </Animated.View>

      {/* Only in the plain player (without the tools button of the build): a small New pill on the Playlists tab */}
      {tab === 'playlists' && !openGroup && !picking && !firstRun && !onboard && !(global && global.__musicToolsFab) ? (
        <TouchableOpacity
          onPress={() => startNewPlaylist([])}
          activeOpacity={0.85}
          style={{ position: 'absolute', right: 14, bottom: insets.bottom + 92, height: 46, paddingHorizontal: 22, borderRadius: 23, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', elevation: 6 }}
        >
          <Text style={{ color: t.onAccent, fontSize: 16, fontWeight: '800' }}>New</Text>
        </TouchableOpacity>
      ) : null}

      {/* Slide bar on the right edge */}
      <FastScroll ref={fastRef} top={insets.top + 12} bottom={listBottom} onJump={jumpTo} />

      {/* Shown while you pick songs for a playlist */}
      {picking ? (
        <PickBar
          top={pickBarH}
          title={picking.mode === 'new' ? picking.name || 'New playlist' : 'Edit songs'}
          count={picked.length}
          canDone={picking.mode === 'edit' || picked.length > 0}
          doneLabel={picking.mode === 'new' ? 'Create' : 'Done'}
          onCancel={cancelPicking}
          onAll={pickAllVisible}
          onDone={finishPicking}
        />
      ) : null}
      {picking ? <PickTray bottom={insets.bottom + 12} songs={pickedSongs} onRemove={togglePick} /> : null}

      {/* Playlist / For You page */}
      {openedGroup ? (
        <Animated.View
          ref={overlayRef}
          collapsable={false}
          style={[
            s.overlay,
            {
              paddingTop: insets.top + 8,
              opacity: openAnim,
              transform: [
                { translateY: closeAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 28] }) },
                { scale: closeAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) },
              ],
            },
          ]}
        >
          <View style={s.overlayTop}>
            <TouchableOpacity style={s.headerBtn} onPress={closeGroup}>
              <Ionicons name="chevron-back" size={24} color={t.text} />
            </TouchableOpacity>
            <View style={{ flex: 1 }} />
            {openedGroup.playlist ? (
              <TouchableOpacity style={s.headerBtn} onPress={() => setPlMenu((v) => !v)}>
                <Ionicons name="ellipsis-horizontal" size={22} color={t.text} />
              </TouchableOpacity>
            ) : null}
          </View>
          {/* The row of pages: the open one in the middle, the previous and next one already drawn at its sides */}
          <View style={{ flex: 1, overflow: 'hidden' }} {...swipePan.panHandlers}>
            <Animated.View
              style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: width * Math.max(1, swipeList.length), transform: [{ translateX: pageX }] }}
            >
              {swipePages.map((pg) => (
                <View
                  key={pg.g.key}
                  pointerEvents={pg.main ? 'auto' : 'none'}
                  style={{ position: 'absolute', left: pg.i * width, top: 0, bottom: 0, width: width }}
                >
                  {renderGroupPage(pg.g, pg.main)}
                </View>
              ))}
            </Animated.View>
          </View>
          {openedGroup.playlist && moveId && movePos > 0 ? (
            <MoveBar
              bottom={insets.bottom + 12}
              pos={movePos}
              total={openedGroup.songs.length}
              onUp={() => nudgePlaylistSong(openedGroup.id, moveId, -1)}
              onDown={() => nudgePlaylistSong(openedGroup.id, moveId, 1)}
              onGoTo={(n) => movePlaylistSong(openedGroup.id, moveId, n)}
            />
          ) : null}
          {openedGroup.playlist && plMenu ? (
            <>
              <TouchableOpacity
                activeOpacity={1}
                onPress={() => setPlMenu(false)}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
              />
              <View
                style={{
                  position: 'absolute',
                  top: insets.top + 8 + 40 + 6,
                  right: 12,
                  width: 230,
                  borderRadius: 16,
                  backgroundColor: t.card,
                  borderWidth: 1,
                  borderColor: t.track,
                  overflow: 'hidden',
                  elevation: 16,
                  zIndex: 30,
                }}
              >
                {[
                  {
                    icon: 'musical-notes-outline',
                    label: 'Add or remove songs',
                    color: t.text,
                    run: () =>
                      beginPicking(
                        { mode: 'edit', id: openedGroup.id, name: openedGroup.title, cover: openedGroup.cover },
                        openedGroup.songs.map((x) => x.id)
                      ),
                  },
                  {
                    icon: 'create-outline',
                    label: 'Edit name, cover and description',
                    color: t.text,
                    run: () => setPlaylistEditor({ id: openedGroup.id, name: openedGroup.title, cover: openedGroup.cover || '', desc: openedGroup.desc || '', preIds: [] }),
                  },
                  { icon: 'trash-outline', label: 'Delete playlist', color: '#F87171', run: () => deletePlaylist(openedGroup.id) },
                ].map((it, i, arr) => (
                  <TouchableOpacity
                    key={it.label}
                    activeOpacity={0.6}
                    onPress={() => {
                      setPlMenu(false);
                      it.run();
                    }}
                    style={{
                      height: 50,
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 16,
                      borderBottomWidth: i === arr.length - 1 ? 0 : 1,
                      borderBottomColor: t.track,
                    }}
                  >
                    <Ionicons name={it.icon} size={20} color={it.color} />
                    <Text style={{ marginLeft: 14, color: it.color, fontSize: 15, fontWeight: '600' }}>{it.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}
        </Animated.View>
      ) : null}

      {/* The cover flying from the playlist tile to its place on the opened playlist page */}
      {flight && openedGroup && openedGroup.playlist ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
          <CoverFlight
            playlist={openedGroup}
            songs={openedGroup.songs}
            from={flight.from}
            to={flight.to}
            radius={openedGroup.desc ? 18 : 20}
            onDone={() => {
              setFlight(null);
              setCoverHidden(false);
            }}
          />
        </View>
      ) : null}

      {/* Mini player (not shown while you pick songs for a playlist) */}
      {current && !picking && !moveId ? (
        <MiniPlayer
          song={current}
          progress={progress}
          playing={status.playing}
          bottom={insets.bottom + 8}
          onOpen={() => setPlayerOpen(true)}
          onPrev={() => goPrev(false)}
          onToggle={togglePlay}
          onNext={() => goNext(false)}
        />
      ) : null}

      {/* Dynamic island at the top of the screen (can be switched off in Settings) */}
      {current && settings.island !== false ? (
        <DynamicIsland
          song={current}
          playing={status.playing}
          progress={progress}
          currentTime={status.currentTime}
          duration={duration}
          hidden={playerOpen || !!picking}
          onOpen={() => setPlayerOpen(true)}
          onPrev={() => goPrev(false)}
          onSwipePrev={() => goPrev(true)}
          onToggle={togglePlay}
          onNext={() => goNext(false)}
          onSeek={(sec) => player.seekTo(sec)}
        />
      ) : null}

      <NowPlaying
        visible={playerOpen && !!current}
        onClose={() => setPlayerOpen(false)}
        song={current}
        index={currentIndex}
        total={queue.length}
        playing={status.playing}
        currentTime={status.currentTime}
        duration={duration}
        shuffle={settings.shuffle}
        repeat={settings.repeat}
        isFav={favId ? favs.has(favId) : false}
        onToggleFav={() => {
          if (favId) toggleFav(favId);
        }}
        versions={versionList}
        onPickVersion={playVersion}
        onToggleShuffle={toggleShuffle}
        onCycleRepeat={cycleRepeat}
        onPrev={() => goPrev(false)}
        onSwipePrev={() => goPrev(true)}
        onNext={() => goNext(false)}
        onTogglePlay={togglePlay}
        onSeek={(sec) => player.seekTo(sec)}
        onEdit={(sg) => setEditSong(sg)}
        volume={volumeRef.current}
        onVolume={setVolume}
        miniGames={settings.miniGames !== false}
        fullScreen={!!settings.fullPlayer}
      />

      <EditSong
        visible={!!editSong}
        song={editSong}
        onClose={() => setEditSong(null)}
        onChange={onEditChange}
      />

      <PlaylistEditor
        visible={!!playlistEditor}
        playlist={playlistEditor}
        songs={playlistEditor && playlistEditor.id ? (playlistGroups.find((g) => g.id === playlistEditor.id) || { songs: [] }).songs : []}
        onClose={() => setPlaylistEditor(null)}
        onSubmit={onEditorSubmit}
      />

      {/* Long press on a cover: blurred screen, the cover grows, Share / Delete / Add to playlist on its side */}
      {songMenu ? (
        <SongMenu
          key={songMenu.song.id}
          song={songMenu.song}
          rect={songMenu.rect}
          onClose={() => setSongMenu(null)}
          onShare={(sg) => {
            SongTools.shareSong(sg).then((ok) => {
              if (!ok) showToast('Could not share this song');
            });
          }}
          onDelete={(sg) => confirmDeleteSong(sg)}
          onAdd={(sg) => setAddTo(sg)}
        />
      ) : null}

      <AddToPlaylistSheet
        visible={!!addTo}
        song={addTo}
        playlists={playlists}
        songsById={songsById}
        onClose={() => setAddTo(null)}
        onPick={(pl) => addSongToPlaylist(pl, addTo)}
        onNew={() => {
          const sg = addTo;
          setAddTo(null);
          if (sg) startNewPlaylist([sg.id]);
        }}
      />

      <Toast key={toast.n} text={toast.text} bottom={insets.bottom + (current && !picking ? 96 : 24) + (picking ? 72 : 0)} />

      {/* Settings: a full screen of its own, only exists while it is open */}
      {sheetOpen ? (
        <SettingsScreen
          onClose={() => setSheetOpen(false)}
          settings={settings}
          sortMode={sortMode}
          onChange={updateSettings}
          info={{ ...Lib.getDiagnostics(), ...Collections.getStorageInfo(), songCount: songs.length, withDetails }}
          onRescan={rescan}
          songs={songs}
          sizes={sizes}
        />
      ) : null}

      {/* First time only: covers the app while the songs are read, then fades away */}
      <PrepScreen visible={firstRun} phase={prepPhase} done={scan ? scan.done : 0} total={scan ? scan.total : 0} />

      {/* First time only, right after the Preparing screen: the welcome tour (the + / New button stays hidden meanwhile) */}
      {onboard ? (
        <Onboarding
          songCount={songs.length}
          backRef={onboardBackRef}
          onDone={() => {
            onboardSeenRef.current = true;
            setOnboard(false);
          }}
        />
      ) : null}
    </LinearGradient>
  );
}

function Root() {
  const [settings, setSettings] = useState(null);
  const settingsRef = useRef(null);

  useEffect(() => {
    Lib.loadSettings().then((loaded) => {
      settingsRef.current = loaded;
      setSettings(loaded);
    });
  }, []);

  const themeId = settings ? settings.theme : 'dark';
  // The app language is set before anything draws. A new language also makes a new context value,
  // so every screen that uses the theme draws itself again with the new texts.
  const langId = settings && settings.language ? settings.language : 'en';
  setLanguage(langId);
  const ctx = useMemo(() => {
    const theme = getTheme(themeId);
    return { t: theme, s: makeStyles(theme), lang: langId };
  }, [themeId, langId]);

  const updateSettings = useCallback((patch) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    Lib.saveSettings(next);
  }, []);

  if (!settings) {
    return <View style={{ flex: 1, backgroundColor: '#121212' }} />;
  }

  return (
    <ThemeContext.Provider value={ctx}>
      <MusicApp settings={settings} updateSettings={updateSettings} />
    </ThemeContext.Provider>
  );
}

// ---------- Playlist page feel (change these numbers to tune it) ----------
const OPEN_FADE_MS = 220; // the playlist page fades in while the cover flies in
const CLOSE_MS = 220; // ... and fades / sinks away when you go back
// Swiping to the next / previous playlist. A higher stiffness / damping = a harder, snappier spring (less floaty).
const SWIPE_STIFFNESS = 650;
const SWIPE_DAMPING = 44;
const SWIPE_MASS = 1;
const SWIPE_DRAG = 0.6; // the page follows the finger a bit heavier than 1:1
const SWIPE_EDGE_DRAG = 0.2; // first / last playlist: it hardly moves
const SWIPE_COMMIT_FRACTION = 0.28; // pull more than this part of the screen width to switch playlist
const SWIPE_COMMIT_VELOCITY = 0.9; // or flick faster than this

export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}
