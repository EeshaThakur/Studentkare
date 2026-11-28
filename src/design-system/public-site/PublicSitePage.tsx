import React from 'react';
import { useT } from '@/i18n';
import { usePhoneFrame } from '../navigation/usePhoneFrame';
import { BrandLogo } from '../icons';
import { NewsletterBand } from './NewsletterBand';
import { PublicAppBand } from './PublicAppBand';
import { PublicSiteFooter } from './PublicSiteFooter';
import { PublicWordmark } from './PublicSiteHeader';
import { PUBLIC_ROUTES } from './publicSiteNav';
import { usePublicSignedIn } from './PublicSiteSession';
import { PublicTrustBand, type PublicArtSet } from './PublicTrustBand';
import './public-site.css';

export interface PublicSitePageProps {
  /** `<PublicSiteHeader …/>` or `<PublicAudienceHeader …/>`. */
  header: React.ReactNode;
  children: React.ReactNode;
  /**
   * Draws the four trust pillars and the app band above the footer, in the
   * board's art set. Leave out on a page whose own content stands there.
   */
  art?: PublicArtSet;
  /** A short honest note under the footer tagline. */
  footerNote?: string;
}

/**
 * Every public page's frame (canvas page 3a): the header, the page, the trust
 * pillars and app band, then the footer with the Kare Letter band. No service
 * receives newsletter sign-ups yet, so the band says so and collects nothing.
 */
export function PublicSitePage({ header, children, art, footerNote }: PublicSitePageProps): React.ReactElement {
  const phone = usePhoneFrame();
  const t = useT();
  const signedIn = usePublicSignedIn();
  // On a phone a public page is an app screen: a slim bar and the page. No website
  // nav, trust pillars, app band or newsletter band. The footer stays for the
  // legal links and the crisis line.
  if (phone) {
    return (
      <div className="sk-psite-page sk-psite-page--phone">
        <div className="sk-psite">
          <header className="sk-psite-phonebar">
            <a className="sk-psite-brand" href={signedIn ? PUBLIC_ROUTES.app : '/welcome'} aria-label={t('landing.site.home')}>
              <BrandLogo size={28} label="" />
              <PublicWordmark />
            </a>
            <a className="sk-psite-phonebar__entry" href={signedIn ? PUBLIC_ROUTES.app : PUBLIC_ROUTES.signIn}>
              {t(signedIn ? 'landing.home.openApp' : 'landing.home.signIn')}
            </a>
          </header>
        </div>
        <main className="sk-psite-page__main sk-psite-page__main--bare">{children}</main>
        <PublicSiteFooter note={footerNote} />
      </div>
    );
  }
  return (
    <div className="sk-psite-page">
      {header}
      <main className={`sk-psite-page__main${art ? '' : ' sk-psite-page__main--bare'}`}>
        {children}
        {art ? (
          <div className="sk-psite-page__closing">
            <PublicTrustBand art={art} />
            <PublicAppBand art={art} />
          </div>
        ) : null}
      </main>
      <PublicSiteFooter band={<NewsletterBand />} note={footerNote} />
    </div>
  );
}
