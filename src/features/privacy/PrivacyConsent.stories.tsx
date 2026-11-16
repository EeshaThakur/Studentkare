import React, { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { LanguageProvider } from '@/i18n';
import type { Lang } from '@/i18n';
import { PrivacyConsentView } from './PrivacyConsentView';
import { OPTIONAL_PURPOSES } from './privacyRepository';
import type { ConsentOverview } from './privacyRepository';

/** Synthetic consent states; no records, providers or authenticated API calls. */
const GIVEN_AT = 1_760_000_000;
function overview(on: boolean, withdrawn = false): ConsentOverview {
  return {
    required: { purposes: ['RECORDS_STORAGE', 'CAMPUS_ENROLMENT', 'ADULT_18_PLUS'], version: 'signup-story', language: 'en', givenAt: GIVEN_AT, noticeVersion: 'notice-story', termsVersion: 'terms-story' },
    optional: OPTIONAL_PURPOSES.map((purpose) => ({
      purpose, on: purpose === 'DOCUMENT_AI_ANALYSIS' && on,
      canGiveHere: purpose !== 'BLOOD_DONOR_CONTACT' && purpose !== 'WALLET_GOOGLE',
      version: purpose === 'DOCUMENT_AI_ANALYSIS' && on ? 'document-analysis-2026-11-15' : null,
      givenAt: purpose === 'DOCUMENT_AI_ANALYSIS' && on ? GIVEN_AT : null,
      withdrawnAt: purpose === 'DOCUMENT_AI_ANALYSIS' && withdrawn ? GIVEN_AT + 60 : null,
    })),
    history: on || withdrawn ? [{ purposes: ['DOCUMENT_AI_ANALYSIS'], version: 'document-analysis-2026-11-15', givenAt: GIVEN_AT, withdrawnAt: withdrawn ? GIVEN_AT + 60 : null }] : [],
  };
}

function ConsentStory({ lang, state, wide }: { lang: Lang; state: 'off' | 'on' | 'withdrawn' | 'loading' | 'error' | 'unconfirmed' | 'saving'; wide: boolean }) {
  const repository = useMemo(() => ({
    consents: (): Promise<ConsentOverview> => state === 'loading' ? new Promise(() => undefined)
      : state === 'error' ? Promise.reject(new Error('synthetic')) : Promise.resolve(overview(state === 'on', state === 'withdrawn')),
    change: (_purpose: string, granted: boolean): Promise<ConsentOverview> => state === 'unconfirmed' ? Promise.reject(new Error('synthetic'))
      : state === 'saving' ? new Promise(() => undefined) : Promise.resolve(overview(granted, !granted)),
  }), [state]);
  return <LanguageProvider key={lang} initial={lang}><PrivacyConsentView repository={repository} wide={wide} links={{ back: () => undefined, export: () => undefined, delete: () => undefined, emergencyCard: () => undefined, lifeshare: () => undefined, shares: () => undefined, dataRights: () => undefined }} /></LanguageProvider>;
}

const meta = {
  title: 'Privacy/Consent ledger', component: ConsentStory,
  args: { lang: 'en', state: 'off', wide: false },
  argTypes: { lang: { control: 'select', options: ['en', 'te', 'hi'] }, state: { control: 'select', options: ['off', 'on', 'withdrawn', 'loading', 'error', 'unconfirmed', 'saving'] } },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ConsentStory>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Given: Story = { args: { state: 'on' } };
export const Withdrawn: Story = { args: { state: 'withdrawn' } };
export const Loading: Story = { args: { state: 'loading' } };
export const LoadError: Story = { args: { state: 'error' } };
/** Activate the document switch to inspect the pending/unconfirmed state. */
export const Saving: Story = { args: { state: 'saving' } };
export const Unconfirmed: Story = { args: { state: 'unconfirmed' } };
export const Telugu: Story = { args: { lang: 'te' } };
export const Hindi: Story = { args: { lang: 'hi' } };
export const Desktop: Story = { args: { wide: true } };
