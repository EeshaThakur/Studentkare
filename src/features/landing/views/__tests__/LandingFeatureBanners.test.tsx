import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { translate } from '@/i18n';
import { skIcons } from '@/design-system/icons/generated/skIconData';
import { FEATURE_BANNERS, LandingFeatureBanners } from '../LandingFeatureBanners';

describe('feature banners on the public home page', () => {
  it('shows one link per feature, each to its own page', () => {
    render(<LandingFeatureBanners />);
    expect(screen.getByRole('heading', { name: translate('en', 'landing.home.feature.heading') })).toBeInTheDocument();
    for (const banner of FEATURE_BANNERS) {
      const link = screen.getByTestId(`landing-feature-${banner.id}`);
      expect(link.getAttribute('href')).toBe(banner.href);
      expect(within(link).getByText(translate('en', banner.title))).toBeInTheDocument();
      expect(within(link).getByText(translate('en', banner.body))).toBeInTheDocument();
    }
    expect(new Set(FEATURE_BANNERS.map((b) => b.href)).size).toBe(FEATURE_BANNERS.length);
  });

  it('says which pages need an account, and only those', () => {
    render(<LandingFeatureBanners />);
    const label = translate('en', 'landing.home.feature.signIn');
    for (const banner of FEATURE_BANNERS) {
      const shown = within(screen.getByTestId(`landing-feature-${banner.id}`)).queryByText(label) !== null;
      expect(shown).toBe(banner.needsAccount);
    }
    expect(FEATURE_BANNERS.filter((b) => b.needsAccount).map((b) => b.id)).toEqual(['records', 'emergency', 'ayush']);
  });

  it('draws only icons from the manifest, and has every line in Telugu and Hindi', () => {
    for (const banner of FEATURE_BANNERS) {
      expect(Object.keys(skIcons)).toContain(banner.icon);
      for (const locale of ['te', 'hi'] as const) {
        expect(translate(locale, banner.title)).not.toBe(translate('en', banner.title));
        expect(translate(locale, banner.body)).not.toBe(translate('en', banner.body));
      }
    }
  });

  it('promises no price, offer or diagnosis', () => {
    const copy = FEATURE_BANNERS.map((b) => `${translate('en', b.title)} ${translate('en', b.body)}`).join(' ');
    expect(copy).not.toMatch(/%|₹|\boff\b|free|discount|cure|treat/i);
  });
});
