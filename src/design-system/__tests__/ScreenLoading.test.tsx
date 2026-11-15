import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '@/i18n';
import { ScreenLoading } from '../feedback/ScreenLoading';
import { BRAND_LOADING_LINES, BrandLoading, LINE_MS } from '../feedback/BrandLoading';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const en = (key: (typeof BRAND_LOADING_LINES)[number]) => translate('en', key);

describe('ScreenLoading', () => {
  it('shows nothing for a fast load', () => {
    render(<ScreenLoading />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('announces a slow load instead of a blank page', () => {
    render(<ScreenLoading />);
    act(() => { vi.advanceTimersByTime(250); });
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeInTheDocument();
  });

  it('shows the branded loader, not placeholder bars or a bare "Loading" word', () => {
    render(<ScreenLoading />);
    act(() => { vi.advanceTimersByTime(250); });
    expect(screen.getByTestId('brand-loading')).toBeInTheDocument();
    expect(screen.getByTestId('brand-loading-line')).toHaveTextContent(en(BRAND_LOADING_LINES[0]));
    expect(screen.queryByText('Loading')).toBeNull();
  });
});

describe('BrandLoading', () => {
  it('moves to the next line after a while, and comes back round', () => {
    render(<BrandLoading />);
    const line = () => screen.getByTestId('brand-loading-line').textContent;
    expect(line()).toBe(en(BRAND_LOADING_LINES[0]));
    act(() => { vi.advanceTimersByTime(LINE_MS + 600); });
    expect(line()).toBe(en(BRAND_LOADING_LINES[1]));
    act(() => { vi.advanceTimersByTime((LINE_MS + 0) * (BRAND_LOADING_LINES.length - 1) + 600); });
    expect(line()).toBe(en(BRAND_LOADING_LINES[0]));
  });

  it('tells a screen reader "Loading" once and hides the changing line from it', () => {
    render(<BrandLoading />);
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('brand-loading-line')).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the first line still under reduced motion', async () => {
    const { AccessibilityInfo } = await import('react-native');
    const reduced = vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    try {
      render(<BrandLoading />);
      await act(async () => { await Promise.resolve(); });
      act(() => { vi.advanceTimersByTime(LINE_MS * 3); });
      expect(screen.getByTestId('brand-loading-line')).toHaveTextContent(en(BRAND_LOADING_LINES[0]));
    } finally {
      reduced.mockRestore();
    }
  });
});
