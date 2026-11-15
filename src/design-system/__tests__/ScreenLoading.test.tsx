import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '@/i18n';
import { ScreenLoading } from '../feedback/ScreenLoading';
import { BRAND_LOADING_SLIDES, BrandLoading, LINE_MS } from '../feedback/BrandLoading';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const line = (index: number) => translate('en', BRAND_LOADING_SLIDES[index].line);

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
    expect(screen.getByTestId('brand-loading-line')).toHaveTextContent(line(0));
    expect(screen.queryByText('Loading')).toBeNull();
  });
});

describe('BrandLoading', () => {
  it('opens on the Ayush mark and gives every line its own icon and colour', () => {
    expect(BRAND_LOADING_SLIDES[0]).toMatchObject({ icon: 'ayush-spark', hue: 'ayush' });
    const icons = BRAND_LOADING_SLIDES.map((slide) => slide.icon);
    const hues = BRAND_LOADING_SLIDES.map((slide) => slide.hue);
    expect(new Set(icons).size).toBe(icons.length);
    expect(new Set(hues).size).toBe(hues.length);
    expect(icons.length).toBeGreaterThanOrEqual(6);
  });

  it('moves to the next line after a while, and comes back round', () => {
    render(<BrandLoading />);
    const shown = () => screen.getByTestId('brand-loading-line').textContent;
    expect(shown()).toBe(line(0));
    act(() => { vi.advanceTimersByTime(LINE_MS + 600); });
    expect(shown()).toBe(line(1));
    // The picture changes with the words: the Ayush mark first, then that line's own icon.
    expect(screen.queryByTestId('brand-loading-art-ayush-spark')).toBeNull();
    expect(screen.getByTestId(`brand-loading-art-${BRAND_LOADING_SLIDES[1].icon}`)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime((LINE_MS + 0) * (BRAND_LOADING_SLIDES.length - 1) + 600); });
    expect(shown()).toBe(line(0));
    expect(screen.getByTestId('brand-loading-art-ayush-spark')).toBeInTheDocument();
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
      expect(screen.getByTestId('brand-loading-line')).toHaveTextContent(line(0));
    } finally {
      reduced.mockRestore();
    }
  });
});
