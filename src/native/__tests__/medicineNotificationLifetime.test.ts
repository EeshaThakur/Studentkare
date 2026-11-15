import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';

const os = vi.hoisted(() => ({
  channel: vi.fn(), schedule: vi.fn(), cancel: vi.fn(), request: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(), AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  setNotificationChannelAsync: os.channel, scheduleNotificationAsync: os.schedule,
  cancelScheduledNotificationAsync: os.cancel, requestPermissionsAsync: os.request,
}));
import { createReminderScheduler } from '../hardware/notifications';

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
const words = () => ({ title: 'Synthetic reminder', body: 'Synthetic generic body', channelName: 'Synthetic channel' });

beforeEach(() => {
  invalidateSessionScope(); setSessionAccount('synthetic-A');
  os.channel.mockReset().mockResolvedValue(undefined);
  os.schedule.mockReset().mockResolvedValue(undefined);
  os.cancel.mockReset().mockResolvedValue(undefined);
  os.request.mockReset().mockResolvedValue({ granted: true });
});
afterEach(() => invalidateSessionScope());

describe('native medicine OS mutation lifetime', () => {
  it('does not schedule when the channel operation finishes after disposal', async () => {
    const channel = deferred();
    os.channel.mockImplementationOnce(() => channel.promise);
    let active = true;
    const pending = createReminderScheduler(words).set('plan-A', 'morning', () => active);
    await vi.waitFor(() => expect(os.channel).toHaveBeenCalledOnce());
    active = false;
    channel.resolve();
    await pending;
    expect(os.schedule).not.toHaveBeenCalled();
  });

  it('cleans up a stale in-flight write before a new login writes the same plan', async () => {
    const scheduling = deferred();
    os.schedule.mockImplementationOnce(() => scheduling.promise);
    const scheduler = createReminderScheduler(words);
    const old = scheduler.set('plan-A', 'morning');
    await vi.waitFor(() => expect(os.schedule).toHaveBeenCalledOnce());
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    const latest = scheduler.set('plan-A', 'night');
    scheduling.resolve();
    await Promise.all([old, latest]);
    expect(os.cancel).toHaveBeenCalledExactlyOnceWith('medicine-reminder:plan-A');
    expect(os.schedule).toHaveBeenCalledTimes(2);
    expect(os.cancel.mock.invocationCallOrder[0]).toBeLessThan(os.schedule.mock.invocationCallOrder[1]);
    expect(os.schedule.mock.calls[1][0].content.data.slot).toBe('night');
  });

  it('does not invoke push registration when permission finishes after invalidation', async () => {
    const waiting = deferred();
    os.request.mockImplementationOnce(async () => { await waiting.promise; return { granted: true }; });
    const onGranted = vi.fn();
    const pending = createReminderScheduler(words, onGranted).request();
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    waiting.resolve();
    expect(await pending).toBe(false);
    expect(onGranted).not.toHaveBeenCalled();
  });
});
