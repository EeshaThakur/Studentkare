import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { connectedProviders, registerHealthSource, syncToday } from '../sources/healthSources';
import { createHealthConnectConnector, createHealthKitConnector, createPhoneMotionConnector } from '../sources/connectors';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => { invalidateSessionScope(); setSessionAccount('synthetic-A'); });
afterEach(() => invalidateSessionScope());

const creators = [
  () => createHealthKitConnector({ isAvailable: async () => true, requestRead: async () => undefined,
    stepCount: async () => 123, distanceMetres: async () => 1000 }),
  () => createPhoneMotionConnector({ isAvailableAsync: async () => true,
    getPermissionsAsync: async () => ({ granted: true, canAskAgain: false }),
    requestPermissionsAsync: async () => ({ granted: true, canAskAgain: false }),
    getStepCountAsync: async () => ({ steps: 123 }), watchStepCount: () => ({ remove: () => undefined }) }),
  () => createHealthConnectConnector({ sdkStatus: async () => 'available', initialize: async () => true,
    grantedReads: async () => ['Steps'], requestReads: async () => ['Steps'],
    aggregate: async () => ({ value: 123, hasData: true }), openSettings: () => undefined }),
];

describe('per-login health source ownership', () => {
  it.each(creators)('requires B to connect after A, and rejects an anonymous connection', async (create) => {
    const connector = create();
    expect(await connector.connect()).toBe('connected');
    const request = vi.fn().mockResolvedValue({ day: { steps: 123 } });
    expect((await syncToday(request)).status).toBe('synced');
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    expect(await connector.status()).toBe('not_connected');
    expect(connectedProviders()).toEqual([]);
    expect((await syncToday(request)).status).toBe('not_connected');
    expect(request).toHaveBeenCalledTimes(1);
    expect(await connector.connect()).toBe('connected');
    expect(connectedProviders()).toEqual([connector.provider]);
    invalidateSessionScope();
    expect(await connector.connect()).toBe('not_connected');
  });

  it('does not post a delayed A read with B credentials', async () => {
    const reading = deferred<{ steps: number }>();
    registerHealthSource({ provider: 'healthkit', readDay: () => reading.promise });
    const request = vi.fn();
    const pending = syncToday(request);
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    registerHealthSource({ provider: 'healthkit', readDay: async () => ({ steps: 999 }) });
    reading.resolve({ steps: 123 });
    expect(await pending).toEqual({ status: 'not_connected' });
    expect(request).not.toHaveBeenCalled();
    expect(connectedProviders()).toEqual(['healthkit']);
  });

  it('does not post a read after the source was replaced in the same login', async () => {
    const reading = deferred<{ steps: number }>();
    registerHealthSource({ provider: 'healthkit', readDay: () => reading.promise });
    const request = vi.fn();
    const pending = syncToday(request);
    registerHealthSource(null);
    reading.resolve({ steps: 123 });
    expect(await pending).toEqual({ status: 'not_connected' });
    expect(request).not.toHaveBeenCalled();
  });

  it('ignores old HealthKit permission completion after B connects on the same connector', async () => {
    const permission = deferred<void>();
    const requestRead = vi.fn().mockImplementationOnce(() => permission.promise).mockResolvedValue(undefined);
    const connector = createHealthKitConnector({ isAvailable: async () => true, requestRead,
      stepCount: async () => 123, distanceMetres: async () => 1000 });
    const old = connector.connect();
    await vi.waitFor(() => expect(requestRead).toHaveBeenCalledTimes(1));
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    expect(await connector.connect()).toBe('connected');
    permission.resolve();
    expect(await old).toBe('not_connected');
    expect(await connector.status()).toBe('connected');
    expect(connectedProviders()).toEqual(['healthkit']);
  });
});
