import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Icon, Illustration, type SkIllustrationName } from '@/design-system/icons';

/**
 * "Check in on yourself": one banner with five slides on the public home page
 * (Krishna, 2026-11-16; design board artboard "Wellness tools"). Each slide is
 * a link to one of the public calculators, which run in the browser and save
 * nothing. The banner moves by itself every few seconds, and stops whenever
 * someone is pointing at it, has keyboard focus in it, has pressed pause, or
 * has asked their device for reduced motion.
 */
type SlideHue = 'blue' | 'teal' | 'orange' | 'rose' | 'indigo';
export type WellnessTool = 'hydration' | 'vision' | 'body' | 'vitals' | 'sleep';

interface WellnessSlide {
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

/** How long one slide stays before the banner moves on. */
export const SLIDE_MS = 6000;
const SWIPE_PX = 40;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function LandingWellnessSlides(): React.ReactElement {
  const t = useT();
  const total = WELLNESS_SLIDES.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [still] = useState(prefersReducedMotion);
  const touchX = useRef<number | null>(null);

  const go = useCallback((next: number) => setIndex(((next % total) + total) % total), [total]);
  const moving = !still && !paused && !hovered && !focused;

  useEffect(() => {
    if (!moving) return undefined;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % total), SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [moving, total]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); go(index + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(index - 1); }
  };
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touchX.current;
    touchX.current = null;
    const end = event.changedTouches[0]?.clientX;
    if (start === null || end === undefined) return;
    if (end - start > SWIPE_PX) go(index - 1);
    if (start - end > SWIPE_PX) go(index + 1);
  };

  return (
    <section
      className="lw-section lh-check"
      aria-labelledby="lh-check"
      aria-roledescription={t('landing.home.check.carousel')}
      data-testid="landing-wellness-slides"
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div className="lh-check__head">
        <div className="lw-heading__text">
          <h2 className="lw-h2" id="lh-check">{t('landing.home.check.heading')}</h2>
          <p className="lh-check__sub">{t('landing.home.check.sub')}</p>
        </div>
        <div className="lh-check__controls">
          <div className="lh-check__dots">
            {WELLNESS_SLIDES.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                className={`lh-check__dot${i === index ? ' lh-check__dot--on' : ''}`}
                aria-label={t('landing.home.check.goTo', { n: i + 1, label: t(slide.label) })}
                aria-current={i === index ? 'true' : undefined}
                data-testid={`landing-wellness-dot-${slide.id}`}
                onClick={() => go(i)}
              >
                <span aria-hidden="true" />
              </button>
            ))}
          </div>
          {still ? null : (
            <button
              type="button"
              className="lh-check__btn"
              aria-label={t(paused ? 'landing.home.check.play' : 'landing.home.check.pause')}
              aria-pressed={paused}
              data-testid="landing-wellness-pause"
              onClick={() => setPaused((p) => !p)}
            >
              <Icon name={paused ? 'play' : 'pause'} size={18} />
            </button>
          )}
          <button type="button" className="lh-check__btn" aria-label={t('landing.home.check.prev')} data-testid="landing-wellness-prev" onClick={() => go(index - 1)}>
            <Icon name="chevron-left" size={18} />
          </button>
          <button type="button" className="lh-check__btn" aria-label={t('landing.home.check.next')} data-testid="landing-wellness-next" onClick={() => go(index + 1)}>
            <Icon name="chevron-right" size={18} />
          </button>
        </div>
      </div>

      <div
        className="lh-check__viewport"
        aria-live={moving ? 'off' : 'polite'}
        onTouchStart={(event) => { touchX.current = event.touches[0]?.clientX ?? null; }}
        onTouchEnd={onTouchEnd}
      >
        <div className="lh-check__track" style={{ transform: `translateX(-${index * 100}%)` }}>
          {WELLNESS_SLIDES.map((slide, i) => {
            const active = i === index;
            return (
              <a
                key={slide.id}
                className={`lh-slide lh-slide--${slide.hue}`}
                href={slide.href}
                role="group"
                aria-roledescription={t('landing.home.check.slideRole')}
                aria-label={t('landing.home.check.slideOf', { label: t(slide.label), n: i + 1, total })}
                aria-hidden={active ? undefined : true}
                tabIndex={active ? 0 : -1}
                data-testid={`landing-wellness-slide-${slide.id}`}
                data-active={active ? 'true' : 'false'}
              >
                <span className="lh-slide__text">
                  <span className="lh-slide__label">{t('landing.home.check.slideOf', { label: t(slide.label), n: i + 1, total })}</span>
                  <span className="lh-slide__title">{t(slide.title)}</span>
                  <span className="lh-slide__body">{t(slide.body)} {t('landing.home.check.trust')}</span>
                  <span className="lh-slide__cta">
                    {t(slide.cta)}
                    <Icon name="arrow-right" size={16} strokeWidth={2.4} />
                  </span>
                </span>
                <span className="lh-slide__art" aria-hidden="true">
                  <Illustration name={slide.art} width={330} height={264} />
                </span>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}
