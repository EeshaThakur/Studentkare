import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useT } from '@/i18n';
import { Icon, Illustration } from '@/design-system/icons';
import { SERVICE_HUES } from '@/design-system/m2/servicePalette';
import { color } from '@/design-system/theme';
import { skTokens } from '@/theme/tokens/generated/skTokens';
import { WELLNESS_SLIDES } from './wellnessSlides';
import type { WellnessTool } from './wellnessSlides';

const { radius, space } = skTokens;
const { size, weight } = skTokens.font;
const strong = weight.strong === 700 ? '700' : '800';

/**
 * "Check in on yourself" in the phone app: the same five tools as the web
 * banner, as one row the person swipes. It does not move by itself. Each card
 * opens that calculator; the calculators run on the device and save nothing.
 */
export function LandingWellnessRowNative({ onOpen }: { onOpen: (tool: WellnessTool) => void }): React.ReactElement {
  const t = useT();
  const total = WELLNESS_SLIDES.length;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={CARD_WIDTH + space.s12} decelerationRate="fast"
      contentContainerStyle={styles.row} testID="landing-wellness-row">
      {WELLNESS_SLIDES.map((slide, index) => {
        const hue = SERVICE_HUES[slide.hue];
        return (
          <Pressable key={slide.id} accessibilityRole="button"
            accessibilityLabel={`${t('landing.home.check.slideOf', { label: t(slide.label), n: index + 1, total })}. ${t(slide.title)}. ${t(slide.cta)}`}
            onPress={() => onOpen(slide.id)} style={[styles.card, { backgroundColor: hue.deep }]} testID={`landing-wellness-card-${slide.id}`}>
            <View style={[styles.blob, { backgroundColor: hue.light }]} />
            <Text style={styles.label}>{t(slide.label)}</Text>
            <View style={styles.art}><Illustration name={slide.art} width={150} height={120} /></View>
            <Text style={styles.title}>{t(slide.title)}</Text>
            <Text style={styles.body}>{t(slide.body)}</Text>
            <View style={styles.cta}>
              <Text style={[styles.ctaText, { color: hue.deep }]}>{t(slide.cta)}</Text>
              <Icon name="arrow-right" size={16} color={hue.deep} strokeWidth={2.4} />
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const CARD_WIDTH = 264;
const styles = StyleSheet.create({
  row: { gap: space.s12, paddingRight: space.s16 },
  card: { width: CARD_WIDTH, borderRadius: radius.xl, padding: space.s16, gap: space.s8, overflow: 'hidden' },
  blob: { position: 'absolute', right: -50, top: -50, width: 180, height: 180, borderRadius: 90, opacity: 0.28 },
  label: { color: color.onHero, fontSize: size.caption, fontWeight: strong, letterSpacing: 1, textTransform: 'uppercase' },
  art: { alignItems: 'center' },
  title: { color: color.onHero, fontSize: size.title, fontWeight: strong },
  body: { color: color.onHero, fontSize: size.body, flexGrow: 1 },
  cta: { minHeight: 48, borderRadius: radius.full, backgroundColor: color.onHero, paddingHorizontal: space.s16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ctaText: { fontSize: size.body, fontWeight: strong },
});
