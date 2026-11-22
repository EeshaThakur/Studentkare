import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from '../Controls';
import { RadioGroup } from '../RadioGroup';

describe('shared choice keyboard behavior', () => {
  it('selects a checkbox once with Space, prevents scrolling, and ignores repeat', async () => {
    const change = vi.fn();
    render(<Checkbox label="Synthetic permission" checked={false} onChange={change} />);
    const box = screen.getByRole('checkbox');
    box.focus();
    await userEvent.keyboard(' ');
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
    const repeated = new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true });
    box.dispatchEvent(repeated);
    expect(repeated.defaultPrevented).toBe(true);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('retains Enter activation without double-toggling', async () => {
    const change = vi.fn();
    render(<Checkbox label="Synthetic permission" checked onChange={change} />);
    screen.getByRole('checkbox').focus();
    await userEvent.keyboard('{Enter}');
    expect(change).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('disabled checkboxes ignore Space, Enter and click', async () => {
    const change = vi.fn();
    render(<Checkbox label="Synthetic permission" checked={false} onChange={change} disabled />);
    const box = screen.getByRole('checkbox');
    fireEvent.keyDown(box, { key: ' ' });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.click(box);
    expect(change).not.toHaveBeenCalled();
  });

  function Choices({ disabled = false, empty = false }: { disabled?: boolean; empty?: boolean }) {
    const [value, setValue] = useState<string | null>(empty ? null : 'b');
    return <RadioGroup label="Synthetic choices" value={value} onChange={setValue} disabled={disabled}
      options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }, { value: 'c', label: 'Gamma' }]} />;
  }

  it('has one tab stop and wraps arrow selection/focus in both directions', async () => {
    render(<Choices />);
    const [a, b, c] = screen.getAllByRole('radio');
    expect([a.tabIndex, b.tabIndex, c.tabIndex]).toEqual([-1, 0, -1]);
    b.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(c).toHaveFocus(); expect(c).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(a).toHaveFocus(); expect(a).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{ArrowUp}');
    expect(c).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(b).toHaveFocus();
    expect([a.tabIndex, b.tabIndex, c.tabIndex]).toEqual([-1, 0, -1]);
  });

  it('unselected groups enter at the first option and Space selects it once', async () => {
    const change = vi.fn();
    render(<RadioGroup label="Synthetic choices" options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]}
      value={null} onChange={change} />);
    const [a, b] = screen.getAllByRole('radio');
    expect([a.tabIndex, b.tabIndex]).toEqual([0, -1]);
    a.focus(); await userEvent.keyboard(' ');
    expect(change).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('disabled radio groups have no tab stop or keyboard/pointer selection', () => {
    const change = vi.fn();
    render(<RadioGroup label="Synthetic choices" options={[{ value: 'a', label: 'Alpha' }]}
      value={null} onChange={change} disabled />);
    const radio = screen.getByRole('radio');
    expect(radio.tabIndex).toBe(-1);
    fireEvent.keyDown(radio, { key: ' ' });
    fireEvent.keyDown(radio, { key: 'ArrowDown' });
    fireEvent.click(radio);
    expect(change).not.toHaveBeenCalled();
  });
});
