import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@/data/services/http';
import { translate } from '@/i18n';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { skIcons } from '@/design-system/icons/generated/skIconData';
import { ThemeProvider } from '@/theme/tokens/theme';
import { VaultImportViewModel } from '../../viewmodel/VaultImportViewModel';
import type { PickedVaultFile } from '../../viewmodel/VaultImportViewModel';
import { VaultImportSheet } from '../VaultImportSheet';

const en = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('en', key, params);
const file = (name: string, size = 1000, type = 'application/pdf'): PickedVaultFile => ({ name, size, type, append: (form) => form.append('file', name) });
type Request = ConstructorParameters<typeof VaultImportViewModel>[0];

function open(files: PickedVaultFile[], answer: (form: FormData) => Promise<unknown>) {
  const request = vi.fn((_path: string, options?: RequestInit) => answer(options?.body as FormData));
  const vm = new VaultImportViewModel(request as unknown as Request);
  const onRefresh = vi.fn();
  const onLabReport = vi.fn();
  const onClose = vi.fn();
  render(<ThemeProvider><VaultImportSheet visible onClose={onClose} onRefresh={onRefresh} onLabReport={onLabReport} pick={async () => files} viewModel={vm} /></ThemeProvider>);
  return { vm, request, onRefresh, onLabReport, onClose };
}

beforeEach(() => { invalidateSessionScope(); setSessionAccount('synthetic-A'); });

describe('the vault upload sheet', () => {
  it('offers "Choose for me" first, then the six folders, and says what each choice means', () => {
    open([], async () => ({ id: 'x' }));
    expect(screen.getByTestId('vault-import-folder-AUTO').getAttribute('aria-pressed')).toBe('true');
    for (const folder of ['PRESCRIPTION', 'LAB', 'VACCINE', 'DISCHARGE_SUMMARY', 'CAMP_REPORT', 'OTHER']) {
      expect(screen.getByTestId(`vault-import-folder-${folder}`)).toBeInTheDocument();
    }
    expect(screen.getByText(en('swt.vault.import.autoHelp'))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('vault-import-folder-LAB'));
    expect(screen.getByText(en('swt.vault.import.pickHelp'))).toBeInTheDocument();
  });

  it('lists the chosen files with a name to edit, sends them, and shows each result', async () => {
    const answers: Record<string, () => Promise<unknown>> = {
      'cbc march': async () => ({ id: '1', category: 'LAB', filedForYou: true }),
      'My prescription': async () => ({ id: '2', duplicate: true, category: 'PRESCRIPTION', filedForYou: false }),
      'notes': async () => { throw new ApiError('Upload a valid PDF, PNG, JPEG, or Word (.docx) file.', 422); },
    };
    const { vm, request, onRefresh } = open([file('cbc_march.pdf'), file('IMG_0042.jpg', 900, 'image/jpeg'), file('notes.docx', 800, '')], (form) => answers[String(form.get('title'))]());
    fireEvent.click(screen.getByTestId('vault-import-choose'));
    await waitFor(() => expect(vm.items).toHaveLength(3));
    expect(screen.getAllByText(en('swt.vault.import.state.waiting'))).toHaveLength(3);
    fireEvent.change(screen.getByTestId(`vault-import-title-${vm.items[1].key}`), { target: { value: 'My prescription' } });
    fireEvent.click(screen.getByText(en('swt.vault.import.start', { count: 3 })));
    await waitFor(() => expect(screen.getByTestId('vault-import-summary')).toBeInTheDocument());
    expect(request).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('vault-import-summary').textContent).toBe(en('swt.vault.import.summary', { added: 1, duplicate: 1, refused: 1 }));
    expect(screen.getByText(en('swt.vault.import.filedForYou', { folder: en('swt.vault.type.LAB') }))).toBeInTheDocument();
    expect(screen.getByText(en('swt.vault.import.addedTo', { folder: en('swt.vault.type.PRESCRIPTION') }))).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).toBe(en('swt.vault.import.refused.type'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    // The server's own message is never shown.
    expect(document.body.textContent).not.toMatch(/Upload a valid PDF/);
  });

  it('does not reload the vault after a confirmed refusal', async () => {
    const { vm, onRefresh } = open([file('a.pdf')], async () => { throw new ApiError('', 422); });
    fireEvent.click(screen.getByTestId('vault-import-choose'));
    await waitFor(() => expect(vm.items).toHaveLength(1));
    fireEvent.click(screen.getByTestId('vault-import-start'));
    await waitFor(() => expect(vm.finished).toBe(true));
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(en('swt.vault.import.refused.type'));
  });

  it('refreshes after a lost response even without an acknowledged addition', async () => {
    const { vm, request, onRefresh } = open([file('a.pdf')], async () => { throw new ApiError('', 0); });
    fireEvent.click(screen.getByTestId('vault-import-choose'));
    await waitFor(() => expect(vm.items).toHaveLength(1));
    fireEvent.click(screen.getByTestId('vault-import-start'));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.getByText(en('swt.vault.import.state.unconfirmed'))).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).toBe(en('swt.vault.import.unconfirmedHelp'));
    expect(screen.getByTestId('vault-import-summary').textContent).toBe(en('swt.vault.import.summaryUnconfirmed', {
      added: 0, duplicate: 0, refused: 0, unconfirmed: 1,
    }));
  });

  it('lets a waiting file be removed, and keeps the lab report upload one tap away', async () => {
    const { vm, onLabReport, onClose } = open([file('a.pdf'), file('b.pdf')], async () => ({ id: 'x' }));
    fireEvent.click(screen.getByTestId('vault-import-choose'));
    await waitFor(() => expect(vm.items).toHaveLength(2));
    fireEvent.click(screen.getByLabelText(en('swt.vault.import.remove', { name: 'a.pdf' })));
    expect(vm.items.map((item) => item.file.name)).toEqual(['b.pdf']);
    fireEvent.click(screen.getByTestId('vault-import-lab'));
    expect(onLabReport).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('draws only icons from the kit and has every line in Telugu and Hindi', () => {
    for (const icon of ['upload', 'file-text', 'clock', 'check-circle', 'copy', 'alert-triangle', 'x', 'sparkles']) expect(Object.keys(skIcons)).toContain(icon);
    const keys = ['title', 'sub', 'auto', 'autoHelp', 'pickHelp', 'choose', 'start', 'summary', 'filedForYou', 'state.added', 'state.duplicate', 'state.refused', 'refused.virus', 'state.unconfirmed', 'summaryUnconfirmed', 'unconfirmedHelp', 'badge'] as const;
    for (const key of keys) {
      for (const locale of ['te', 'hi'] as const) expect(translate(locale, `swt.vault.import.${key}`)).not.toBe(translate('en', `swt.vault.import.${key}`));
    }
  });
});
