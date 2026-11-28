import React from 'react';
import { useT } from '@/i18n';
import { PublicSiteHeader, PublicSitePage } from '@/design-system/public-site';
import { usePhoneFrame } from '@/design-system/navigation/usePhoneFrame';
import './landing.css';
import { ComprehensiveHealthCalculators } from '../../../components/clinical/ComprehensiveHealthCalculators';

export function CampusCalculatorsView(): React.ReactElement {
  const t = useT();
  const phone = usePhoneFrame();
  // On a phone the calculators are an app screen: a title and the list, no website header, hero copy or footer.
  if (phone) {
    return (
      <main style={{ minHeight: '100dvh', background: 'var(--sk-color-canvas)', padding: '16', boxSizing: 'border-box' }}>
        <h1 style={{ margin: '8px 0 12px', fontSize: 24, lineHeight: 1.2, fontWeight: 800, color: 'var(--sk-color-text)' }}>{t('landing.calc.title')}</h1>
        <ComprehensiveHealthCalculators />
      </main>
    );
  }
  // The shared public header and footer: same nav, wrapping and signed-in link as every other public page.
  return (
    <PublicSitePage header={<PublicSiteHeader current="training" variant="compact" />} footerNote={t('landing.calc.footer')}>
      {/* Hero Headline */}
      <section style={{ padding: '40px clamp(16px, 3.5vw, 44px) 16px', maxWidth: '880px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
          <span style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: '8px', height: '28px', padding: '0 12px', borderRadius: '999px', background: 'var(--sk-color-surface-3)', fontSize: '12px', fontWeight: 800, color: 'var(--sk-color-action)' }}>
            {t('landing.calc.eyebrow')}
          </span>
          <h1 style={{ margin: 0, fontSize: 'clamp(28px, 3.5vw, 40px)', lineHeight: 1.15, fontWeight: 800, color: 'var(--sk-color-text)', letterSpacing: '-1px' }}>
            {t('landing.calc.title')}
          </h1>
          <p style={{ margin: 0, fontSize: '15.5px', lineHeight: 1.6, color: 'var(--sk-color-text-2)' }}>
            {t('landing.calc.body')}
          </p>
        </div>

        {/* Live Multi-Tab Calculators Suite */}
        <ComprehensiveHealthCalculators />
      </section>
    </PublicSitePage>
  );
}
