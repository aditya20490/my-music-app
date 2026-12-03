// "Getting your music ready" screen. Shown only the first time the app is opened,
// while the songs are being found and read. It sits on top of the app, so the app
// can finish loading quietly behind it, then it fades away.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './theme';

export default function PrepScreen({ visible, phase, done, total }) {
  const { t } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const fade = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const bar = useRef(new Animated.Value(0.04)).current;

  // gentle pulsing icon
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.12, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  // progress bar: finding = a little, reading = grows with the songs, finishing = almost full
  useEffect(() => {
    let target = 0.06;
    if (phase === 'read') target = total > 0 ? 0.12 + 0.78 * Math.min(1, done / total) : 0.3;
    else if (phase === 'finish') target = 1;
    Animated.timing(bar, { toValue: target, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  }, [phase, done, total, bar]);

  // fade away when everything is ready
  useEffect(() => {
    if (visible) {
      fade.setValue(1);
      setMounted(true);
      return;
    }
    Animated.timing(fade, { toValue: 0, duration: 450, useNativeDriver: true }).start(() => setMounted(false));
  }, [visible, fade]);

  if (!mounted) return null;

  let label = 'Finding your songs…';
  if (phase === 'read') label = total > 0 ? 'Reading song details  ' + done + ' / ' + total : 'Reading song details…';
  else if (phase === 'finish') label = 'Almost done…';

  const width = bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFillObject, { backgroundColor: t.bg, opacity: fade, zIndex: 1000, elevation: 1000, alignItems: 'center', justifyContent: 'center', padding: 36 }]}
    >
      <Animated.View style={{ transform: [{ scale: pulse }], marginBottom: 24 }}>
        <Ionicons name="musical-notes" size={72} color={t.accent} />
      </Animated.View>
      <Text style={{ color: t.text, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>Getting your music ready</Text>
      <Text style={{ color: t.muted, fontSize: 14, textAlign: 'center', marginTop: 10, lineHeight: 20 }}>
        Setting things up for the first time. This only happens once, so please keep the app open for a moment.
      </Text>
      <View style={{ width: '78%', height: 6, borderRadius: 3, backgroundColor: t.track, marginTop: 32, overflow: 'hidden' }}>
        <Animated.View style={{ width, height: 6, borderRadius: 3, backgroundColor: t.accent }} />
      </View>
      <Text style={{ color: t.muted, fontSize: 13, marginTop: 14 }}>{label}</Text>
    </Animated.View>
  );
}
