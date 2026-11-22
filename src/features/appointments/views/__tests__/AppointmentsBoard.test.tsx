import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '@/i18n';
import type { BoardAppointment } from '../AppointmentsBoard';

const mocks = vi.hoisted(() => ({ request: vi.fn(), reload: vi.fn(), handlers: new Map<string, () => void>() }));
let appointments: BoardAppointment[] = [];
let response = { items: appointments };
vi.mock('@/hooks/api/useApiResource', () => ({
  useApiResource: (path: string) => ({ data: path.startsWith('/appointments') ? response : { items: [{ id: 'consult', name: 'Synthetic consultation' }] }, loading: false, error: null, reload: mocks.reload }),
}));
vi.mock('@/data/services/http', async original => ({ ...(await original<typeof import('@/data/services/http')>()), apiRequest: mocks.request }));
vi.mock('@/design-system/board/BoardKit', async original => {
  const actual = await original<typeof import('@/design-system/board/BoardKit')>();
  return { ...actual, TextLink: (props: React.ComponentProps<typeof actual.TextLink>) => {
    mocks.handlers.set(props.label, props.onPress);
    return <actual.TextLink {...props} />;
  } };
});
import { AppointmentsBoard } from '../AppointmentsBoard';

const START = Date.parse('2099-01-05T10:00:00+05:30');
const END = Date.parse('2099-01-05T10:30:00+05:30');
const CLOSE = Date.parse('2099-01-05T11:00:00+05:30');
const confirmed: BoardAppointment = { id: 'confirmed', catalogItemId: 'consult', slotStart: new Date(START).toISOString(), slotEnd: new Date(END).toISOString(), status: 'CONFIRMED', createdAt: 1, joinClosesAt: CLOSE / 1000 };
const request: BoardAppointment = { ...confirmed, id: 'request', status: 'REQUESTED', joinClosesAt: null };
const label = (key: Parameters<typeof translate>[1]) => translate('en', key);
function records(items: BoardAppointment[]) { appointments = items; response = { items }; }

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(START - 60_000);
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  mocks.request.mockReset().mockResolvedValue({ status: 'CANCELLED' }); mocks.reload.mockReset(); mocks.handlers.clear();
  records([confirmed]);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('appointment join deadline and offline mutation guards', () => {
  it.each([START - 60_000, START, START + 15 * 60_000, END, CLOSE - 1])('retains confirmed check-in at %s', time => {
    vi.setSystemTime(time);
    const join = vi.fn();
    render(<AppointmentsBoard links={{ book: vi.fn(), join }} />);
    fireEvent.click(screen.getByRole('link', { name: label('care.appts.checkIn') }));
    expect(join).toHaveBeenCalledExactlyOnceWith(confirmed);
  });

  it('keeps the mounted call accessible through start and closes it at the server deadline', async () => {
    render(<AppointmentsBoard links={{ book: vi.fn(), join: vi.fn() }} />);
    await act(async () => { vi.advanceTimersByTime(CLOSE - (START - 60_000) - 1); });
    expect(screen.getByRole('link', { name: label('care.appts.checkIn') })).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(screen.queryByRole('link', { name: label('care.appts.checkIn') })).toBeNull();
    expect(screen.getByRole('heading', { name: label('pb.appt.past') })).toBeInTheDocument();
  });

  it.each(['COMPLETED', 'CANCELLED', 'NO_SHOW'])('never offers check-in for %s', status => {
    records([{ ...confirmed, status }]);
    render(<AppointmentsBoard links={{ book: vi.fn(), join: vi.fn() }} />);
    expect(screen.queryByRole('link', { name: label('care.appts.checkIn') })).toBeNull();
  });

  it('honours the server deadline when it differs from the default grace', async () => {
    records([{ ...confirmed, joinClosesAt: (END + 5 * 60_000) / 1000 }]);
    vi.setSystemTime(END);
    render(<AppointmentsBoard links={{ book: vi.fn(), join: vi.fn() }} />);
    expect(screen.getByRole('link', { name: label('care.appts.checkIn') })).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(5 * 60_000); });
    expect(screen.queryByRole('link', { name: label('care.appts.checkIn') })).toBeNull();
  });

  it('denies cancellation even if a disabled control’s handler is invoked directly', async () => {
    records([request]);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    render(<AppointmentsBoard links={{ book: vi.fn() }} />);
    expect(screen.getByRole('link', { name: label('care.appts.cancel') })).toHaveAttribute('aria-disabled', 'true');
    await act(async () => { mocks.handlers.get(label('care.appts.cancel'))?.(); });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('denies loss of connectivity between render and click, then allows a restored cancellation', async () => {
    records([request]);
    render(<AppointmentsBoard links={{ book: vi.fn() }} />);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    fireEvent.click(screen.getByRole('link', { name: label('care.appts.cancel') }));
    expect(mocks.request).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: label('care.appts.cancel') })); });
    expect(mocks.request).toHaveBeenCalledExactlyOnceWith('/appointments/request', { method: 'PATCH', body: JSON.stringify({ status: 'CANCELLED' }) });
    expect(mocks.reload).toHaveBeenCalledOnce();
  });

  it('denies an expired check-in when the old handler is called before the deadline rerender', () => {
    const join = vi.fn();
    render(<AppointmentsBoard links={{ book: vi.fn(), join }} />);
    vi.setSystemTime(CLOSE);
    mocks.handlers.get(label('care.appts.checkIn'))?.();
    expect(join).not.toHaveBeenCalled();
  });
});
