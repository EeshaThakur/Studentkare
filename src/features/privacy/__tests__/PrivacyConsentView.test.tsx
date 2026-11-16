import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider, translate } from '@/i18n';
import { axeViolations, describeViolations } from '@/test/axe';
import { navigate } from '@/lib/utils/workflowRouting';
import { PrivacyConsentView } from '../PrivacyConsentView';
import type { ConsentOverview } from '../privacyRepository';

vi.mock('@/lib/utils/workflowRouting', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/utils/workflowRouting')>()), navigate: vi.fn() }));

const SIGNED_UP = 1_760_000_000;

function overview(ayushOn: boolean, withdrawnAt: number | null = null, walletOn = false): ConsentOverview {
  return {
    required: { purposes: ['RECORDS_STORAGE', 'CAMPUS_ENROLMENT', 'ADULT_18_PLUS'], version: 'signup-2026-10-16b', language: 'en', givenAt: SIGNED_UP, noticeVersion: 'unpublished', termsVersion: '2026-11-01' },
    optional: [
      { purpose: 'AYUSH_HISTORY', on: ayushOn, canGiveHere: true, version: ayushOn ? 'optional-2026-10-23' : null, givenAt: ayushOn ? SIGNED_UP : null, withdrawnAt },
      { purpose: 'BLOOD_DONOR_CONTACT', on: false, canGiveHere: false, version: null, givenAt: null, withdrawnAt: null },
      { purpose: 'DOCUMENT_AI_ANALYSIS', on: false, canGiveHere: true, version: null, givenAt: null, withdrawnAt: null },
      { purpose: 'PICKUP_LOCATION', on: false, canGiveHere: true, version: null, givenAt: null, withdrawnAt: null },
      { purpose: 'PREVENTIVE_OFFERS', on: false, canGiveHere: true, version: null, givenAt: null, withdrawnAt: null },
      { purpose: 'SEASONAL_EDUCATION', on: false, canGiveHere: true, version: null, givenAt: null, withdrawnAt: null },
      { purpose: 'WALLET_GOOGLE', on: walletOn, canGiveHere: walletOn, version: walletOn ? 'wallet-google-2026-10-24' : null, givenAt: walletOn ? SIGNED_UP : null, withdrawnAt: null },
    ],
    history: [{ purposes: ['RECORDS_STORAGE', 'CAMPUS_ENROLMENT', 'ADULT_18_PLUS'], version: 'signup-2026-10-16b', givenAt: SIGNED_UP, withdrawnAt: null }],
  };
}

beforeEach(() => vi.mocked(navigate).mockClear());

describe('Privacy & consent (audit H2)', () => {
  it('lists the sign-up consents with wording, notice versions and how to withdraw them', async () => {
    const repo = { consents: vi.fn().mockResolvedValue(overview(false)), change: vi.fn() };
    const { container } = render(<PrivacyConsentView repository={repo} />);
    expect(await screen.findByText('Needed for your account')).toBeTruthy();
    expect(screen.getAllByText(/wording signup-2026-10-16b/)).toHaveLength(3);
    expect(screen.getByText('Privacy notice: not published yet when you signed up')).toBeTruthy();
    expect(screen.getByText('Terms shown: version 2026-11-01')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Delete my account/ }));
    expect(navigate).toHaveBeenCalledWith('delete-account');
    // Required ones have no switch; every optional one that can be given here has one, off.
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(5);
    expect(switches.every((item) => item.getAttribute('aria-checked') === 'false')).toBe(true);
    const v = await axeViolations(container);
    expect(v, describeViolations(v)).toEqual([]);
  });

  it('withdraws an optional consent as easily as it was given', async () => {
    const change = vi.fn().mockResolvedValue(overview(false, SIGNED_UP + 60));
    const repo = { consents: vi.fn().mockResolvedValue(overview(true)), change };
    render(<PrivacyConsentView repository={repo} />);
    const ayush = await screen.findByRole('switch', { name: /Keep my Ayush chats On/ });
    expect(ayush.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(ayush);
    expect(change).toHaveBeenCalledWith('AYUSH_HISTORY', false, 'en');
    await waitFor(() => expect(screen.getByRole('switch', { name: /Keep my Ayush chats Off/ }).getAttribute('aria-checked')).toBe('false'));
    expect(screen.getByText(/^Turned off/)).toBeTruthy();
  });

  it('requires refresh after an unconfirmed change and keeps data rights reachable', async () => {
    const repo = { consents: vi.fn().mockResolvedValueOnce(overview(true)).mockResolvedValue(overview(false)), change: vi.fn().mockRejectedValue(new Error('500')) };
    render(<PrivacyConsentView repository={repo} />);
    fireEvent.click(await screen.findByRole('switch', { name: /Keep my Ayush chats/ }));
    expect(await screen.findByText(translate('en', 'privacy.optional.unconfirmed'))).toHaveAttribute('role', 'alert');
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.queryByText(/nothing changed/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('privacy-rights'));
    expect(navigate).toHaveBeenCalledWith('data-rights');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: /Keep my Ayush chats Off/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText(translate('en', 'privacy.optional.unconfirmed'))).not.toBeInTheDocument();
  });

  it('sends a donor to register before giving donor contact', async () => {
    const repo = { consents: vi.fn().mockResolvedValue(overview(false)), change: vi.fn() };
    render(<PrivacyConsentView repository={repo} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Register as a donor first' }));
    expect(navigate).toHaveBeenCalledWith('lifeshare');
  });

  it('Google Wallet consent is given on the emergency card and withdrawn here (plan tier1-emergency-card-wallet-2026-10-24)', async () => {
    const change = vi.fn().mockResolvedValue(overview(false));
    const off = { consents: vi.fn().mockResolvedValue(overview(false)), change };
    const { unmount } = render(<PrivacyConsentView repository={off} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add from your emergency card' }));
    expect(navigate).toHaveBeenCalledWith('emergency-card');
    unmount();
    render(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(overview(false, null, true)), change }} />);
    fireEvent.click(await screen.findByRole('switch', { name: /Emergency card in Google Wallet On/ }));
    expect(change).toHaveBeenCalledWith('WALLET_GOOGLE', false, 'en');
  });

  it('shows a calm error with a retry when the consents cannot load', async () => {
    const consents = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(overview(false));
    render(<PrivacyConsentView repository={{ consents, change: vi.fn() }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Needed for your account')).toBeTruthy();
  });

  it.each(['en', 'te', 'hi'] as const)('%s: renders document wording and history and grants/withdraws using the current language', async (lang) => {
    const off = overview(false);
    const on: ConsentOverview = {
      ...off,
      optional: off.optional.map((item) => item.purpose === 'DOCUMENT_AI_ANALYSIS' ? { ...item, on: true, givenAt: SIGNED_UP, version: 'document-analysis-2026-11-15' } : item),
      history: [{ purposes: ['DOCUMENT_AI_ANALYSIS'], givenAt: SIGNED_UP, withdrawnAt: null, version: 'document-analysis-2026-11-15' }],
    };
    const withdrawn: ConsentOverview = {
      ...off, history: on.history.map((row) => ({ ...row, withdrawnAt: SIGNED_UP + 60 })),
    };
    const change = vi.fn().mockResolvedValueOnce(on).mockResolvedValueOnce(withdrawn);
    render(<LanguageProvider initial={lang}><PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(off), change }} /></LanguageProvider>);
    const row = await screen.findByTestId('privacy-row-DOCUMENT_AI_ANALYSIS');
    expect(within(row).getByText(translate(lang, 'privacy.purpose.DOCUMENT_AI_ANALYSIS.body'))).toBeInTheDocument();
    const control = within(row).getByRole('switch');
    expect(control).toHaveAccessibleName(`${translate(lang, 'privacy.purpose.DOCUMENT_AI_ANALYSIS.title')} ${translate(lang, 'privacy.optional.off')}`);
    fireEvent.click(control);
    expect(change).toHaveBeenCalledWith('DOCUMENT_AI_ANALYSIS', true, lang);
    await waitFor(() => expect(within(screen.getByTestId('privacy-row-DOCUMENT_AI_ANALYSIS')).getByRole('switch')).toHaveAttribute('aria-checked', 'true'));
    const history = screen.getByTestId('privacy-timeline');
    expect(within(history).getByText(translate(lang, 'privacy.purpose.DOCUMENT_AI_ANALYSIS.title'))).toBeInTheDocument();
    expect(within(history).getByText('document-analysis-2026-11-15')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('privacy-row-DOCUMENT_AI_ANALYSIS')).getByRole('switch'));
    expect(change).toHaveBeenLastCalledWith('DOCUMENT_AI_ANALYSIS', false, lang);
    await waitFor(() => expect(within(screen.getByTestId('privacy-row-DOCUMENT_AI_ANALYSIS')).getByRole('switch')).toHaveAttribute('aria-checked', 'false'));
  });

  it('serializes mutations and keeps the last confirmed state while saving', async () => {
    let finish: (value: ConsentOverview) => void = () => { throw new Error('not started'); };
    const change = vi.fn(() => new Promise<ConsentOverview>((resolve) => { finish = resolve; }));
    render(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(overview(false)), change }} />);
    const document = await screen.findByTestId('privacy-switch-DOCUMENT_AI_ANALYSIS');
    fireEvent.click(document);
    expect(document).toHaveAttribute('aria-checked', 'false');
    expect(document).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByRole('switch').every((control) => control.getAttribute('aria-disabled') === 'true')).toBe(true);
    fireEvent.click(screen.getByTestId('privacy-switch-AYUSH_HISTORY'));
    fireEvent.click(document);
    expect(change).toHaveBeenCalledTimes(1);
    await act(async () => { finish(overview(false)); });
    expect(document).toHaveAttribute('aria-busy', 'false');
  });

  it('denies offline changes and resumes from server state after reconnect', async () => {
    const change = vi.fn().mockResolvedValue(overview(false));
    render(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(overview(false)), change }} />);
    const control = await screen.findByTestId('privacy-switch-DOCUMENT_AI_ANALYSIS');
    act(() => { window.dispatchEvent(new Event('offline')); });
    expect(control).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(control);
    expect(change).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new Event('online')); });
    fireEvent.click(control);
    expect(change).toHaveBeenCalledWith('DOCUMENT_AI_ANALYSIS', true, 'en');
  });

  it.each([' ', '{Enter}'])('supports %s keyboard activation of the labelled document switch', async (key) => {
    const change = vi.fn().mockResolvedValue(overview(false));
    render(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(overview(false)), change }} />);
    const control = await screen.findByTestId('privacy-switch-DOCUMENT_AI_ANALYSIS');
    control.focus();
    await userEvent.keyboard(key);
    expect(change).toHaveBeenCalledWith('DOCUMENT_AI_ANALYSIS', true, 'en');
  });

  it('does not let a stale mutation overwrite a different repository ledger', async () => {
    let finish: (value: ConsentOverview) => void = () => { throw new Error('not started'); };
    const oldRepo = { consents: vi.fn().mockResolvedValue(overview(false)), change: vi.fn(() => new Promise<ConsentOverview>((resolve) => { finish = resolve; })) };
    const { rerender } = render(<PrivacyConsentView repository={oldRepo} />);
    fireEvent.click(await screen.findByTestId('privacy-switch-DOCUMENT_AI_ANALYSIS'));
    rerender(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(overview(true)), change: vi.fn() }} />);
    expect(await screen.findByRole('switch', { name: /Keep my Ayush chats On/ })).toHaveAttribute('aria-checked', 'true');
    await act(async () => { finish(overview(false)); });
    expect(screen.getByRole('switch', { name: /Keep my Ayush chats On/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('labels unknown historical purposes without exposing raw keys', async () => {
    const data = { ...overview(false), history: [{ purposes: ['FUTURE_UNKNOWN_PURPOSE', 'constructor'], version: 'historic', givenAt: SIGNED_UP, withdrawnAt: null }] };
    render(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(data), change: vi.fn() }} />);
    expect(await screen.findByTestId('privacy-timeline')).toHaveTextContent('Other recorded consent');
    expect(screen.queryByText(/FUTURE_UNKNOWN_PURPOSE|privacy.purpose|constructor/)).not.toBeInTheDocument();
  });

  it('disables document consent when the server denies changes', async () => {
    const data = overview(false);
    data.optional = data.optional.map((item) => item.purpose === 'DOCUMENT_AI_ANALYSIS' ? { ...item, canGiveHere: false } : item);
    const change = vi.fn();
    render(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(data), change }} />);
    const row = await screen.findByTestId('privacy-row-DOCUMENT_AI_ANALYSIS');
    expect(within(row).getByRole('switch')).toHaveAttribute('aria-disabled', 'true');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole('switch'));
    expect(change).not.toHaveBeenCalled();
  });

  it('ignores a stale initial load after the repository changes', async () => {
    let finish: (value: ConsentOverview) => void = () => { throw new Error('not started'); };
    const oldRepo = { consents: vi.fn(() => new Promise<ConsentOverview>((resolve) => { finish = resolve; })), change: vi.fn() };
    const { rerender } = render(<PrivacyConsentView repository={oldRepo} />);
    rerender(<PrivacyConsentView repository={{ consents: vi.fn().mockResolvedValue(overview(true)), change: vi.fn() }} />);
    expect(await screen.findByRole('switch', { name: /Keep my Ayush chats On/ })).toHaveAttribute('aria-checked', 'true');
    await act(async () => { finish(overview(false)); });
    expect(screen.getByRole('switch', { name: /Keep my Ayush chats On/ })).toHaveAttribute('aria-checked', 'true');
  });
});
