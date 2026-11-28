import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Icon } from '@/design-system/icons';
import type { SkIconName } from '@/design-system/icons';
import { Gradient } from '@/design-system/m2/Gradient';
import { ORB_STOPS, SERVICE_HUES, tileStops } from '@/design-system/m2/servicePalette';
import type { ServiceHue } from '@/design-system/m2/servicePalette';
import { useAmbientMotion, useLoop } from '@/design-system/m2/m2Motion';
import { color, font, fontWeight, motion, radius, space } from '@/design-system/theme';

/**
 * What the app shows while a page is still loading: a picture and a short line
 * that change together every couple of seconds. Every picture is the same
 * shape as the Ayush mark, a round gradient orb with a white line icon in it,
 * so the loader reads as one thing changing colour and icon. It opens on the
 * Ayush mark itself (as in the tab bar and the first paint in index.html), then
 * goes through what StudentKare is for: records, a doctor, lab tests,
 * medicines and so on, each in its own service colour. It replaces grey
 * placeholder bars and stray "Loading…" words, which read as a glitch.
 *
 * The lines say what StudentKare is for. They are not progress reports, so
 * none of them claims something is being fetched that may not be: the same
 * loader is shown to a visitor, a student and a partner.
 *
 * Under reduced motion nothing moves and the first slide stays. A screen
 * reader is told "Loading" once, not each line.
 */
export interface BrandLoadingSlide {
  line: MessageKey;
  /** The white line icon in the orb. */
  icon: SkIconName;
  /** The orb's gradient: the Ayush orb, or one of the service colours. */
  hue: 'ayush' | ServiceHue;
}

export const BRAND_LOADING_SLIDES: readonly BrandLoadingSlide[] = [
  { line: 'loading.line.ayush', icon: 'ayush-spark', hue: 'ayush' },
  { line: 'loading.line.records', icon: 'vault', hue: 'violet' },
  { line: 'loading.line.health', icon: 'heart-pulse', hue: 'rose' },
  { line: 'loading.line.doctor', icon: 'stetho', hue: 'blue' },
  { line: 'loading.line.labs', icon: 'lab', hue: 'teal' },
  { line: 'loading.line.medicines', icon: 'pill', hue: 'orange' },
  { line: 'loading.line.vaccines', icon: 'syringe', hue: 'green' },
  { line: 'loading.line.private', icon: 'shield', hue: 'indigo' },
];

/** How long one line stays before the next. */
export const LINE_MS = 1800;
const FADE_MS = 220;

export function BrandLoading({ label, animated = true }: { label?: string; animated?: boolean }): React.ReactElement {
  const t = useT();
  const motionAllowed = useAmbientMotion();
  const ambient = animated && motionAllowed;
  const pulse = useLoop(ambient, motion.duration.ambient);
  const scale = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.1, 1] });
  const halo = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.1, 0.35] });
  const turn = useLoop(ambient, motion.duration.orbit);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const [index, setIndex] = useState(0);
  const slide = BRAND_LOADING_SLIDES[index];
  const ayush = slide.hue === 'ayush';
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!ambient) return undefined;
    let swap: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: false }).start();
      swap = setTimeout(() => {
        setIndex((current) => (current + 1) % BRAND_LOADING_SLIDES.length);
        Animated.timing(fade, { toValue: 1, duration: FADE_MS, useNativeDriver: false }).start();
      }, FADE_MS);
    }, LINE_MS);
    return () => { clearInterval(timer); if (swap) clearTimeout(swap); };
  }, [ambient, fade]);

  const spoken = label ?? t('common.loading');
  return (
    <View style={styles.box} accessibilityRole="progressbar" accessibilityLabel={spoken} aria-busy testID="brand-loading">
      {/* Decorative for a screen reader: the status above is what it is told. */}
      <Animated.View style={[styles.slide, { opacity: fade }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.artBox} testID={`brand-loading-art-${slide.icon}`}>
          <Animated.View style={[styles.halo, { backgroundColor: ayush ? color.serviceIndigo : SERVICE_HUES[slide.hue as ServiceHue].light, opacity: halo, transform: [{ scale }] }]} />
          <Animated.View style={{ transform: [{ scale }] }}>
            <Gradient colors={ayush ? ORB_STOPS : tileStops(slide.hue as ServiceHue)} radial={{ x: 0.35, y: 0.3 }} style={styles.orb}>
              {/* Only the Ayush spark turns; the other icons sit still in a breathing orb. */}
              <Animated.View style={ayush ? { transform: [{ rotate }] } : null}>
                <Icon name={slide.icon} size={SPARK} color={color.onHero} />
              </Animated.View>
            </Gradient>
          </Animated.View>
        </View>
        <Text style={styles.line} aria-hidden testID="brand-loading-line">{t(slide.line)}</Text>
      </Animated.View>
      <Text style={styles.brand} aria-hidden>{t('loading.brand')}</Text>
    </View>
  );
}

const ORB = 64;
const SPARK = 30;

const styles = StyleSheet.create({
  box: { flex: 1, minHeight: 320, alignItems: 'center', justifyContent: 'center', gap: space.s12, padding: space.gutterPhone },
  slide: { alignItems: 'center', gap: space.s12 },
  artBox: { width: ORB * 1.7, height: ORB * 1.7, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: ORB * 1.5, height: ORB * 1.5, borderRadius: radius.full },
  orb: { width: ORB, height: ORB, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  line: { fontFamily: font.family.sans, fontSize: font.size.body, fontWeight: fontWeight(font.weight.heavy), color: color.text, textAlign: 'center' },
  brand: { fontFamily: font.family.sans, fontSize: font.size.caption, fontWeight: fontWeight(font.weight.strong), color: color.text2, textAlign: 'center' },
});
