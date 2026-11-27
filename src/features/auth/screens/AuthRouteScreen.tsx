import React, { useCallback } from 'react';
import { Navigate, useLocation, useNavigate, useRoutePath } from '@/core/navigation';
import { AuthenticatedFlowScreen } from './AuthenticatedFlowScreen';
import { asRoutePath, canAccessRoute, homeForRole, navigate } from '@/lib/utils/workflowRouting';
import { useAuth } from '@/data/contexts/AuthContext';
import { authReturnSearch, readReturnPath, readReturnVaultTab, returnPathWithTab } from '@/core/routing/returnPath';

export function AuthRouteScreen() {
  const path = asRoutePath(useRoutePath());
  const location = useLocation();
  const auth = useAuth();
  const go = useNavigate();
  const mode = path === 'signup' ? 'signup' : 'login';
  const next = readReturnPath(location.search);
  const tab = readReturnVaultTab(next, location.search);
  const navigateFromAuth = useCallback<typeof navigate>((target, returnTo) => {
    if (tab && target === 'records') {
      go(returnPathWithTab(target, tab));
    } else if (tab && returnTo === 'records' && (target === 'login' || target === 'signup')) {
      go(`/${target}${authReturnSearch(returnTo, tab)}`);
    } else {
      navigate(target, returnTo);
    }
  }, [go, tab]);
  if (auth.status === 'authenticated' && auth.user) {
    const target = next && canAccessRoute(next, auth.user.role) ? next : homeForRole(auth.user.role);
    return <Navigate to={returnPathWithTab(target, tab)} replace />;
  }
  return <AuthenticatedFlowScreen mode={mode} next={next} go={navigateFromAuth} />;
}
