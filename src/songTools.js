// Share a song, delete a song from the phone, and blur the screen behind the song menu.
// Share and blur use the small native helper (SongTools). If it is not in the build, share falls back to plain text
// and the menu only dims the screen.
import { Linking, NativeModules, Platform, Share } from 'react-native';

const Native = NativeModules ? NativeModules.SongTools : null;

// A real blur needs the native helper and Android 12 or newer
export const BLUR_AVAILABLE = !!Native && typeof Native.blurTo === 'function' && Platform.OS === 'android' && Number(Platform.Version) >= 31;

let FSL = null;
try {
  FSL = require('expo-file-system/legacy');
} catch (e) {
  try {
    FSL = require('expo-file-system');
  } catch (e2) {
    FSL = null;
  }
}

let MediaLibrary = null;
try {
  MediaLibrary = require('expo-media-library/legacy');
} catch (e) {
  try {
    MediaLibrary = require('expo-media-library');
  } catch (e2) {
    MediaLibrary = null;
  }
}

// The phone's own number for the file (bundles are named mka_<number>_<track>)
function assetIdOf(song) {
  const id = String(song && song.id ? song.id : '');
  const m = id.match(/^mka_(\d+)_/);
  if (m) return m[1];
  return /^\d+$/.test(id) ? id : null;
}

export function blurTo(radius, ms) {
  try {
    if (BLUR_AVAILABLE) Native.blurTo(radius, ms);
  } catch (e) {}
}

// Opens the phone's share sheet with the audio file. Returns true when it opened.
export async function shareSong(song) {
  const title = (song && song.title) || 'Song';
  const assetId = assetIdOf(song);
  if (Native && typeof Native.shareSong === 'function' && assetId) {
    try {
      await Native.shareSong(assetId, title);
      return true;
    } catch (e) {}
  }
  try {
    const who = song && song.artist ? ' - ' + song.artist : '';
    await Share.share({ message: title + who });
    return true;
  } catch (e) {
    return false;
  }
}

// Deletes the real file from the phone (Android asks you to confirm).
// Returns { ok: true } when it is gone, or { ok: false, reason } with reason 'mismatch' (the file behind that number is
// not this song, so NOTHING was asked or deleted), 'unavailable', or 'declined' (you said no in Android's box).
export async function deleteSongFile(song) {
  const assetId = assetIdOf(song);
  if (!MediaLibrary || typeof MediaLibrary.deleteAssetsAsync !== 'function' || !assetId) return { ok: false, reason: 'unavailable' };

  // Safety check: ask the phone which file sits behind this number and compare its name with the song we mean to delete.
  // If they differ, stop before Android's confirm box is even shown, so another song can never be deleted by mistake.
  try {
    if (typeof MediaLibrary.getAssetInfoAsync === 'function' && song && song.filename) {
      const info = await MediaLibrary.getAssetInfoAsync(assetId);
      if (!info || !info.filename) return { ok: false, reason: 'mismatch' };
      if (String(info.filename).trim().toLowerCase() !== String(song.filename).trim().toLowerCase()) {
        return { ok: false, reason: 'mismatch' };
      }
    }
  } catch (e) {
    // the phone could not tell us (not a sign of a wrong file): go on, Android's own box still asks you
  }

  try {
    const res = await MediaLibrary.deleteAssetsAsync([assetId]);
    return res !== false ? { ok: true } : { ok: false, reason: 'declined' };
  } catch (e) {
    return { ok: false, reason: 'declined' };
  }
}

// A picture / file inside the app, turned into an address other apps are allowed to read
export async function toContentUri(fileUrl) {
  const u = String(fileUrl);
  if (u.indexOf('content://') === 0) return u;
  const withScheme = u.indexOf('://') >= 0 ? u : 'file://' + u;
  if (FSL && typeof FSL.getContentUriAsync === 'function') return FSL.getContentUriAsync(withScheme);
  throw new Error('This build cannot hand files to other apps.');
}

// The size of a file in bytes (0 when unknown)
export async function fileSizeOf(fileUrl) {
  try {
    if (!FSL || !fileUrl) return 0;
    const info = await FSL.getInfoAsync(String(fileUrl));
    return info && info.exists && info.size ? info.size : 0;
  } catch (e) {
    return 0;
  }
}

