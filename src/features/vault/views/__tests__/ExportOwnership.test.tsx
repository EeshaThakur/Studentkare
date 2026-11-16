import React, { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { apiRequest } from '@/data/services/http';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { M2Responsive } from '@/design-system/m2';
import { DataExportBoard } from '@/features/account/views/DataExportBoard';
import { recordsExportFixture } from '@/data/repositories/__tests__/recordsExportFixture';
import { HealthVaultViewModel } from '../../viewmodel/HealthVaultViewModel';
import { HealthVaultView } from '../HealthVaultView';

afterEach(() => { vi.restoreAllMocks(); invalidateSessionScope(); });

it.each(['vault', 'account'])('saves one active %s export after StrictMode remount', async (entry) => {
  setSessionAccount('synthetic-A');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(
    String(url).includes('/records/export') ? recordsExportFixture() : { items: [], total: 0 }), { status: 200 }));
  const save = vi.fn();
  const vm = new HealthVaultViewModel(apiRequest);
  vm.documents = [{ id: 'fixture-document', title: 'Synthetic document', category: 'LAB', createdAt: 1 }]; vm.shares = []; vm.total = 1;
  render(<StrictMode><M2Responsive layout="desktop">{entry === 'vault'
    ? <HealthVaultView viewModel={vm} online tab="documents" onTabChange={() => {}} locale="en-IN" links={{ saveExport: save }} />
    : <DataExportBoard links={{ save }} />}</M2Responsive></StrictMode>);
  fireEvent.click(screen.getByTestId(entry === 'vault' ? 'vault-export' : 'data-export-prepare'));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(recordsExportFixture()));
});

it.each(['vault', 'account'].flatMap((entry) => ['unmount', 'logout', 'switch'].map((exit) => [entry, exit])))('does not save an old %s export after %s', async (entry, exit) => {
  setSessionAccount('synthetic-A');
  let release: (response: Response) => void = () => {};
  const pending = new Promise<Response>((resolve) => { release = resolve; });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => String(url).includes('/records/export')
    ? pending : new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 }));
  const save = vi.fn();
  const vm = new HealthVaultViewModel(apiRequest);
  vm.documents = [{ id: 'fixture-document', title: 'Synthetic document', category: 'LAB', createdAt: 1 }]; vm.shares = []; vm.total = 1;
  const view = render(<M2Responsive layout="desktop">{entry === 'vault'
    ? <HealthVaultView viewModel={vm} online tab="documents" onTabChange={() => {}} locale="en-IN" links={{ saveExport: save }} />
    : <DataExportBoard links={{ save }} />}</M2Responsive>);
  fireEvent.click(screen.getByTestId(entry === 'vault' ? 'vault-export' : 'data-export-prepare'));
  if (exit === 'unmount') view.unmount();
  else { invalidateSessionScope(); if (exit === 'switch') setSessionAccount('synthetic-B'); }
  await act(async () => { release(new Response(JSON.stringify(recordsExportFixture()), { status: 200 })); await pending; });
  expect(save).not.toHaveBeenCalled();
});

it('lets an active student retry after an invalid export response', async () => {
  setSessionAccount('synthetic-A');
  let valid = false;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(
    String(url).includes('/records/export') ? valid ? recordsExportFixture() : { user: {} } : { items: [], total: 0 }), { status: 200 }));
  const save = vi.fn();
  render(<DataExportBoard links={{ save }} />);
  fireEvent.click(screen.getByTestId('data-export-prepare'));
  await waitFor(() => expect(screen.getByTestId('data-export-prepare')).not.toHaveAttribute('aria-disabled', 'true'));
  expect(save).not.toHaveBeenCalled();
  valid = true;
  fireEvent.click(screen.getByTestId('data-export-prepare'));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(recordsExportFixture()));
});

it('rejects a retired viewmodel export even after a fresh load reactivates it', async () => {
  setSessionAccount('synthetic-A');
  let release: (response: Response) => void = () => {};
  const pending = new Promise<Response>((resolve) => { release = resolve; });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => String(url).includes('/records/export')
    ? pending : new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 }));
  const vm = new HealthVaultViewModel(apiRequest);
  const exported = vm.exportAll();
  vm.dispose();
  await vm.load();
  release(new Response(JSON.stringify(recordsExportFixture()), { status: 200 }));
  expect(await exported).toBeNull();
});
