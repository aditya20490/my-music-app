// The player when the phone is turned sideways (NowPlaying switches to this by itself).
// Left: the cover. Right: song name, heart, the seek bar and the buttons, and at the bottom the three tabs (Cover / Lyrics / Info).
// There is no 8D, no karaoke and no volume bar here, and no mini games (they live under the upright player).
// How the cover looks is a setting (Settings > Landscape player):
//   mixed  = big half-screen cover on the Cover tab, small square cover on Lyrics and Info
//   half   = big half-screen cover on every tab
//   square = square cover on every tab
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Animated } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './theme';
import { Art, SeekBar } from './ui';
import { CoverShow } from './CoverShow';
import { formatTime } from './utils';
import { tr } from './i18n';

// the same color with a different see-through amount (a gradient to "transparent" would turn grey)
function withAlpha(c, a) {
  let r = 0;
  let g = 0;
  let b = 0;
  const m6 = /^#([0-9a-f]{6})$/i.exec(c || '');
  const m3 = /^#([0-9a-f]{3})$/i.exec(c || '');
  if (m6) {
    r = parseInt(m6[1].slice(0, 2), 16);
    g = parseInt(m6[1].slice(2, 4), 16);
    b = parseInt(m6[1].slice(4, 6), 16);
  } else if (m3) {
    r = parseInt(m3[1][0] + m3[1][0], 16);
    g = parseInt(m3[1][1] + m3[1][1], 16);
    b = parseInt(m3[1][2] + m3[1][2], 16);
  }
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}

// The big cover: it fills the whole left half (edge to edge) and melts into the background on its right side.
function BigCover({ song, covers, pinned, currentTime }) {
  const { t } = useTheme();
  const [box, setBox] = useState(null);
  const multi = covers && covers.length >= 2;
  const S = box ? Math.ceil(Math.max(box.w, box.h)) : 0;
  return (
    <View
      pointerEvents="none"
      style={{ flex: 1, overflow: 'hidden', backgroundColor: t.card }}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 0 && h > 0 && (!box || box.w !== w || box.h !== h)) setBox({ w, h });
      }}
    >
      {box ? (
        <View style={{ position: 'absolute', left: Math.round((box.w - S) / 2), top: Math.round((box.h - S) / 2) }}>
          {multi ? (
            <CoverShow key={song.id} covers={covers} size={S} radius={0} currentTime={currentTime} pinned={pinned} />
          ) : (
            <Art song={song} size={S} radius={0} />
          )}
        </View>
      ) : null}
      <LinearGradient
        pointerEvents="none"
        colors={[withAlpha(t.bg, 0), withAlpha(t.bg, 0.55), t.bg]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '34%' }}
      />
    </View>
  );
}

