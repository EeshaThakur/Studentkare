import React from 'react';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Icon, type SkIconName } from '@/design-system/icons';

/**
 * Feature banners on the public home page (Krishna, 2026-11-16): one banner per
 * thing the app does, each a link to that page. A page that needs an account
 * says so; opening it while signed out goes to sign-in and comes back to it
 * (the router keeps the page asked for). No prices, offers or health claims:
 * each line only says what the page is.
 */
type BannerHue = 'violet' | 'blue' | 'teal' | 'orange' | 'rose' | 'green';

interface FeatureBanner {
  id: string;
  href: string;
  icon: SkIconName;
  hue: BannerHue;
  title: MessageKey;
  body: MessageKey;
  /** True when the page is behind sign-in. */
  needsAccount: boolean;
}

export const FEATURE_BANNERS: ReadonlyArray<FeatureBanner> = [
  { id: 'records', href: '/records', icon: 'vault-alt', hue: 'violet', title: 'landing.home.feature.records.title', body: 'landing.home.feature.records.body', needsAccount: true },
  { id: 'consult', href: '/consult', icon: 'stetho-alt', hue: 'blue', title: 'landing.home.feature.consult.title', body: 'landing.home.feature.consult.body', needsAccount: false },
  { id: 'labs', href: '/lab-tests', icon: 'flask-2', hue: 'teal', title: 'landing.home.feature.labs.title', body: 'landing.home.feature.labs.body', needsAccount: false },
  { id: 'medicines', href: '/medicine-info', icon: 'pill-2', hue: 'orange', title: 'landing.home.feature.medicines.title', body: 'landing.home.feature.medicines.body', needsAccount: false },
  { id: 'emergency', href: '/emergency-card', icon: 'heart-pulse', hue: 'rose', title: 'landing.home.feature.emergency.title', body: 'landing.home.feature.emergency.body', needsAccount: true },
  { id: 'ayush', href: '/ayush', icon: 'ayush-spark', hue: 'green', title: 'landing.home.feature.ayush.title', body: 'landing.home.feature.ayush.body', needsAccount: true },
];

export function LandingFeatureBanners(): React.ReactElement {
  const t = useT();
  return (
    <section className="lw-section" aria-labelledby="lh-features">
      <div className="lw-heading__text">
        <span className="lw-eyebrow">{t('landing.home.feature.eyebrow')}</span>
        <h2 className="lw-h2" id="lh-features">{t('landing.home.feature.heading')}</h2>
      </div>
      <ul className="lh-features">
        {FEATURE_BANNERS.map((banner) => (
          <li key={banner.id}>
            <a className={`lh-feature lh-feature--${banner.hue}`} href={banner.href} data-testid={`landing-feature-${banner.id}`}>
              <span className="lh-feature__orb" aria-hidden="true">
                <Icon name={banner.icon} size={26} />
              </span>
              <span className="lh-feature__text">
                <span className="lh-feature__title">{t(banner.title)}</span>
                <span className="lh-feature__body">{t(banner.body)}</span>
              </span>
              <span className="lh-feature__foot">
                {banner.needsAccount ? (
                  <span className="lh-feature__lock">
                    <Icon name="lock" size={14} />
                    {t('landing.home.feature.signIn')}
                  </span>
                ) : <span />}
                <span className="lh-feature__open">
                  {t('landing.home.feature.open')}
                  <Icon name="arrow-right" size={16} />
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
