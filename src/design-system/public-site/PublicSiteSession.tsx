import React, { createContext, useContext } from 'react';

/**
 * Whether a student is signed in while on a public page. The design system
 * does not know about accounts, so the app supplies this once at the root
 * (`PublicSiteSession`). Public headers read it to offer "Open my app"
 * instead of "Sign in" to someone who is already in.
 */
const SignedInContext = createContext(false);

export function PublicSiteSession({ signedIn, children }: { signedIn: boolean; children: React.ReactNode }): React.ReactElement {
  return <SignedInContext.Provider value={signedIn}>{children}</SignedInContext.Provider>;
}

export function usePublicSignedIn(): boolean {
  return useContext(SignedInContext);
}
