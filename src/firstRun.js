// Remembers whether the "Preparing" screen has already been shown once.
// The screen is only for the very first time the app is opened after install.
let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}

const DONE_KEY = 'mm_setup_done_v1';

// true  = this is the first start, show the Preparing screen
// false = already set up before (or storage is not available), do nothing special
export async function needsSetup() {
  if (!AS) return false;
  try {
    if ((await AS.getItem(DONE_KEY)) === '1') return false;
    // Someone who already used the app before this update has the song cache saved: don't bother them.
    const old = await AS.getItem('mm_meta_v3');
    if (old && old.length > 4) {
      await AS.setItem(DONE_KEY, '1');
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

export async function markSetupDone() {
  try {
    if (AS) await AS.setItem(DONE_KEY, '1');
  } catch (e) {}
}
