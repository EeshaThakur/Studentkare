import { useEffect, useState } from 'react';

/** A load that ends sooner than this never shows its "Loading…" words. */
export const SLOW_AFTER_MS = 400;

/**
 * True only once `active` has lasted `afterMs`. For loading words inside a
 * page: on every page switch a fresh load flashed "Loading…" for a fifth of a
 * second before the content replaced it, which read as a glitch. A quick load
 * now shows nothing in that spot; a slow one still says what is happening.
 * Keep the spot's height (a non-breaking space) so nothing jumps.
 */
export function useSlow(active: boolean, afterMs: number = SLOW_AFTER_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) { setSlow(false); return undefined; }
    const timer = setTimeout(() => setSlow(true), afterMs);
    return () => clearTimeout(timer);
  }, [active, afterMs]);
  return active && slow;
}

/** Holds a line's height while its words are held back. */
export const QUIET = ' ';
