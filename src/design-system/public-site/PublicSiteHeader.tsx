import React, { useEffect, useId, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { publicHomeUrl } from '@/core/env';
import { skTokens } from '@/theme/tokens/generated/skTokens';
import { BrandLogo, Icon } from '../icons';
import {
  PUBLIC_AUDIENCE_NAV,
  PUBLIC_NAV,
  PUBLIC_ROUTES,
  type PublicAudienceId,
  type PublicLink,
  type PublicNavId,
} from './publicSiteNav';
import { usePublicSignedIn } from './PublicSiteSession';
import './public-site.css';

/** "Student Kare", with "Kare" in the serif italic (DESIGN.md §3, Type). */
export function PublicWordmark(): React.ReactElement {
  const t = useT();
  return (
    <span className="sk-psite-wordmark" aria-hidden="true">
      {t('landing.site.wordmark.student')}
      <em>&nbsp;{t('landing.site.wordmark.kare')}</em>
    </span>
  );
}

export interface PublicSiteHeaderProps {
  /** The nav item for the page being shown; null on a public page outside the nav. */
  current: PublicNavId | null;
}

function BrandLink({ size }: { size: number }): React.ReactElement {
  const t = useT();
  return (
    <a className="sk-psite-brand" href={publicHomeUrl()} aria-label={t('landing.site.home')}>
      <BrandLogo size={size} label="" />
      <PublicWordmark />
    </a>
  );
}

function NavLinks({ items, current, label }: { items: ReadonlyArray<PublicLink & { id: string }>; current: string | null; label: string }): React.ReactElement {
  const t = useT();
  return (
    <nav className="sk-psite-nav" aria-label={label}>
      {items.map((item) => (
        <a key={item.id} className="sk-psite-nav__link" href={item.href} aria-current={item.id === current ? 'page' : undefined}>
          {t(item.label)}
        </a>
      ))}
    </nav>
  );
}

function PrimaryNav({ current }: Pick<PublicSiteHeaderProps, 'current'>): React.ReactElement {
  const t = useT();
  const nav = useRef<HTMLElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState<{ id: PublicNavId; pinned: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpen(null);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const trigger = nav.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]');
      if (trigger?.parentElement?.contains(document.activeElement)) {
        event.preventDefault();
        trigger.focus();
      }
      setOpen(null);
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissWithEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissWithEscape);
    };
  }, [open]);

  return (
    <nav ref={nav} className="sk-psite-primary-nav" aria-label={t('landing.home.navAria')}>
      <ul className="sk-psite-primary-nav__row" role="list">
        {PUBLIC_NAV.map((item) => {
          if ('href' in item) {
            return (
              <li key={item.id}>
                <a className="sk-psite-primary-nav__item" href={item.href} aria-current={item.id === current ? 'page' : undefined}>
                  {t(item.label)}
                </a>
              </li>
            );
          }
          const expanded = open?.id === item.id;
          const selected = item.id === current || item.links.some((link) => link.id === current);
          const panelId = `${menuId}-${item.id}`;
          return (
            <li
              key={item.id}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') {
                  setOpen((menu) => menu?.pinned ? menu : { id: item.id, pinned: false });
                }
              }}
              onPointerLeave={(event) => {
                if (event.currentTarget.contains(document.activeElement)) return;
                setOpen((menu) => menu?.id === item.id && !menu.pinned ? null : menu);
              }}
              onBlur={(event) => {
                if (event.currentTarget.contains(event.relatedTarget)) return;
                setOpen((menu) => menu?.id === item.id ? null : menu);
              }}
            >
              <button
                type="button"
                className="sk-psite-primary-nav__item"
                aria-expanded={expanded}
                aria-controls={panelId}
                aria-current={selected && !expanded ? 'true' : undefined}
                data-current={selected || undefined}
                onClick={() => setOpen((menu) => menu?.id === item.id && menu.pinned ? null : { id: item.id, pinned: true })}
              >
                {t(item.label)}
              </button>
              <ul id={panelId} className="sk-psite-primary-nav__panel" role="list" hidden={!expanded}>
                {item.links.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} aria-current={expanded && link.id === current ? 'page' : undefined}>
                      {t(link.label)}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PublicSiteHeader({ current }: PublicSiteHeaderProps): React.ReactElement {
  const t = useT();
  const signedIn = usePublicSignedIn();
  return (
    <div className="sk-psite">
      <header className="sk-psite-navbar">
        <BrandLink size={skTokens.size.animIcon} />
        <PrimaryNav current={current} />
        <div className="sk-psite-navbar__actions">
          <a className="sk-psite-navbar__action" href={signedIn ? PUBLIC_ROUTES.app : PUBLIC_ROUTES.signIn}>
            {t(signedIn ? 'landing.home.openApp' : 'landing.site.nav.login')}
          </a>
          {!signedIn && (
            <a className="sk-psite-navbar__action" href={PUBLIC_ROUTES.signUp}>
              {t('landing.site.nav.signUp')}
            </a>
          )}
          <a className="sk-psite-navbar__action" href={PUBLIC_ROUTES.cart} aria-label={t('landing.home.cart')}>
            <Icon name="medical-cart" size={skTokens.size.animIcon} />
          </a>
        </div>
      </header>
    </div>
  );
}

export interface PublicAudienceHeaderProps {
  /** The audience page being shown. */
  current: PublicAudienceId;
  /** The page's one call to action, drawn as the filled button on the right. */
  cta: PublicLink;
}

/**
 * The header of the partner-facing pages (design boards LandingCampus,
 * LandingClinician, WebPartnerships): brand, the four audience links and one
 * call to action.
 */
export function PublicAudienceHeader({ current, cta }: PublicAudienceHeaderProps): React.ReactElement {
  const t = useT();
  return (
    <div className="sk-psite">
      <header className="sk-psite-header sk-psite-header--compact">
        <div className="sk-psite-header__top">
          <BrandLink size={30} />
          <NavLinks items={PUBLIC_AUDIENCE_NAV} current={current} label={t('landing.site.audienceAria')} />
          <span className="sk-psite-spacer" />
          <a className="sk-psite-cta" href={cta.href}>
            {t(cta.label)}
          </a>
        </div>
      </header>
    </div>
  );
}
