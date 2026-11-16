import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { M2SearchField, M2Tabs } from '..';

afterEach(cleanup);

function Tabs({ segmented }: { segmented: boolean }) {
  const [current, setCurrent] = useState('documents');
  return <M2Tabs label="Synthetic sections" current={current} onChange={setCurrent} segmented={segmented}
    tabs={[{ key: 'documents', label: 'Documents' }, { key: 'prescriptions', label: 'Prescriptions' }, { key: 'sharing', label: 'Sharing' }]} />;
}

describe('shared M2 keyboard controls', () => {
  it.each([false, true])('moves selection, focus and tab order together (segmented=%s)', segmented => {
    render(<Tabs segmented={segmented} />);
    const first = screen.getByRole('tab', { name: 'Documents' });
    const second = screen.getByRole('tab', { name: 'Prescriptions' });
    const last = screen.getByRole('tab', { name: 'Sharing' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(second, { key: 'ArrowLeft' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
  });

  it('activates a search trigger using Space and Enter with button semantics', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    render(<M2SearchField label="Open search" placeholder="Search" onPress={open} />);
    const button = screen.getByRole('button', { name: 'Open search' });
    button.focus();
    await user.keyboard(' ');
    expect(open).toHaveBeenCalledTimes(1);
    await user.keyboard('{Enter}');
    expect(open).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('keeps the actual editable search field as a search landmark', () => {
    render(<M2SearchField label="Search records" placeholder="Search" value="" onChangeText={vi.fn()} />);
    expect(screen.getByRole('search')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search records' })).toBeInTheDocument();
  });
});