export default function LandscapePlayer({
  song,
  page,
  setPage,
  lyrFull,
  parsed,
  activeLine,
  lyricsLoading,
  lyrError,
  infoRows,
  infoLoading,
  infoError,
  currentTime,
  duration,
  playing,
  shuffle,
  repeat,
  isFav,
  covers,
  pinnedCover,
  landCover,
  insets,
  width,
  height,
  tx,
  cardOpacity,
  panHandlers,
  coverBox,
  onMeasure,
  flash,
  onCoverTap,
  onCoverLong,
  onClose,
  onToggleFav,
  onGlow,
  onEdit,
  versionCount,
  onVersions,
  onToggleShuffle,
  onPrev,
  onNext,
  onTogglePlay,
  onCycleRepeat,
  onSeek,
  onLyricTap,
}) {
  const { t, s } = useTheme();
  const [dim, setDim] = useState(null);
  const W = dim ? dim.w : width;
  const H = dim ? dim.h : height;
  const L = (insets && insets.left) || 0;
  const R = (insets && insets.right) || 0;
  const T = (insets && insets.top) || 0;
  const B = (insets && insets.bottom) || 0;

  const mode = landCover === 'half' || landCover === 'square' ? landCover : 'mixed';
  const big = mode === 'half' || (mode === 'mixed' && page === 'player');
  const sq = Math.max(120, Math.min(H - T - B - 28, Math.round(W * 0.42)));
  const leftW = big ? Math.round(W * 0.5) : L + 24 + sq;
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  // lyrics: keep the line that is being sung in view
  const lyrScroll = useRef(null);
  const lineY = useRef({});
  const listH = useRef(0);
  const songId = song ? song.id : null;
  useEffect(() => {
    lineY.current = {};
  }, [songId]);
  useEffect(() => {
    if (page !== 'lyrics' || activeLine < 0 || !lyrScroll.current) return;
    const y = lineY.current[activeLine];
    if (typeof y === 'number') lyrScroll.current.scrollTo({ y: Math.max(0, y - listH.current * 0.3), animated: true });
  }, [activeLine, page, lyrFull]);

  const tabs = [
    { key: 'player', icon: 'image', label: tr('Cover') },
    { key: 'lyrics', icon: 'document-text', label: tr('Lyrics') },
    { key: 'info', icon: 'information-circle', label: tr('Info') },
  ];

  const playCircle = (size) => (
    <TouchableOpacity onPress={onTogglePlay} activeOpacity={0.85}>
      <LinearGradient
        colors={[t.accent, t.accent2]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons
          name={playing ? 'pause' : 'play'}
          size={Math.round(size * 0.5)}
          color={t.onAccent}
          style={playing ? null : { marginLeft: Math.round(size * 0.06) }}
        />
      </LinearGradient>
    </TouchableOpacity>
  );

  // ----- the part in the middle of the right side -----
  let middle = null;
  if (page === 'player') {
    middle = (
      <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 6 }}>
        <SeekBar progress={progress} onSeek={(f) => onSeek(f * duration)} />
        <View style={s.timeRow}>
          <Text style={s.time}>{formatTime(currentTime)}</Text>
          <Text style={s.time}>{formatTime(duration)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
          <TouchableOpacity onPress={onToggleShuffle} style={s.ctrlSmall}>
            <Ionicons name="shuffle" size={26} color={shuffle ? t.accent : t.muted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onPrev} style={s.ctrlMid}>
            <Ionicons name="play-skip-back" size={32} color={t.text} />
          </TouchableOpacity>
          {playCircle(66)}
          <TouchableOpacity onPress={onNext} style={s.ctrlMid}>
            <Ionicons name="play-skip-forward" size={32} color={t.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onCycleRepeat} style={s.ctrlSmall}>
            <Ionicons name="repeat" size={26} color={repeat === 'off' ? t.muted : t.accent} />
            {repeat === 'one' ? <Text style={[s.repeatOne, { color: t.accent }]}>1</Text> : null}
          </TouchableOpacity>
        </View>
      </View>
    );
  } else {
    let list;
    if (page === 'lyrics') {
      if (lyricsLoading) {
        list = (
          <View style={s.pageCenter}>
            <ActivityIndicator color={t.accent} size="large" />
          </View>
        );
      } else if (parsed.lines.length === 0) {
        list = (
          <View style={s.pageCenter}>
            <Ionicons name="document-text-outline" size={40} color={t.muted} />
            <Text style={s.pageEmptyText}>No lyrics found inside this song's file.</Text>
            {lyrError ? <Text style={s.pageErrorText}>{lyrError}</Text> : null}
          </View>
        );
      } else {
        const fs = lyrFull ? 30 : 24;
        list = (
          <ScrollView
            ref={lyrScroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: 16, paddingBottom: Math.round(H * 0.4), paddingRight: 8 }}
          >
            {parsed.lines.map((line, i) => {
              const on = parsed.synced && i === activeLine;
              const wordMode = on && line.words && line.words.length > 0;
              return (
                <TouchableOpacity
                  key={i}
                  activeOpacity={parsed.synced ? 0.6 : 1}
                  onPress={() => onLyricTap(line)}
                  onLayout={(e) => {
                    lineY.current[i] = e.nativeEvent.layout.y;
                  }}
                >
                  <Text
                    style={{
                      color: t.text,
                      fontSize: fs,
                      lineHeight: Math.round(fs * 1.3),
                      fontWeight: '800',
                      textAlign: 'left',
                      paddingVertical: 7,
                      opacity: parsed.synced && !on ? 0.38 : 1,
                    }}
                  >
                    {wordMode
                      ? line.words.map((w, wi) => (
                          <Text key={wi} style={{ opacity: currentTime + 0.05 >= w.t ? 1 : 0.45 }}>
                            {w.text}
                          </Text>
                        ))
                      : line.text === ''
                      ? ' '
                      : line.text}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        );
      }
    } else if (infoLoading) {
      list = (
        <View style={s.pageCenter}>
          <ActivityIndicator color={t.accent} size="large" />
        </View>
      );
    } else {
      list = (
        <ScrollView showsVerticalScrollIndicator={false}>
          {infoRows.map((r, i) => (
            <View key={i} style={s.infoRow}>
              <Text style={s.infoLabel}>{r[0]}</Text>
              <Text style={s.infoValue}>{r[1]}</Text>
            </View>
          ))}
          {infoError ? <Text style={s.pageErrorText}>{infoError}</Text> : null}
        </ScrollView>
      );
    }
    middle = (
      <View style={{ flex: 1 }}>
        <View
          style={{ flex: 1, marginTop: 4 }}
          onLayout={(e) => {
            listH.current = e.nativeEvent.layout.height;
          }}
        >
          {list}
        </View>
        {/* a small bar so the song can still be controlled here */}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <TouchableOpacity onPress={onPrev} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play-skip-back" size={24} color={t.text} />
          </TouchableOpacity>
          {playCircle(44)}
          <TouchableOpacity onPress={onNext} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play-skip-forward" size={24} color={t.text} />
          </TouchableOpacity>
          <Text style={[s.time, { marginLeft: 6, minWidth: 34 }]}>{formatTime(currentTime)}</Text>
          <View style={{ flex: 1, marginHorizontal: 6 }}>
            <SeekBar progress={progress} onSeek={(f) => onSeek(f * duration)} />
          </View>
          <Text style={[s.time, { minWidth: 34, textAlign: 'right' }]}>{formatTime(duration)}</Text>
        </View>
      </View>
    );
  }

  const roundBtn = { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' };

  return (
    <View
      style={{ flex: 1, flexDirection: 'row' }}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 0 && h > 0 && (!dim || dim.w !== w || dim.h !== h)) setDim({ w, h });
      }}
    >
      {/* left: the cover (swipe it to change the song, double tap = 10 seconds back / forward, hold = choose a cover) */}
      <Animated.View
        style={{
          width: leftW,
          opacity: cardOpacity,
          transform: [{ translateX: tx }],
          justifyContent: 'center',
          paddingTop: big ? 0 : T,
          paddingBottom: big ? 0 : B,
          paddingLeft: big ? 0 : L + 24,
        }}
        {...panHandlers}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={(e) => onCoverTap(e, e.nativeEvent.locationX < (big ? leftW : sq) / 2 ? -1 : 1)}
          onLongPress={onCoverLong}
          delayLongPress={450}
          style={big ? { flex: 1 } : { width: sq, height: sq }}
        >
          <View ref={coverBox} collapsable={false} onLayout={onMeasure} pointerEvents="none" style={big ? { flex: 1 } : { width: sq, height: sq }}>
            {big ? (
              <BigCover song={song} covers={covers} pinned={pinnedCover} currentTime={currentTime} />
            ) : covers.length >= 2 ? (
              <CoverShow key={song.id} covers={covers} size={sq} radius={14} currentTime={currentTime} pinned={pinnedCover} />
            ) : (
              <Art song={song} size={sq} radius={14} />
            )}
          </View>
          {flash !== 0 ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                [flash < 0 ? 'left' : 'right']: 0,
                width: '45%',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View style={{ alignItems: 'center', padding: 14, borderRadius: 40, backgroundColor: 'rgba(0,0,0,0.55)' }}>
                <Ionicons name={flash < 0 ? 'play-back' : 'play-forward'} size={28} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800', marginTop: 2 }}>{flash < 0 ? '-10s' : '+10s'}</Text>
              </View>
            </View>
          ) : null}
        </TouchableOpacity>
      </Animated.View>

      {/* right: name, buttons, tabs */}
      <View style={{ flex: 1, paddingLeft: big ? 6 : 26, paddingRight: R + 26, paddingTop: T + 12, paddingBottom: B + 8 }}>
        {!lyrFull ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }} numberOfLines={1}>
                {song.title}
              </Text>
              <Text style={{ color: t.muted, fontSize: 16, fontWeight: '600', marginTop: 1 }} numberOfLines={1}>
                {song.artist || 'Unknown artist'}
                {song.album ? '  •  ' + song.album : ''}
              </Text>
            </View>
            {versionCount > 1 ? (
              <TouchableOpacity onPress={onVersions} style={roundBtn}>
                <Ionicons name="layers" size={22} color={t.accent} />
              </TouchableOpacity>
            ) : null}
            {onEdit ? (
              <TouchableOpacity onPress={onEdit} style={roundBtn}>
                <Ionicons name="create-outline" size={22} color={t.text} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={onGlow} style={roundBtn}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: t.accent,
                  borderWidth: 1.5,
                  borderColor: 'rgba(255,255,255,0.85)',
                }}
              >
                <Ionicons name="color-wand" size={16} color={t.onAccent} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity onPress={onToggleFav} style={roundBtn}>
              <Ionicons name={isFav ? 'heart' : 'heart-outline'} size={26} color={isFav ? t.accent : t.text} />
            </TouchableOpacity>
          </View>
        ) : null}

        {middle}

        {!lyrFull ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            {tabs.map((tab) => {
              const on = page === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={{ alignItems: 'center', paddingVertical: 4, minWidth: 80 }}
                  onPress={() => setPage(tab.key)}
                  activeOpacity={0.7}
                >
                  <Ionicons name={tab.icon} size={22} color={on ? t.accent : t.muted} />
                  <Text style={[s.pageTabText, on && { color: t.accent }]}>{tab.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
      </View>

      {/* close (back to the song list) */}
      <TouchableOpacity
        onPress={onClose}
        activeOpacity={0.8}
        style={{
          position: 'absolute',
          left: L + 10,
          top: T + 10,
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(0,0,0,0.38)',
        }}
      >
        <Ionicons name="chevron-down" size={26} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}
