# my-music-app ("My Music" — personal Spotify)

> **For any AI assistant reading this:** this file is the map. Read it fully, then go straight to the file named in the tables. Do NOT scan the whole repo to "figure out what this is". Ask the owner before touching anything in "Contract with Music Plus".

Last verified: 2026-12-10, by reading the source and CI. Nothing was built or run in that pass.

## What this is
An offline Android music player written in React Native (Expo SDK 54, JavaScript) with a few small Kotlin native modules. It scans the phone's songs and gives Songs / Playlists / Favorites / For You tabs, a full-screen player with lyrics, 8D audio, animated backgrounds, a "dynamic island" pill, sharing, and in-app song editing.

**It is also the base of Music Plus.** The Super-listener repo checks this repo out at build time, copies `App.js` as `MusicApp.js` and `src/` as-is, then patches the copy. Changes to the player belong HERE; extra tools (finder, audio editor, stats…) belong in Super-listener.

## The Music Plus family
Owner GitHub: `aditya20490`. Music Plus (APK `com.mymusic.plus`) is built ONLY by the Super-listener repo's GitHub Action, which checks out the others by name.

| Repo | What it is | Stack | Role in Music Plus |
|---|---|---|---|
| **my-music-app** (this) | The music player | RN (Expo 54) + Kotlin | Base app: `App.js`→`MusicApp.js`, `src/`, `native-android/*.kt` |
| Super-listener | Music Plus build repo | JS build scripts + RN screens + Kotlin/Java | Assembles everything; the only repo that outputs Music Plus |
| music-finder-app | Standalone Music Finder | Capacitor (HTML/JS) + Java | Only reused: `www/task/apple-music.task.json` and `COUNTRY_LIST` in `www/index.html` |
| Task-automater | Browser-step recorder/replayer | Native Android, Java | Whole engine copied in (layouts renamed `ta_*`) |
| VocalSplitter | Vocal/instrumental splitter | Kotlin + Compose + ONNX | Engine copied as-is, UI replaced; also powers Karaoke |
| voice-studio | Voice cloner (Chatterbox) | Kotlin + Compose + ONNX | Engine copied as-is, two UI files replaced |
| audio-tag-editor | Tag editor web page (NOT uploaded for this review) | HTML/JS | `www/index.html`, `app.css`, `crop.js` packed into a JS string |

## Important structural fact
**This repo has no `package.json`, no `android/` folder and no `app.json`.** The GitHub Action (`.github/workflows/build.yml`) creates a fresh Expo project every build (`create-expo-app … blank@sdk-54`), copies in `App.js`, `src/`, runs `npx expo install …`, `expo prebuild`, copies `native-android/*.kt` into the generated Android project, registers `EightDPackage`, and builds an arm64 release APK. So:
- **Dependencies live in the workflow**, not a package file. To add a library, add it to the `npx expo install` / `npm install` lines there.
- Package name `com.mymusic.player`, app name "My Music", signed with Expo's default (debug) key.
- SDK 54 and `newArchEnabled=false` are deliberate: `react-native-track-player@4.1.2` crashes on the new architecture. Do not upgrade either casually.
- The workflow `sed`-patches two lines in track-player's `MusicModule.kt` (`originalItem ?: Bundle()`). Keep that.
- Build is two-attempt: first with the optional "song details" library `@missingcore/react-native-metadata-retriever`; if Gradle fails it retries without it. The release notes (body of the GitHub Release) say which one you got. The JS has fallbacks (`tagReader.js`, `embeddedArt.js`) so the app still works without it, but lyrics-from-tags will say "Lyrics reader is not part of this build".
- No tests, no linter configured.

