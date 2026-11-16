import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureSessionScope, invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { translate } from '@/i18n';
import type { RegisteredDevice } from '@/data/services/pushDevice';

const mocks = vi.hoisted(() => ({ permission: vi.fn(), request: vi.fn(), token: vi.fn(), register: vi.fn(), revoke: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: { eas: { projectId: 'synthetic-project' } } } } }));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: mocks.permission, requestPermissionsAsync: mocks.request,
  getExpoPushTokenAsync: mocks.token, setNotificationChannelAsync: vi.fn().mockResolvedValue(undefined),
  AndroidImportance: { HIGH: 4, DEFAULT: 3 }, AndroidNotificationVisibility: { PRIVATE: 0 },
}));
vi.mock('@/data/services/pushDevice', () => ({ pushDevicesApi: { register: mocks.register, revoke: mocks.revoke } }));

import { createPushController, refreshPushRegistration, stopPushOnSignOut } from '../hardware/push';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const device = (id: string): RegisteredDevice => ({ id, kind: 'EXPO', platform: 'android', createdAt: 1, lastSeenAt: null });
const controller = () => createPushController(key => translate('en', key), () => 'en');

beforeEach(() => {
  invalidateSessionScope(); setSessionAccount('synthetic-A');
  mocks.permission.mockReset().mockResolvedValue({ granted: true, canAskAgain: true });
  mocks.request.mockReset().mockResolvedValue({ granted: true });
  mocks.token.mockReset().mockResolvedValue({ data: 'ExpoPushToken[synthetic-token]' });
  mocks.register.mockReset().mockImplementation(async () => device(`device-${captureSessionScope().accountId}`));
  mocks.revoke.mockReset().mockResolvedValue({ success: true });
});
afterEach(async () => { await stopPushOnSignOut(); invalidateSessionScope(); });

describe('native push registration ownership', () => {
  it('discards A’s delayed reply and disables B’s current row', async () => {
    const oldReply = deferred<RegisteredDevice>();
    mocks.register.mockReturnValueOnce(oldReply.promise);
    const push = controller();
    const old = push.enable();
    await vi.waitFor(() => expect(mocks.register).toHaveBeenCalledOnce());
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    const latest = push.enable();
    oldReply.resolve(device('device-A'));
    expect(await old).toBe('off');
    expect(await latest).toBe('on');
    expect(await push.state()).toBe('on');
    expect(await push.disable()).toBe('off');
    expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith('device-synthetic-B');
    expect(await push.state()).toBe('off');
  });

  it('does not let a late logout completion clear B’s registration', async () => {
    const push = controller();
    await push.enable();
    const oldRevoke = deferred<{ success: boolean }>();
    mocks.revoke.mockReturnValueOnce(oldRevoke.promise);
    const logout = stopPushOnSignOut();
    expect(mocks.revoke).toHaveBeenCalledWith('device-synthetic-A');
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    expect(await push.enable()).toBe('on');
    oldRevoke.resolve({ success: true });
    await logout;
    expect(await push.state()).toBe('on');
    await push.disable();
    expect(mocks.revoke).toHaveBeenLastCalledWith('device-synthetic-B');
  });

  it('retires an in-flight registration before completing Turn off', async () => {
    const reply = deferred<RegisteredDevice>();
    mocks.register.mockReturnValueOnce(reply.promise);
    const push = controller();
    const enabling = push.enable();
    await vi.waitFor(() => expect(mocks.register).toHaveBeenCalledOnce());
    const disabling = push.disable();
    reply.resolve(device('pending-device'));
    expect(await enabling).toBe('off');
    expect(await disabling).toBe('off');
    expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith('pending-device');
    expect(await push.state()).toBe('off');
  });

  it('orders late cleanup before a subsequent Turn on', async () => {
    const reply = deferred<RegisteredDevice>();
    mocks.register.mockReturnValueOnce(reply.promise);
    const push = controller();
    const old = push.enable();
    await vi.waitFor(() => expect(mocks.register).toHaveBeenCalledOnce());
    const off = push.disable();
    const latest = push.enable();
    reply.resolve(device('old-device'));
    await Promise.all([old, off]);
    expect(await latest).toBe('on');
    expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith('old-device');
    expect(mocks.revoke.mock.invocationCallOrder[0]).toBeLessThan(mocks.register.mock.invocationCallOrder[1]);
    expect(await push.state()).toBe('on');
  });

  it.each(['permission', 'request', 'token'] as const)('denies registration after account change during %s', async boundary => {
    const wait = deferred<{ granted: boolean; canAskAgain: boolean; data: string }>();
    if (boundary === 'request') mocks.permission.mockResolvedValue({ granted: false, canAskAgain: true });
    mocks[boundary].mockReturnValueOnce(wait.promise);
    const enabling = controller().enable();
    await vi.waitFor(() => expect(mocks[boundary]).toHaveBeenCalledOnce());
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    wait.resolve({ granted: true, canAskAgain: true, data: 'ExpoPushToken[synthetic-token]' });
    expect(await enabling).toBe('off');
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it('does not recapture a new login after refresh’s permission check', async () => {
    const permission = deferred<{ granted: boolean }>();
    mocks.permission.mockReturnValueOnce(permission.promise);
    const refresh = refreshPushRegistration(key => translate('en', key), 'en');
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    permission.resolve({ granted: true });
    await refresh;
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it('retains a failed revocation for retry and never reports successful Turn off', async () => {
    const push = controller();
    await push.enable();
    mocks.revoke.mockRejectedValueOnce(new Error('Synthetic network failure'));
    await expect(push.disable()).rejects.toThrow('Synthetic network failure');
    expect(await push.state()).toBe('on');
    expect(await push.disable()).toBe('off');
    expect(mocks.revoke).toHaveBeenCalledTimes(2);
  });

  it('does not report the prior owner as registered after a failed B registration', async () => {
    const push = controller();
    await push.enable();
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    expect(await push.state()).toBe('off');
    mocks.register.mockRejectedValueOnce(new Error('Synthetic registration failure'));
    await expect(push.enable()).rejects.toThrow('Synthetic registration failure');
    expect(await push.state()).toBe('off');
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
});
