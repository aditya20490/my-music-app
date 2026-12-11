// Saves your favorites and your playlists inside the app only.
// Nothing here touches the songs on the phone.
let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}

const FAV_KEY = 'mm_favs_v1';
const OLD_HIDDEN_KEY = 'mm_hidden_albums_v1'; // from an older build, thrown away
const ALBUMS_KEY = 'mm_custom_albums_v1'; // the old "My album" lists, turned into playlists the first time
const PLAYLISTS_KEY = 'mm_playlists_v1';

let storageError = '';

export function getStorageInfo() {
  return { storageOk: !!AS && !storageError, storageError: AS ? storageError : 'storage library missing' };
}

async function readJSON(key, fallback) {
  try {
    const raw = AS ? await AS.getItem(key) : null;
    if (raw) return JSON.parse(raw);
  } catch (e) {
    storageError = e && e.message ? String(e.message).slice(0, 120) : 'read failed';
  }
  return fallback;
}

async function writeJSON(key, value) {
  try {
    if (!AS) {
      storageError = 'storage library missing';
      return;
    }
    await AS.setItem(key, JSON.stringify(value));
    storageError = '';
  } catch (e) {
    storageError = e && e.message ? String(e.message).slice(0, 120) : 'save failed';
  }
}

function cleanPlaylists(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && typeof p === 'object' && p.id)
    .map((p) => ({
      id: String(p.id),
      name: String(p.name || 'Playlist'),
      cover: typeof p.cover === 'string' ? p.cover : '',
      desc: typeof p.desc === 'string' ? p.desc.slice(0, 150) : '', // the short description shown next to the cover
      songIds: Array.isArray(p.songIds) ? p.songIds.map((x) => String(x)) : [],
    }));
}

export async function loadCollections() {
  const favs = await readJSON(FAV_KEY, []);
  let playlists = null;
  try {
    const raw = AS ? await AS.getItem(PLAYLISTS_KEY) : null;
    if (raw) playlists = cleanPlaylists(JSON.parse(raw));
  } catch (e) {
    storageError = e && e.message ? String(e.message).slice(0, 120) : 'read failed';
  }
  if (playlists === null) {
    // first time with playlists: the albums you made before become playlists, so nothing is lost
    const albums = await readJSON(ALBUMS_KEY, []);
    playlists = cleanPlaylists(
      (Array.isArray(albums) ? albums : []).map((a) => ({ id: 'p' + String(a.id), name: a && a.name, cover: '', songIds: a && a.songIds }))
    );
    if (playlists.length > 0) await writeJSON(PLAYLISTS_KEY, playlists);
  }
  try {
    if (AS) await AS.removeItem(OLD_HIDDEN_KEY);
  } catch (e) {}
  return {
    favs: new Set(Array.isArray(favs) ? favs : []),
    playlists: playlists,
  };
}

export function saveFavs(set) {
  return writeJSON(FAV_KEY, Array.from(set));
}

// playlists: [{ id, name, cover (a picture file path, or '' for none), desc (short text, or ''), songIds: [] }]
export function savePlaylists(list) {
  return writeJSON(PLAYLISTS_KEY, list);
}