## Where is feature X?
| Feature | File(s) |
|---|---|
| App root, tabs, search, playlists logic, playback wiring, back-button handling | `App.js` — one big `MusicApp` component, sections marked `// ---------- Name ----------` (Start up, Favorites, Playlists, Lists, Playback, Slide bar, Layout numbers, Screens) |
| Song scanning, tags, covers, lyrics-from-file, settings load/save, caches | `src/library.js` (`scanSongs`, `loadSettings`, `fetchDetails`, `fetchLyrics`, `loadArt`, `.mka` bundle detection in `mkaBundle`) |
| Audio playback (react-native-track-player), queue, 8D control, `.mka` version extract | `src/audioEngine.js` (`setupAudio`, `player.load/...`, `playbackService`, `getEightSettings/setEightSettings`) |
| Full-screen player UI (cover, lyrics, gestures, 8D buttons, volume swipe) | `src/NowPlaying.js` (1300+ lines) |
| Animated player backgrounds (6 styles) | `src/PlayerGlow.js` (`GLOW_STYLES`, `GlowBackground`) |
| Several covers per song, auto-switch every 7 s, pinning | `src/CoverShow.js` |
| Dynamic island pill (in-app) | `src/DynamicIsland.js` |
| Playlists UI (editor with name / description / cover: "Find pictures" opens wallpaperaccess.com in Chrome, "Select from device" = gallery), long-press song menu, "move a song" bar (`MoveBar`), pick bars, toast | `src/PlaylistUI.js`. On a playlist page: songs show no length, a short press (250 ms) selects a song for moving (`moveId` in `App.js`, `movePlaylistSong`), the description sits right of a smaller left cover (centered cover when there is none). Opening a playlist: the tile's cover flies to its place (`PlaylistTile` passes its on-screen rect, `CoverFlight`, `openFrom` / `flight` in `App.js`) and the page fades in; the page scrolls/stretches even when short; going back fades/sinks the page away (`closeGroup`); the page has no scroll bar and only scrolls when it is longer than the screen (rubber-band stretch otherwise); the playlists before/after the open one are drawn beside it in a row of pages (`swipePages`, `renderGroupPage`), so swiping left/right shows them while you drag and opens the next/previous playlist (`swipePan`, tuning constants `SWIPE_*` / `OPEN_FADE_MS` at the top of `App.js`). The move bar is a small bar without Done: tap the selected song again or press back to leave. The floating button of the Super-listener build is driven by `App.js`: it emits `musicFabMode` (`plus` on Songs, `new` on Playlists, `none` elsewhere), listens for `musicNewPlaylist`, and shows its own small New pill only when that build's button is missing (`global.__musicToolsFab`) |
| Share sheet (song / lyrics / cover cards + real audio file) | `src/ShareSheet.js` (uses `react-native-view-shot`; the card pictures are taken from a big hidden copy, `EXPORT_W` px wide, with the original cover) |
| Edit song (title/artist/album/cover/lyrics, in-app only) | `src/EditSong.js` + `src/edits.js` |
| Album editor | `src/AlbumEditor.js` |
| Online cover finder (iTunes) + lyrics finder (LRCLIB) | `src/Finders.js` |
| For You mixes (engine, artist-tag enrichment via Last.fm/iTunes, taste store) | `src/foryou/engine.js`, `enrich.js`, `store.js`, `ForYouUI.js`, `config.js` |
| Settings (sorting, theme, island, Mini games on/off, App language, library, export) | `src/SettingsScreen.js` |
| Mini games area: the player body is one `ScrollView` with two screens that stretches to the real screen edges (`marginHorizontal: -24`, the 24 px side space is put back in `contentContainerStyle`) so the cover and seek handle are never clipped. It rests only on the player or on the games (`snapToOffsets={[0, vpH]}`, `disableIntervalMomentum`, `decelerationRate={0.96}`), with no bounce / stretch. The player is exactly one screen tall and the Mini games area is another full screen below it, so when you scroll to the end the player controls are gone. Do not put `overflow: 'hidden'` or the 24 px padding back on the ScrollView itself. Games: Piano Tiles, Tic Tac Toe (vs computer or 2 players), Snake. Vertical drag scrolls (the old swipe-for-volume / swipe-up-for-lyrics gestures were removed). **Piano Tiles is the Gemini game** (offline analyzer → beatmap → canvas game) packed into ONE web page and shown full screen in a `react-native-webview` (`src/PianoGame.js` = host, `src/pianoGameHtml.js` = the generated page; do not edit by hand, regenerate it from the Gemini repo). **Background loading:** the moment the person starts scrolling down, `NowPlaying` mounts `PianoGame` invisibly (`active=false`, opacity 0, no touches); the page loads, the app reads the playing song's file in 3 MB pieces (`expo-file-system`, base64, one piece at a time with an acknowledgement), the page decodes it and builds the level for the saved difficulty without showing anything. Tapping the Piano Tiles card only makes it visible: the game's own home page (Difficulty, Ruleset, Speed, Theme) comes first, then PLAY starts at once when the level is ready, or shows a plain spinner when it is not. Changing the difficulty builds the new level quietly. The page is kept for the same song while the player is open and dropped when the song changes, the player closes, or Mini games is switched off. The page uses the app's colours (the app sends `bg/card/text/muted/accent/onAccent/track` through `window.__mtHost.theme`). Speed (0.5x–3x, Auto = natural) is a scroll-speed multiplier in the renderer (`settings.speed`); Theme `classic` (the colourful one) or `black` (pure black, white tiles) is `settings.gameTheme`. The player is paused while the game is open and resumes after. Phone back button: pause → game home → close. Setting in the app: `miniGames` (on/off) | `src/MiniGames.js`, `src/PianoGame.js`, `src/pianoGameHtml.js`, scroll + warm-up in `src/NowPlaying.js`; the build installs `react-native-webview` |
| App language (setting `language`): `tr('English text')` returns the text in the chosen language, anything not in the dictionary stays English. Add a language = one block in `DICT` + one line in `LANGUAGES`. Menus, tabs, settings and the game are translated; other texts are not yet | `src/i18n.js` (`setLanguage` is called in `Root()` of `App.js`) |
| Export library as JSON | `src/exportLibrary.js` |
| Themes/colors; UI styles (Classic, Neumorphism) | `src/theme.js`, `src/uiStyles.js` |
| Row/tile/seek bar/mini player components | `src/ui.js` |
| Favorites + playlists storage (`{ id, name, cover, desc, songIds }`) | `src/collections.js` |
| Tag reading without native lib; embedded cover reading | `src/tagReader.js`, `src/embeddedArt.js` |
| Cover dominant color | `src/coverColors.js` (+ native `CoverColor.kt`, JS fallback if missing) |
| Share/delete/blur native helpers | `src/songTools.js` (+ native `SongToolsModule.kt`). Everything shared goes out as a DOCUMENT (generic MIME type, so WhatsApp does not shrink pictures or refuse songs over 16 MB); card pictures are saved straight into `Download/`. `deleteSongFile` checks the file name behind the song id before Android's confirm box. |
| File sizes for sorting | `src/sizes.js` |
| First-run "Preparing" screen | `src/PrepScreen.js`, `src/firstRun.js` |
| First-run welcome tour (9 interactive pages, shown once right after the Preparing screen; Skip in the corner; flag `mm_onboard_done_v1`; the + / New button stays hidden while it is up because `fabMode` is `none`) | `src/Onboarding.js`, wired in `App.js` (`onboard`, `onboardSeenRef`, `onboardBackRef`) |
| Slide bar on right edge | `src/FastScroll.js` |
| Sorting, grouping, lyric parsing helpers | `src/utils.js` |

