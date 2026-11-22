import type { MessageKey } from '@/i18n';
import type { SkIllustrationName } from '@/design-system/icons';

/**
 * The five "Check in on yourself" tools, shared by the web banner
 * (LandingWellnessSlides.tsx) and the phone app's row (LandingWellnessRowNative.tsx).
 */
export type SlideHue = 'blue' | 'teal' | 'orange' | 'rose' | 'indigo';
export type WellnessTool = 'hydration' | 'vision' | 'body' | 'vitals' | 'sleep';

export interface WellnessSlide {
  id: WellnessTool;
  href: string;
  art: SkIllustrationName;
  hue: SlideHue;
  label: MessageKey;
  title: MessageKey;
  body: MessageKey;
  cta: MessageKey;
}

export const WELLNESS_SLIDES: ReadonlyArray<WellnessSlide> = [
  { id: 'hydration', href: '/calculators?tool=hydration', art: 'illustration-wellness-hydration', hue: 'blue', label: 'landing.home.check.hydration.label', title: 'landing.home.check.hydration.title', body: 'landing.home.check.hydration.body', cta: 'landing.home.check.hydration.cta' },
  { id: 'vision', href: '/calculators?tool=vision', art: 'illustration-wellness-vision', hue: 'teal', label: 'landing.home.check.vision.label', title: 'landing.home.check.vision.title', body: 'landing.home.check.vision.body', cta: 'landing.home.check.vision.cta' },
  { id: 'body', href: '/calculators?tool=body', art: 'illustration-wellness-body', hue: 'orange', label: 'landing.home.check.body.label', title: 'landing.home.check.body.title', body: 'landing.home.check.body.body', cta: 'landing.home.check.body.cta' },
  { id: 'vitals', href: '/calculators?tool=vitals', art: 'illustration-wellness-vitals', hue: 'rose', label: 'landing.home.check.vitals.label', title: 'landing.home.check.vitals.title', body: 'landing.home.check.vitals.body', cta: 'landing.home.check.vitals.cta' },
  { id: 'sleep', href: '/calculators?tool=sleep', art: 'illustration-wellness-sleep', hue: 'indigo', label: 'landing.home.check.sleep.label', title: 'landing.home.check.sleep.title', body: 'landing.home.check.sleep.body', cta: 'landing.home.check.sleep.cta' },
];
