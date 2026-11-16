import { afterEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { exportRecords, validateRecordsExport } from '../RecordsExportRepository';
import { recordsExportFixture } from './recordsExportFixture';

afterEach(() => { invalidateSessionScope(); vi.restoreAllMocks(); });

describe('clinical export validation', () => {
  it('preserves every current category, nullable fields and additional valid JSON fields', () => {
    const payload = { ...recordsExportFixture(), futureCategory: [{ value: 'synthetic-only', optional: null }] };
    expect(validateRecordsExport(payload)).toEqual(payload);
  });

  it('accepts empty record categories without inventing content', () => {
    const payload = { ...recordsExportFixture(), documents: [], readings: [], policies: [], labResults: [],
      pinnedLabTests: [], appointments: [], prescriptions: [], visitNotes: [], consents: [], crisisEvents: [] };
    expect(validateRecordsExport(payload)).toEqual(payload);
  });

  for (const category of Object.keys(recordsExportFixture())) {
    it(`denies a missing ${category} category`, () => {
      const payload: Record<string, unknown> = { ...recordsExportFixture() };
      expect(payload[category]).toBeDefined();
      delete payload[category];
      expect(() => validateRecordsExport(payload)).toThrow();
    });
  }

  it.each([
    { ...recordsExportFixture(), readings: [{ id: 'fixture', metric: 'weight', value: '60', recordedAt: 1, source: 'MANUAL' }] },
    { ...recordsExportFixture(), labResults: [{ ...recordsExportFixture().labResults[0], valueNumeric: Number.NaN }] },
    { ...recordsExportFixture(), prescriptions: [{ ...recordsExportFixture().prescriptions[0], items: [{ genericName: 'fixture' }] }] },
    { ...recordsExportFixture(), user: { ...recordsExportFixture().user, allergies: ['fixture', 1] } },
    { ...recordsExportFixture(), consents: [{ ...recordsExportFixture().consents[0], withdrawnAt: 'yesterday' }] },
  ])('denies malformed nested health data without logging it', (payload) => {
    expect(() => validateRecordsExport(payload)).toThrow();
  });
});

describe('clinical export ownership', () => {
  it('refuses an anonymous request before HTTP', async () => {
    invalidateSessionScope();
    const request = vi.fn();
    await expect(exportRecords(request)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects a completed response after logout/account replacement', async () => {
    setSessionAccount('synthetic-A');
    let release: (value: unknown) => void = () => {};
    const request = vi.fn(() => new Promise((resolve) => { release = resolve; })) as typeof import('@/data/services/http').apiRequest;
    const pending = exportRecords(request);
    invalidateSessionScope();
    setSessionAccount('synthetic-B');
    release(recordsExportFixture());
    await expect(pending).rejects.toThrow();
  });

  it('rejects another owner in an otherwise valid response', async () => {
    setSessionAccount('synthetic-A');
    const request = vi.fn(async () => recordsExportFixture('synthetic-B')) as typeof import('@/data/services/http').apiRequest;
    await expect(exportRecords(request)).rejects.toThrow();
  });
});
