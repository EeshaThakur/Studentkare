import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { translate } from '@/i18n';
import { Platform } from 'react-native';
import { LandingWellnessNativeView } from '../LandingWellnessNativeView';
import { LandingWellnessRowNative } from '../LandingWellnessRowNative';
import { WELLNESS_SLIDES } from '../wellnessSlides';

describe('"Check in on yourself" row in the phone app', () => {
  it('has one card per tool, and a tap opens that tool', () => {
    const onOpen = vi.fn();
    render(<LandingWellnessRowNative onOpen={onOpen} />);
    for (const slide of WELLNESS_SLIDES) {
      const card = screen.getByTestId(`landing-wellness-card-${slide.id}`);
      expect(card.textContent).toContain(translate('en', slide.title));
      expect(card.textContent).toContain(translate('en', slide.cta));
      fireEvent.click(card);
    }
    expect(onOpen.mock.calls.map((call) => call[0])).toEqual(['hydration', 'vision', 'body', 'vitals', 'sleep']);
  });

  it('opens the calculators on the tool that was tapped, with nothing filled in', () => {
    render(<LandingWellnessNativeView destinations={{}} initialTool="hydration" />);
    expect(screen.getByText(translate('en', 'assist.calc.fluid.title'))).toBeInTheDocument();
    expect(screen.getByText(translate('en', 'assist.calc.empty'))).toBeInTheDocument();
    for (const input of Array.from(document.querySelectorAll('input'))) expect((input as HTMLInputElement).value).toBe('');
  });

  it.each([undefined, 'nonsense', 'constructor'])('opens the Android default without browser query parsing (%s)', (initialTool) => {
    const platform = Object.getOwnPropertyDescriptor(Platform, 'OS');
    const query = vi.spyOn(URLSearchParams.prototype, 'get').mockImplementation(() => { throw new Error('Not implemented'); });
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    try {
      const { unmount } = render(<LandingWellnessNativeView destinations={{}} initialTool={initialTool} />);
      expect(screen.getByText(/BODY MASS INDEX \(BMI\)/i)).toBeInTheDocument();
      unmount();
      expect(query).not.toHaveBeenCalled();
    } finally {
      query.mockRestore();
      if (platform) Object.defineProperty(Platform, 'OS', platform);
    }
  });
});
