// Share a song, delete a song from the phone, and blur the screen behind the song menu.
// Share and blur use the small native helper (SongTools). If it is not in the build, share falls back to plain text
// and the menu only dims the screen.
import { NativeModules, Platform, Share } from 'react-native';

const Native = NativeModules ? NativeModules.SongTools : null;

// A real blur needs the native helper and Android 12 or newer
export const BLUR_AVAILABLE = !!Native && typeof Native.blurTo === 'function' && Platform.OS === 'android' && Number(Platform.Version) >= 31;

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

// Deletes the real file from the phone (Android asks you to confirm). Returns true when it is gone.
export async function deleteSongFile(song) {
  const assetId = assetIdOf(song);
  if (!MediaLibrary || typeof MediaLibrary.deleteAssetsAsync !== 'function' || !assetId) return false;
  try {
    const res = await MediaLibrary.deleteAssetsAsync([assetId]);
    return res !== false;
  } catch (e) {
    return false;
  }
}