// ---------- pictures that go out with a shared song ----------
// They are copied into one small folder under a readable name ("One Dance - album cover.jpg"), so the person who receives
// them sees a normal file name. The copy is byte for byte: nothing is resized or compressed.
const SHARE_DIR = FSL && FSL.cacheDirectory ? FSL.cacheDirectory + 'share/' : null;

function safeFileName(name) {
  const s = String(name || 'file')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return s || 'file';
}

// Removes the pictures of earlier shares
export async function clearShareCache() {
  try {
    if (FSL && SHARE_DIR) await FSL.deleteAsync(SHARE_DIR, { idempotent: true });
  } catch (e) {}
}

// Copies a picture into the share folder under baseName. Returns the new file:// address,
// or the old address when the copy is not possible (the picture is then shared under its old name).
export async function copyForShare(fileUrl, baseName) {
  const from = String(fileUrl);
  try {
    if (!FSL || !SHARE_DIR || typeof FSL.copyAsync !== 'function') return from;
    await FSL.makeDirectoryAsync(SHARE_DIR, { intermediates: true });
    const m = from.split('?')[0].match(/\.([A-Za-z0-9]{2,5})$/);
    const ext = m ? m[1].toLowerCase() : 'jpg';
    const to = SHARE_DIR + safeFileName(baseName) + '.' + ext;
    await FSL.deleteAsync(to, { idempotent: true });
    await FSL.copyAsync({ from: from.indexOf('://') >= 0 ? from : 'file://' + from, to: to });
    return to;
  } catch (e) {
    return from;
  }
}

// Opens a web page in Chrome (the phone's normal browser if Chrome is not installed). Returns true when it opened.
export async function openInChrome(url) {
  try {
    if (Native && typeof Native.openInChrome === 'function') {
      await Native.openInChrome(url);
      return true;
    }
  } catch (e) {
    // fall through to the normal way
  }
  try {
    await Linking.openURL(url);
    return true;
  } catch (e) {
    return false;
  }
}

// Saves a file straight into the phone's Download folder (not a sub-folder) and returns an address other apps can read,
// or null when that is not possible (then the caller shares the file from the app's own folder instead).
// A file with the same name from an earlier share is replaced, so Download does not fill up with "(1)", "(2)" copies.
const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
};
export async function saveToDownloads(fileUrl) {
  try {
    if (!Native || typeof Native.saveToDownloads !== 'function' || !fileUrl) return null;
    const from = String(fileUrl);
    const clean = from.split('?')[0];
    const name = decodeURIComponentSafe(clean.slice(clean.lastIndexOf('/') + 1));
    const m = name.match(/\.([A-Za-z0-9]{2,5})$/);
    const mime = (m && MIME_BY_EXT[m[1].toLowerCase()]) || 'application/octet-stream';
    const uri = await Native.saveToDownloads(from.indexOf('://') >= 0 ? from : 'file://' + from, name, mime);
    return uri ? String(uri) : null;
  } catch (e) {
    return null;
  }
}

function decodeURIComponentSafe(t) {
  try {
    return decodeURIComponent(t);
  } catch (e) {
    return t;
  }
}

// Shares the real audio file together with one or more pictures (already turned into content addresses).
//  opts.pkg   = the app to send to straight away ('' = the phone's own share list, 'sms' = the default messages app)
//  opts.audio = false sends only the pictures (for apps like Instagram Stories that cannot take a song)
// Everything goes out as a DOCUMENT (a file, not a "photo" or "voice/audio message"), so WhatsApp and the others do not
// shrink pictures and do not refuse songs bigger than 16 MB. Only the picture-only case (Instagram Stories, which can
// only take a picture) stays a picture.
// Returns { ok: true } or { ok: false, notInstalled: true } or { ok: false }.
export async function shareFiles(song, uris, opts) {
  const o = opts || {};
  const assetId = o.audio === false ? '' : assetIdOf(song) || '';
  const title = (song && song.title) || 'Song';
  if (Native && typeof Native.shareFiles === 'function') {
    try {
      await Native.shareFiles(assetId, uris || [], title, o.pkg || '', o.audio !== false);
      return { ok: true };
    } catch (e) {
      if (e && e.code === 'E_NOT_FOUND') return { ok: false, notInstalled: true };
      return { ok: false };
    }
  }
  // older build without the helper: plain text
  try {
    const who = song && song.artist ? ' - ' + song.artist : '';
    await Share.share({ message: title + who });
    return { ok: true };
  } catch (e) {
    return { ok: false };
  }
}
