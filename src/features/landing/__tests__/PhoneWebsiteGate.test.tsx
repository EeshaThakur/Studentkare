import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { withPhoneWebsiteGate } from '../PhoneWebsiteGate';

const phone = vi.hoisted(() => ({ current: false }));
vi.mock('@/design-system/navigation/usePhoneFrame', () => ({ usePhoneFrame: () => phone.current }));
const auth = vi.hoisted(() => ({ user: null as null | { id: string }, status: 'ready' }));
vi.mock('@/data/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/core/navigation', () => ({ Navigate: ({ to }: { to: string }) => <div data-testid="to">{to}</div> }));
vi.mock('@/design-system/feedback/ScreenLoading', () => ({ ScreenLoading: () => <div>loading</div> }));

const Site = () => <div>website page</div>;
const Gated = withPhoneWebsiteGate(Site);

beforeEach(() => { phone.current = false; auth.user = null; auth.status = 'ready'; });

describe('withPhoneWebsiteGate', () => {
  it('shows the website page at web widths', () => {
    render(<Gated />);
    expect(screen.getByText('website page')).toBeTruthy();
  });
  it('sends a signed-out phone to the app intro', () => {
    phone.current = true;
    render(<Gated />);
    expect(screen.getByTestId('to').textContent).toBe('/welcome');
  });
  it('sends a signed-in phone to the student home', () => {
    phone.current = true; auth.user = { id: 'u1' };
    render(<Gated />);
    expect(screen.getByTestId('to').textContent).toBe('/health');
  });
  it('waits while the session loads on a phone', () => {
    phone.current = true; auth.status = 'loading';
    render(<Gated />);
    expect(screen.getByText('loading')).toBeTruthy();
    expect(screen.queryByTestId('to')).toBeNull();
  });
});
