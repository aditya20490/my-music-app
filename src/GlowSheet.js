// The "Background glow" sheet of the full-screen player, built like an iOS sheet:
//  - it slides up from the bottom when it opens and slides back down when it closes
//  - a small grabber line on top: pull the sheet down (from anywhere on it) to close it.
//    Tapping the dark area, the round x, or the phone's back button closes it too, with the same slide
//  - the looks match the Settings page: grouped cards, small uppercase titles, round checkmarks
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, Animated, Easing, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { GLOW_STYLES, GLOW_COLORS } from './PlayerGlow';

const OPEN_MS = 440;
const CLOSE_MS = 300;
const OPEN_EASE = Easing.bezier(0.32, 0.72, 0, 1); // the curve iOS uses for its sheets: fast start, long soft landing
const CLOSE_EASE = Easing.bezier(0.4, 0, 0.2, 1);

// A small uppercase title with a rounded card under it (the same as the Settings page)
function Section({ title, c, children }) {
  return (
    <View>
      <Text
        style={{
          color: c.muted,
          fontSize: 12.5,
          fontWeight: '700',
          letterSpacing: 0.9,
          textTransform: 'uppercase',
          marginTop: 16,
          marginBottom: 8,
          marginLeft: 22,
        }}
      >
        {title}
      </Text>
      <View style={{ marginHorizontal: 16, borderRadius: 18, backgroundColor: c.group, overflow: 'hidden' }}>{children}</View>
    </View>
  );
}

// The round checkmark (filled when picked, an empty ring when not)
function Check({ on, c }) {
  return on ? (
    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="checkmark" size={16} color={c.onAccent} />
    </View>
  ) : (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: c.ring }} />
  );
}

// One line of the list: a small colored icon, the name and the checkmark
function ChoiceRow({ icon, tint, title, on, onPress, last, c }) {
  return (
    <View>
      <Pressable onPress={onPress} android_disableSound style={({ pressed }) => ({ backgroundColor: pressed ? c.tile : 'transparent' })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingLeft: 16, paddingRight: 14 }}>
          <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: tint, alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
            <Ionicons name={icon} size={18} color="#FFFFFF" />
          </View>
          <Text style={{ flex: 1, color: c.text, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>
            {title}
          </Text>
          <Check on={on} c={c} />
        </View>
      </Pressable>
      {!last ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginLeft: 60 }} /> : null}
    </View>
  );
}

// A color: a round dot, with a ring around it when it is the picked one (like the iOS color picker)
function Dot({ color, on, onPress, cell, outer, c }) {
  const inner = outer - 10;
  return (
    <Pressable onPress={onPress} style={{ width: cell, height: outer + 8, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: outer,
          height: outer,
          borderRadius: outer / 2,
          borderWidth: 2.5,
          borderColor: on ? c.text : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: inner,
            height: inner,
            borderRadius: inner / 2,
            backgroundColor: color,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(255,255,255,0.22)',
          }}
        />
      </View>
    </Pressable>
  );
}

