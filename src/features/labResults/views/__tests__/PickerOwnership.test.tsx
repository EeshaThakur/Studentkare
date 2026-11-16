import React, { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import type { PickedReport } from '../../viewmodel/ReportUploadViewModel';

const picker = vi.hoisted(() => ({ result: Promise.resolve<PickedReport | null>(null) }));
vi.mock('../pickReportFile.web', () => ({ pickReportFile: () => picker.result }));
vi.mock('../M2ReportUploadView', () => ({ M2ReportUploadView: ({ sources }: { sources: { pdf: () => void } }) => <button onClick={sources.pdf}>Pick synthetic report</button> }));
import { M2ReportUploadRoute } from '../M2ReportUploadRoute';

afterEach(() => { vi.restoreAllMocks(); invalidateSessionScope(); });

it.each(['unmount', 'logout', 'switch'])('does not upload a picker result after %s', async (retirement) => {
  setSessionAccount('synthetic-A');
  let release: (file: PickedReport) => void = () => {};
  picker.result = new Promise((resolve) => { release = resolve; });
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
  const view = render(<M2ReportUploadRoute />);
  fireEvent.click(screen.getByRole('button', { name: 'Pick synthetic report' }));
  if (retirement === 'unmount') view.unmount();
  else { invalidateSessionScope(); if (retirement === 'switch') setSessionAccount('synthetic-B'); }
  await act(async () => { release({ name: 'fixture.pdf', append: (form) => form.append('file', new Blob(['synthetic']), 'fixture.pdf') }); });
  expect(fetch).not.toHaveBeenCalled();
});

it('uploads a new same-owner selection once after StrictMode remount', async () => {
  setSessionAccount('synthetic-A');
  picker.result = Promise.resolve({ name: 'fixture.pdf', append: (form) => form.append('file', new Blob(['synthetic']), 'fixture.pdf') });
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(
    String(url).endsWith('/health/documents') ? { id: 'fixture-document' } : { items: [], documentId: 'fixture-document' }), { status: 200 }));
  render(<StrictMode><M2ReportUploadRoute /></StrictMode>);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Pick synthetic report' })); });
  expect(fetch.mock.calls.filter(([url, init]) => String(url).endsWith('/health/documents') && init?.method === 'POST')).toHaveLength(1);
});

it('cancelled selection sends nothing', async () => {
  setSessionAccount('synthetic-A');
  picker.result = Promise.resolve(null);
  const fetch = vi.spyOn(globalThis, 'fetch');
  render(<M2ReportUploadRoute />);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Pick synthetic report' })); });
  expect(fetch).not.toHaveBeenCalled();
});