## Native modules (`native-android/`, package `com.mymusic.player`)
All registered through `EightDPackage.kt`. Names are what JS sees in `NativeModules`.
| JS name | File | Methods |
|---|---|---|
| `EightD` | `EightDModule.kt` + `EightDDsp.kt` | `start(uri,posMs,volume,playing)`, `stop`, `setPlaying`, `seekTo`, `setVolume`, `setParams(speed,intensity,room,reverb,bass,tilt)`, `tiltAvailable`, `getPosition`. Plays the same file with the 8D effect in parallel; the normal TrackPlayer keeps running muted as the clock/notification. |
| `CoverColor` | `CoverColor.kt` | main/second color of a cover |
| `SongTools` | `SongToolsModule.kt` | `shareSong`, `shareFiles(assetId, extraUris, title, pkg, asDocument)`, `saveToDownloads(srcPath, name, mime)`, `openInChrome(url)`, `blurTo` |

## State (AsyncStorage keys)
`mm_edits_v1`, `mm_favs_v1`, `mm_playlists_v1`, `mm_custom_albums_v1` (old, migrated), `mm_hidden_albums_v1` (old, discarded), `mm_sizes_v1`, `mm_glow_v2`, `mm_cover_pins_v1`, `mm_setup_done_v1`, `mm_taste_v1`, `mm_artist_tags_v1`, `mm_foryou_meta_v1`, `eightd.settings.v2`, `mm_snake_best_v1` (Snake best). Piano Tiles keeps its own settings and charts inside its web page (`mts_settings_v1` in the page's localStorage, `MagicTilesStudioDB` in its IndexedDB). Song audio files are never modified; edits live only inside the app.

## Contract with Music Plus (do not break without asking)
Super-listener's build scripts patch the **build copy** of these files by searching for exact text. If the anchor text moves, changes or is reformatted, the patch fails: "all-or-nothing" patches silently drop their feature (Karaoke button, online results on the home search) and the others stop the build. Treat these spots as frozen unless you also update the matching `patch-*.js` / `install-legal.js` in Super-listener:
- `App.js`: the import line `import * as ForYouStore from './src/foryou/store';`, the import line for `ForYouUI` (`MixTile, ForYouHeader`), the line `favsRef.current = favs;`, `const firstRunRef = useRef(false);`, the header block containing `<Text style={s.bigTitle}>My Music</Text>`, `const emptyBlock = (`, and the `Easing,\n} from 'react-native';` import tail.
- `src/NowPlaying.js`: `import * as Engine from './audioEngine';`, the heart button block with `onPress={onToggleFav}`, the 8D pill block with `onPress={onToggleEightD}`.
- `src/audioEngine.js`: `import { NativeModules } from 'react-native';`, `eight.song = song;`, the start of `seekTo(sec) {`, `TrackPlayer.setVolume(v)`, `eight.on = true;`, the `eight.on = false; try { Native.stop(); }` block, and the `await Native.start(eight.song.uri, …)` line.
- `src/EditSong.js`: `<Text style={st.topTitle}>Edit song</Text>`.
- `src/SettingsScreen.js`: the `useWindowDimensions,\n} from 'react-native';` import tail and the `</Animated.ScrollView>` + `{/* top bar */}` pair.
- `native-android/EightDPackage.kt` is **overridden** in Music Plus by Super-listener's own version (it also registers FileSaver, Island, Mka; it does not list `CoverColorModule`, so Music Plus falls back to the slower JS cover-color code).
- JS ↔ native names above (`EightD`, `Mka`, `SongTools`) are used by Super-listener code too.

## Gotchas
- `src/foryou/config.js` holds a Last.fm API key. Never paste it into docs or chats.
- `App.js` is ~1,700 lines in one component; prefer small, targeted edits over rewrites.
- Many UI strings are written for a non-programmer owner ("your songs", "the phone"); keep that plain tone.
- `eightd.settings.v2`: bump the version suffix if you change 8D defaults and want them applied to existing installs.
- Swiping the app away stops playback on purpose (`AppKilledPlaybackBehavior.StopPlaybackAndRemoveNotification`).

## Working with the owner
The owner (Aditya) builds only through GitHub Actions and installs the APK from Releases; he is not a mobile developer and has built these apps with AI help. Give complete, copy-pasteable file contents or exact find/replace blocks, explain in plain language, and say which file each change goes in.