const GlowSheet = forwardRef(function GlowSheet({ glow, onChange, onClose }, ref) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const dark = !!t.isDark;
  const c = {
    sheet: dark ? '#1C1C1E' : '#F2F2F7',
    group: dark ? '#2C2C2E' : '#FFFFFF',
    tile: dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
    line: dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)',
    ring: dark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.22)',
    grabber: dark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.25)',
    chip: dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)',
    text: t.text,
    muted: t.muted,
    accent: t.accent,
    onAccent: t.onAccent,
  };

  const slide = useRef(new Animated.Value(height)).current; // how far the sheet is pushed down (0 = fully open)
  const sheetH = useRef(0);
  const [h, setH] = useState(0);
  const started = useRef(false);
  const closing = useRef(false);
  const scrollY = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // ----- slide up -----
  const startOpen = () => {
    if (started.current) return;
    started.current = true;
    Animated.timing(slide, { toValue: 0, duration: OPEN_MS, easing: OPEN_EASE, useNativeDriver: true }).start();
  };

  const onSheetLayout = (e) => {
    const lh = e.nativeEvent.layout.height;
    if (!(lh > 0)) return;
    sheetH.current = lh;
    setH(lh);
    if (!started.current) {
      slide.setValue(lh); // right below the screen edge, so the slide starts the moment it is visible
      startOpen();
    }
  };

  // safety: if the size was never reported, open anyway
  useEffect(() => {
    const id = setTimeout(startOpen, 300);
    return () => clearTimeout(id);
  }, []);

  // ----- slide down (from the button, the dark area, the back button, or after pulling it down) -----
  const close = (from) => {
    if (closing.current) return;
    closing.current = true;
    const target = Math.max(sheetH.current, 240) + 30;
    const done = Math.max(0, Math.min(1, (from || 0) / target)); // how much of the way down it already is
    Animated.timing(slide, {
      toValue: target,
      duration: Math.max(160, Math.round(CLOSE_MS * (1 - done))),
      easing: CLOSE_EASE,
      useNativeDriver: true,
    }).start(() => {
      if (onCloseRef.current) onCloseRef.current();
    });
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useImperativeHandle(ref, () => ({ close: () => closeRef.current(0) }), []);

  // ----- pull down to close -----
  const springBack = () => Animated.spring(slide, { toValue: 0, bounciness: 0, speed: 16, useNativeDriver: true }).start();
  const pan = useRef(
    PanResponder.create({
      // takes over only when the finger moves down (and the list inside is at its top), so taps and scrolling keep working
      onMoveShouldSetPanResponderCapture: (e, g) => !closing.current && g.dy > 8 && g.dy > Math.abs(g.dx) * 1.5 && scrollY.current <= 0,
      onPanResponderGrant: () => {
        slide.stopAnimation();
      },
      onPanResponderMove: (e, g) => {
        slide.setValue(Math.max(0, g.dy));
      },
      onPanResponderRelease: (e, g) => {
        if (g.dy > 100 || g.vy > 0.9) closeRef.current(g.dy);
        else springBack();
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => springBack(),
    })
  ).current;

  // ----- sizes -----
  const cols = 7;
  const cell = Math.floor((width - 32 - 24) / cols); // width of one color
  const outer = Math.min(40, cell - 2);
  const tileW = Math.floor((width - 32 - 20 - 3 * 8) / 4); // 4 style tiles per line

  const scrimOp = slide.interpolate({ inputRange: [0, Math.max(h, 1)], outputRange: [0.4, 0], extrapolate: 'clamp' });

  const swatches = GLOW_COLORS.filter((x) => x.key !== 'cover' && x.key !== 'theme');

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: scrimOp }]}>
        <Pressable style={{ flex: 1 }} onPress={() => close(0)} />
      </Animated.View>

      <Animated.View
        {...pan.panHandlers}
        onLayout={onSheetLayout}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: c.sheet,
          borderTopLeftRadius: 32,
          borderTopRightRadius: 32,
          paddingBottom: insets.bottom + 12,
          elevation: 24,
          transform: [{ translateY: slide }],
        }}
      >
        {/* the grabber */}
        <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: 10 }}>
          <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: c.grabber }} />
        </View>

        {/* the title in the middle, the round x on the right */}
        <View style={{ height: 40, justifyContent: 'center' }}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>Background glow</Text>
          <Pressable
            onPress={() => close(0)}
            hitSlop={10}
            style={{
              position: 'absolute',
              right: 16,
              width: 30,
              height: 30,
              borderRadius: 15,
              backgroundColor: c.chip,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="close" size={17} color={c.muted} />
          </Pressable>
        </View>

        <ScrollView
          style={{ maxHeight: height * 0.66 }}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          scrollEventThrottle={16}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          contentContainerStyle={{ paddingBottom: 6 }}
        >
          <Section title="Style" c={c}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 10, gap: 8 }}>
              {GLOW_STYLES.map((g) => {
                const on = glow.style === g.key;
                return (
                  <Pressable
                    key={g.key}
                    onPress={() => onChange({ style: g.key })}
                    style={({ pressed }) => ({
                      width: tileW,
                      height: 64,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: on ? c.accent : c.tile,
                      opacity: pressed && !on ? 0.65 : 1,
                    })}
                  >
                    <Ionicons name={g.icon} size={22} color={on ? c.onAccent : c.muted} />
                    <Text
                      style={{ marginTop: 6, fontSize: 11.5, fontWeight: '600', color: on ? c.onAccent : c.text, paddingHorizontal: 4 }}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {g.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section title="Color" c={c}>
            <ChoiceRow icon="image" tint="#8E6BFF" title="Cover colors" on={glow.color === 'cover'} onPress={() => onChange({ color: 'cover' })} c={c} />
            <ChoiceRow icon="color-palette" tint="#FF9F0A" title="App theme color" on={glow.color === 'theme'} onPress={() => onChange({ color: 'theme' })} last c={c} />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginLeft: 16 }} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingVertical: 8 }}>
              {swatches.map((sw) => (
                <Dot key={sw.key} color={sw.swatch} on={glow.color === sw.key} onPress={() => onChange({ color: sw.key })} cell={cell} outer={outer} c={c} />
              ))}
            </View>
          </Section>
        </ScrollView>
      </Animated.View>
    </View>
  );
});

export default GlowSheet;
