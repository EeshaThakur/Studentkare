import { useCallback, useEffect, useRef } from 'react';
import { captureSessionScope, isCurrentSessionScope } from './sessionScope';

/** Capture both this mount and this login before opening a picker or requesting health data. */
export function useAsyncOwner(): () => (() => boolean) {
  const mount = useRef<object | null>(null);
  useEffect(() => {
    const lifetime = {};
    mount.current = lifetime;
    return () => { if (mount.current === lifetime) mount.current = null; };
  }, []);
  return useCallback(() => {
    const lifetime = mount.current;
    const scope = captureSessionScope();
    return () => lifetime !== null && mount.current === lifetime && isCurrentSessionScope(scope);
  }, []);
}
