import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { SLOW_AFTER_MS, useSlow } from '../useSlow';

describe('useSlow', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('stays quiet for a load that ends quickly', () => {
    const { result, rerender } = renderHook(({ active }) => useSlow(active), { initialProps: { active: true } });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(SLOW_AFTER_MS - 1); });
    expect(result.current).toBe(false);
    rerender({ active: false });
    act(() => { vi.advanceTimersByTime(SLOW_AFTER_MS); });
    expect(result.current).toBe(false);
  });

  it('speaks up once a load has lasted, and resets for the next one', () => {
    const { result, rerender } = renderHook(({ active }) => useSlow(active), { initialProps: { active: true } });
    act(() => { vi.advanceTimersByTime(SLOW_AFTER_MS); });
    expect(result.current).toBe(true);
    rerender({ active: false });
    expect(result.current).toBe(false);
    rerender({ active: true });
    expect(result.current).toBe(false);
  });
});
