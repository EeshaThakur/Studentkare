import React, { useEffect, useState } from 'react';
import { useT } from '@/i18n';
import { BrandLoading } from './BrandLoading';

/** Fast loads finish before this and never flash a placeholder. */
const SHOW_AFTER_MS = 200;

/**
 * Loading state for route chunks and the sign-in check. It used to return
 * null, so every slow load was a blank page with nothing announced to a screen
 * reader. Before that it was a 7-second blocking loader. This is neither: a
 * branded loader (the Ayush orb and a changing line) that appears only if
 * loading is actually slow, and never delays
 * content that is ready.
 */
export function ScreenLoading({ animated = true }: { animated?: boolean }): React.ReactElement | null {
  const [visible, setVisible] = useState(false);
  const t = useT();
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return <BrandLoading label={t('common.loading')} animated={animated} />;
}
