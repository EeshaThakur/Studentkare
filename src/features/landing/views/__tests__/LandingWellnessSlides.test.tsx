import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { translate } from '@/i18n';
import { skIcons, skIllustrations } from '@/design-system/icons/generated/skIconData';
import { toolTabFromSearch } from '@/components/clinical/ComprehensiveHealthCalculators';
import { LandingWellnessSlides, SLIDE_MS, WELLNESS_SLIDES } from '../LandingWellnessSlides';

const active = () => WELLNESS_SLIDES.find((s) => screen.getByTestId(`landing-wellness-slide-${s.id}`).dataset.active === 'true')?.id;

function reducedMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes('reduce'), media: query, onchange: null,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

describe('"Check in on yourself" slides on the public home page', () => {
  beforeEach(() => { vi.useFakeTimers(); reducedMotion(false); });
  afterEach(() => { vi.useRealTimers(); });

  it('has one slide per tool, each a link that opens that tool', () => {
    render(<LandingWellnessSlides />);
    expect(screen.getByRole('heading', { name: translate('en', 'landing.home.check.heading') })).toBeInTheDocument();
    expect(WELLNESS_SLIDES.map((s) => s.id)).toEqual(['hydration', 'vision', 'body', 'vitals', 'sleep']);
    for (const slide of WELLNESS_SLIDES) {
      const link = screen.getByTestId(`landing-wellness-slide-${slide.id}`);
      expect(link.getAttribute('href')).toBe(`/calculators?tool=${slide.id}`);
      expect(within(link).getByText(translate('en', slide.title))).toBeInTheDocument();
      expect(within(link).getByText(translate('en', slide.cta))).toBeInTheDocument();
    }
  });

  it('opens the calculator tab each link names', () => {
    expect(WELLNESS_SLIDES.map((s) => toolTabFromSearch(new URL(s.href, 'https://studentkare.co').search)))
      .toEqual(['HYDRATION', 'VISION', 'BODY_BMI', 'CARDIO', 'SLEEP']);
    expect(toolTabFromSearch('')).toBe('BODY_BMI');
    expect(toolTabFromSearch('?tool=nonsense')).toBe('BODY_BMI');
  });

  it('shows one slide at a time; the others are hidden from the keyboard and screen readers', () => {
    render(<LandingWellnessSlides />);
    expect(active()).toBe('hydration');
    for (const slide of WELLNESS_SLIDES.slice(1)) {
      const link = screen.getByTestId(`landing-wellness-slide-${slide.id}`);
      expect(link.getAttribute('aria-hidden')).toBe('true');
      expect(link.getAttribute('tabindex')).toBe('-1');
    }
    expect(screen.getByTestId('landing-wellness-slide-hydration').getAttribute('tabindex')).toBe('0');
  });

  it('moves on by itself, loops, and stops when paused', () => {
    render(<LandingWellnessSlides />);
    act(() => { vi.advanceTimersByTime(SLIDE_MS); });
    expect(active()).toBe('vision');
    act(() => { vi.advanceTimersByTime(SLIDE_MS * 4); });
    expect(active()).toBe('hydration');
    fireEvent.click(screen.getByTestId('landing-wellness-pause'));
    act(() => { vi.advanceTimersByTime(SLIDE_MS * 3); });
    expect(active()).toBe('hydration');
    expect(screen.getByTestId('landing-wellness-pause').getAttribute('aria-label')).toBe(translate('en', 'landing.home.check.play'));
  });

  it('stops while the pointer or keyboard focus is on it', () => {
    render(<LandingWellnessSlides />);
    const region = screen.getByTestId('landing-wellness-slides');
    fireEvent.mouseEnter(region);
    act(() => { vi.advanceTimersByTime(SLIDE_MS * 2); });
    expect(active()).toBe('hydration');
    fireEvent.mouseLeave(region);
    fireEvent.focus(screen.getByTestId('landing-wellness-next'));
    act(() => { vi.advanceTimersByTime(SLIDE_MS * 2); });
    expect(active()).toBe('hydration');
  });

  it('never moves by itself when the device asks for reduced motion, and offers no pause button', () => {
    reducedMotion(true);
    render(<LandingWellnessSlides />);
    act(() => { vi.advanceTimersByTime(SLIDE_MS * 3); });
    expect(active()).toBe('hydration');
    expect(screen.queryByTestId('landing-wellness-pause')).toBeNull();
  });

  it('moves with the arrows, the dots, the arrow keys and a swipe', () => {
    render(<LandingWellnessSlides />);
    fireEvent.click(screen.getByTestId('landing-wellness-next'));
    expect(active()).toBe('vision');
    fireEvent.click(screen.getByTestId('landing-wellness-prev'));
    fireEvent.click(screen.getByTestId('landing-wellness-prev'));
    expect(active()).toBe('sleep');
    fireEvent.click(screen.getByTestId('landing-wellness-dot-body'));
    expect(active()).toBe('body');
    expect(screen.getByTestId('landing-wellness-dot-body').getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('landing-wellness-slides'), { key: 'ArrowRight' });
    expect(active()).toBe('vitals');
    const viewport = screen.getByTestId('landing-wellness-slide-vitals').parentElement!.parentElement!;
    fireEvent.touchStart(viewport, { touches: [{ clientX: 200 }] });
    fireEvent.touchEnd(viewport, { changedTouches: [{ clientX: 80 }] });
    expect(active()).toBe('sleep');
  });

  it('draws only pictures and icons from the kit, and has every line in Telugu and Hindi', () => {
    for (const slide of WELLNESS_SLIDES) {
      expect(Object.keys(skIllustrations)).toContain(slide.art);
      for (const key of [slide.label, slide.title, slide.body, slide.cta]) {
        for (const locale of ['te', 'hi'] as const) expect(translate(locale, key)).not.toBe(translate('en', key));
      }
    }
    for (const icon of ['chevron-left', 'chevron-right', 'pause', 'play', 'arrow-right']) expect(Object.keys(skIcons)).toContain(icon);
  });

  it('promises no diagnosis, price or cure', () => {
    const copy = WELLNESS_SLIDES.map((s) => `${translate('en', s.title)} ${translate('en', s.body)}`).join(' ');
    expect(copy).not.toMatch(/%|₹|discount|cure|treat|\bnormal\b|healthy weight/i);
    expect(translate('en', 'landing.home.check.sub')).toMatch(/not a diagnosis/);
  });
});
