import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Icon } from '@/design-system/icons';
import { Gradient } from '@/design-system/m2/Gradient';
import { ORB_STOPS } from '@/design-system/m2/servicePalette';
import { useAmbientMotion, useLoop } from '@/design-system/m2/m2Motion';
import { color, font, fontWeight, motion, radius, space } from '@/design-system/theme';

/**
 * What the app shows while a page is still loading: the Ayush mark (the orb
 * with its spark, as in the tab bar), breathing while the spark turns slowly,
 * and a short line that changes every couple of seconds. It replaces grey
 * placeholder bars and stray "Loading…" words, which read as a glitch between
 * pages.
 *
 * The lines say what StudentKare is for. They are not progress reports, so
 * none of them claims something is being fetched that may not be: the same
 * loader is shown to a visitor, a student and a partner.
 *
 * Under reduced motion the mark is still and the first line stays. A screen
 * reader is told "Loading" once, not each line.
 */
export const BRAND_LOADING_LINES: readonly MessageKey[] = [
  'loading.line.records',
  'loading.line.health',
  'loading.line.care',
  'loading.line.campus',
];

/** How long one line stays before the next. */
export const LINE_MS = 1800;
const FADE_MS = 220;

export function BrandLoading({ label }: { label?: string }): React.ReactElement {
  const t = useT();
  const ambient = useAmbientMotion();
  const pulse = useLoop(ambient, motion.duration.ambient);
  const scale = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.1, 1] });
  const halo = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.1, 0.35] });
  const turn = useLoop(ambient, motion.duration.orbit);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const [line, setLine] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!ambient) return undefined;
    let swap: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: false }).start();
      swap = setTimeout(() => {
        setLine((current) => (current + 1) % BRAND_LOADING_LINES.length);
        Animated.timing(fade, { toValue: 1, duration: FADE_MS, useNativeDriver: false }).start();
      }, FADE_MS);
    }, LINE_MS);
    return () => { clearInterval(timer); if (swap) clearTimeout(swap); };
  }, [ambient, fade]);

  const spoken = label ?? t('common.loading');
  return (
    <View style={styles.box} accessibilityRole="progressbar" accessibilityLabel={spoken} aria-busy testID="brand-loading">
      <View style={styles.orbBox} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Animated.View style={[styles.halo, { opacity: halo, transform: [{ scale }] }]} />
        <Animated.View style={{ transform: [{ scale }] }}>
          <Gradient colors={ORB_STOPS} radial={{ x: 0.35, y: 0.3 }} style={styles.orb}>
            <Animated.View style={{ transform: [{ rotate }] }}>
              <Icon name="ayush-spark" size={SPARK} color={color.onHero} />
            </Animated.View>
          </Gradient>
        </Animated.View>
      </View>
      {/* Decorative for a screen reader: the status above is what it is told. */}
      <Animated.View style={{ opacity: fade }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={styles.line} aria-hidden testID="brand-loading-line">{t(BRAND_LOADING_LINES[line])}</Text>
      </Animated.View>
      <Text style={styles.brand} aria-hidden>{t('loading.brand')}</Text>
    </View>
  );
}

const ORB = 64;
const SPARK = 30;

const styles = StyleSheet.create({
  box: { flex: 1, minHeight: 320, alignItems: 'center', justifyContent: 'center', gap: space.s12, padding: space.gutterPhone },
  orbBox: { width: ORB * 1.6, height: ORB * 1.6, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: ORB * 1.5, height: ORB * 1.5, borderRadius: radius.full, backgroundColor: color.serviceIndigo },
  orb: { width: ORB, height: ORB, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  line: { fontFamily: font.family.sans, fontSize: font.size.body, fontWeight: fontWeight(font.weight.heavy), color: color.text, textAlign: 'center' },
  brand: { fontFamily: font.family.sans, fontSize: font.size.caption, fontWeight: fontWeight(font.weight.strong), color: color.text2, textAlign: 'center' },
});
