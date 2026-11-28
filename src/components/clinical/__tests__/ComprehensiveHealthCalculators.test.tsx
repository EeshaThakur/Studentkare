import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ComprehensiveHealthCalculators } from '../ComprehensiveHealthCalculators';
import { ThemeProvider } from '../../../theme/tokens/theme';

describe('ComprehensiveHealthCalculators Component Suite', () => {
  it('renders and switches between all tabs properly', () => {
    render(
      <ThemeProvider>
        <ComprehensiveHealthCalculators />
      </ThemeProvider>
    );

    // Initial Body & BMI tab
    expect(screen.getByText(/Body & BMI/i)).toBeInTheDocument();
    expect(screen.getByText(/BODY MASS INDEX \(BMI\)/i)).toBeInTheDocument();

    // Switch to Sleep & Recovery
    fireEvent.click(screen.getByText(/Sleep & Recovery/i));
    expect(screen.getAllByText(/SLEEP EFFICIENCY/i)[0]).toBeInTheDocument();

    // Switch to Cardio & Vitals
    fireEvent.click(screen.getByText(/Cardio & Vitals/i));
    expect(screen.getAllByText(/MEAN ARTERIAL PRESSURE/i)[0]).toBeInTheDocument();

    // Switch to Vision & Screen
    fireEvent.click(screen.getByText(/Vision & Screen/i));
    expect(screen.getAllByText(/EYE STRAIN CHECK/i)[0]).toBeInTheDocument();

    // Switch to Hydration
    fireEvent.click(screen.getByText(/Hydration/i));
    expect(screen.getAllByText(/ESTIMATED DAILY FLUID/i)[0]).toBeInTheDocument();
  });

  it.each([['150', '95'], ['150', '85'], ['135', '95']])(
    'shows the very-high guidance for %s/%s without labeling the reading as a diagnosis', (systolic, diastolic) => {
      render(<ThemeProvider><ComprehensiveHealthCalculators /></ThemeProvider>);
      fireEvent.click(screen.getByText(/Cardio & Vitals/i));
      fireEvent.change(screen.getByLabelText(/Systolic blood pressure/i), { target: { value: systolic } });
      fireEvent.change(screen.getByLabelText(/Diastolic blood pressure/i), { target: { value: diastolic } });
      const text = document.body.textContent ?? '';
      expect(text).toMatch(/Well above the usual range/);
      expect(text).not.toMatch(/hypertension|stage 2/i);
      expect(text).toMatch(/call 112/i);
    },
  );

  it('keeps the entered blood-pressure guidance when pulse validation fails', () => {
    render(<ThemeProvider><ComprehensiveHealthCalculators initialTool="vitals" /></ThemeProvider>);
    fireEvent.change(screen.getByLabelText(/Systolic blood pressure/i), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText(/Diastolic blood pressure/i), { target: { value: '85' } });
    fireEvent.change(screen.getByLabelText(/Resting heart rate/i), { target: { value: '0' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/Resting heart rate/i);
    expect(screen.getByTestId('calc-answer')).toHaveTextContent(/Well above the usual range/);
    expect(screen.getByTestId('calc-answer')).toHaveTextContent(/call 112/i);
  });

  it('makes no ICMR attribution it cannot back', () => {
    render(<ThemeProvider><ComprehensiveHealthCalculators /></ThemeProvider>);
    fireEvent.click(screen.getByText(/Hydration/i));
    expect(document.body.textContent).not.toMatch(/ICMR/);
  });

  it('starts empty: no result and no error until the person types their own numbers', () => {
    render(<ThemeProvider><ComprehensiveHealthCalculators /></ThemeProvider>);
    for (const tab of [/Body & BMI/i, /Sleep & Recovery/i, /Cardio & Vitals/i, /Vision & Screen/i, /Hydration/i]) {
      fireEvent.click(screen.getByText(tab));
      for (const input of Array.from(document.querySelectorAll('input'))) expect((input as HTMLInputElement).value).toBe('');
      expect(screen.getByText(/Enter your details to see the result/i)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(document.body.textContent).not.toMatch(/\d+%|In the usual range/);
      // The answer panel shows its label and the hint, and no number at all.
      for (const panel of screen.queryAllByTestId('calc-answer')) expect(panel.textContent).not.toMatch(/\d/);
    }
  });

  it('works the answer out from what is typed, and shows an error only for a wrong entry', () => {
    render(<ThemeProvider><ComprehensiveHealthCalculators /></ThemeProvider>);
    fireEvent.click(screen.getByText(/Hydration/i));
    fireEvent.change(screen.getByLabelText(/Weight in kilograms/i), { target: { value: '62' } });
    // 62 kg and no exercise typed yet: an error, not a guess.
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Exercise/i), { target: { value: '30' } });
    expect(screen.queryByRole('alert')).toBeNull();
    // 62 × 35 ml + 30 min × 12 ml (no heat) = 2.53 L
    expect(screen.getByTestId('calc-answer').textContent).toMatch(/2\.5/);
    for (const [label, invalid, valid] of [
      [/Weight in kilograms/i, '62xyz', '62'],
      [/Exercise/i, '30mins', '30'],
    ] as const) {
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value: invalid } });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByTestId('calc-answer')).not.toHaveTextContent(/litres/);
      fireEvent.change(input, { target: { value: valid } });
    }
    fireEvent.change(screen.getByLabelText(/Weight in kilograms/i), { target: { value: '400' } });
    expect(screen.getByRole('alert').textContent).toMatch(/Weight must be between/i);
    expect(screen.getByTestId('calc-answer').textContent).not.toMatch(/litres/);
  });

  it('shows heart-rate zones only from the age and resting heart rate the person typed', () => {
    render(<ThemeProvider><ComprehensiveHealthCalculators /></ThemeProvider>);
    fireEvent.click(screen.getByText(/Cardio & Vitals/i));
    fireEvent.change(screen.getByLabelText(/Systolic blood pressure/i), { target: { value: '118' } });
    fireEvent.change(screen.getByLabelText(/Diastolic blood pressure/i), { target: { value: '76' } });
    expect(screen.queryByText(/heart-rate zones for exercise/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Age in years/i), { target: { value: '30' } });
    expect(screen.queryByText(/heart-rate zones for exercise/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Resting heart rate/i), { target: { value: '70' } });
    expect(screen.getByText(/heart-rate zones for exercise/i)).toBeInTheDocument();

    const pulse = screen.getByLabelText(/Resting heart rate/i);
    for (const value of ['0', '70oops']) {
      fireEvent.change(pulse, { target: { value } });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.queryByText(/heart-rate zones for exercise/i)).not.toBeInTheDocument();
    }
    fireEvent.change(pulse, { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText(/Age in years/i), { target: { value: '0' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/heart-rate zones for exercise/i)).not.toBeInTheDocument();
  });
});

