import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { translate } from '@/i18n';
import { ThemeProvider } from '@/theme/tokens/theme';
import { ComprehensiveHealthCalculators } from '@/components/clinical/ComprehensiveHealthCalculators';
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
    render(<ThemeProvider><ComprehensiveHealthCalculators initialTool="hydration" /></ThemeProvider>);
    expect(screen.getByText(translate('en', 'assist.calc.fluid.title'))).toBeInTheDocument();
    expect(screen.getByText(translate('en', 'assist.calc.empty'))).toBeInTheDocument();
    for (const input of Array.from(document.querySelectorAll('input'))) expect((input as HTMLInputElement).value).toBe('');
  });

  it('falls back to Body and BMI for a tool name it does not know', () => {
    render(<ThemeProvider><ComprehensiveHealthCalculators initialTool="nonsense" /></ThemeProvider>);
    expect(screen.getByText(/BODY MASS INDEX \(BMI\)/i)).toBeInTheDocument();
  });
});
