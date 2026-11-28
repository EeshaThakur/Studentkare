import React from 'react';
import { Navigate } from '@/core/navigation';
import { useAuth } from '@/data/contexts/AuthContext';
import { ScreenLoading } from '@/design-system/feedback/ScreenLoading';
import { usePhoneFrame } from '@/design-system/navigation/usePhoneFrame';

/**
 * The website pages (home, campuses, clinicians, partnerships, programs, plans and
 * their apply forms) are for the web view only. On a phone the front door is the
 * app: signed out goes to the app intro (/welcome), signed in to the student's
 * own home. Plan phone-app-screens-2026-11-28, direction approved by Krishna.
 * Wider screens are untouched.
 */
export function withPhoneWebsiteGate<P extends object>(Page: React.ComponentType<P>): React.ComponentType<P> {
  function Gated(props: P): React.ReactElement {
    const phone = usePhoneFrame();
    const { user, status } = useAuth();
    if (!phone) return <Page {...props} />;
    if (status === 'loading') return <ScreenLoading />;
    return <Navigate to={user ? '/health' : '/welcome'} replace />;
  }
  Gated.displayName = `PhoneWebsiteGate(${Page.displayName ?? Page.name ?? 'Page'})`;
  return Gated;
}