describe('ComprehensiveHealthCalculators on a phone', () => {
  it('lists the calculators in one column, opens one per screen, and goes back', async () => {
    const original = globalThis.ResizeObserver;
    class Fake {
      constructor(private cb: (entries: unknown[]) => void) {}
      observe(el: Element) {
        const rect = { x: 0, y: 0, width: 360, height: 640, top: 0, left: 0, right: 360, bottom: 640, toJSON: () => ({}) };
        (el as HTMLElement).getBoundingClientRect = () => rect as DOMRect;
        Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 360 });
        Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 640 });
        this.cb([{ target: el, contentRect: rect }]);
      }
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = Fake as unknown as typeof ResizeObserver;
    try {
      render(<ThemeProvider><ComprehensiveHealthCalculators /></ThemeProvider>);
      // The list: every calculator is a row; no calculator form is open yet.
      expect(await screen.findByRole('button', { name: 'Hydration' })).toBeInTheDocument();
      expect(screen.queryAllByRole('textbox')).toHaveLength(0);
      fireEvent.click(screen.getByText(/Sleep & Recovery/i));
      expect(screen.queryAllByRole('textbox').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: 'Hydration' })).toBeNull();
      fireEvent.click(screen.getByLabelText('Back'));
      expect(screen.getByRole('button', { name: 'Hydration' })).toBeInTheDocument();
      expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    } finally {
      globalThis.ResizeObserver = original;
    }
  });
});
