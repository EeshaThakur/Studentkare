import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { MedicineRemindersViewModel } from '../MedicineRemindersViewModel';
import type { MedicinePlan, NotificationPermission, ReminderScheduler, ReminderSlot } from '../MedicineRemindersViewModel';

type Requester = typeof import('@/data/services/http').apiRequest;
const plan: MedicinePlan = { id: 'med_1', name: 'Iron', dosage: '1 tablet', frequency: 'daily' };

beforeEach(() => { invalidateSessionScope(); setSessionAccount('synthetic-student'); });
afterEach(() => invalidateSessionScope());

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

/** A fake phone: an in-memory schedule and a permission answer. */
function phone(permission: NotificationPermission, allowOnAsk = true, initial: Record<string, ReminderSlot> = {}) {
  const store: Record<string, ReminderSlot> = { ...initial };
  const scheduler = {
    scheduled: vi.fn(async () => ({ ...store })),
    permission: vi.fn(async () => permission),
    request: vi.fn(async () => allowOnAsk),
    set: vi.fn(async (id: string, slot: ReminderSlot) => { store[id] = slot; }),
    clear: vi.fn(async (id: string) => { delete store[id]; }),
  } satisfies ReminderScheduler;
  return { scheduler, store };
}

const api = (plans: MedicinePlan[] = [plan]) => vi.fn(async () => ({ plans })) as unknown as Requester;

describe('MedicineRemindersViewModel', () => {
  it('does not read or clear B reminders when a disposed A load completes', async () => {
    const loading = deferred<{ plans: MedicinePlan[] }>();
    const { scheduler, store } = phone('granted', true, { planB: 'night' });
    const request = vi.fn(() => loading.promise) as unknown as Requester;
    const vm = new MedicineRemindersViewModel(scheduler, request);
    const old = vm.load();
    vm.dispose(); invalidateSessionScope(); setSessionAccount('synthetic-B');
    loading.resolve({ plans: [plan] });
    await old;
    expect(scheduler.scheduled).not.toHaveBeenCalled();
    expect(scheduler.clear).not.toHaveBeenCalled();
    expect(store).toEqual({ planB: 'night' });
    expect(vm.plans).toBeNull();
  });

  it('does not schedule after delayed permission or resume an old VM in another login', async () => {
    const permission = deferred<NotificationPermission>();
    const { scheduler } = phone('granted');
    scheduler.permission.mockImplementationOnce(() => permission.promise);
    const vm = new MedicineRemindersViewModel(scheduler, api());
    const old = vm.setReminder('med_1', 'morning');
    vm.dispose(); invalidateSessionScope(); setSessionAccount('synthetic-B');
    permission.resolve('granted');
    await old;
    await vm.load();
    await vm.setReminder('med_1', 'morning');
    expect(scheduler.set).not.toHaveBeenCalled();
    expect(scheduler.scheduled).not.toHaveBeenCalled();
    expect(vm.plans).toBeNull();
  });

  it('asks for notification permission only when a reminder is turned on', async () => {
    const { scheduler, store } = phone('undetermined');
    const vm = new MedicineRemindersViewModel(scheduler, api());
    await vm.load();
    expect(scheduler.request).not.toHaveBeenCalled();
    await vm.setReminder('med_1', 'morning');
    expect(scheduler.request).toHaveBeenCalledTimes(1);
    expect(store).toEqual({ med_1: 'morning' });
    expect(vm.reminders).toEqual({ med_1: 'morning' });
  });

  it('schedules nothing and says so when permission is refused', async () => {
    const { scheduler, store } = phone('undetermined', false);
    const vm = new MedicineRemindersViewModel(scheduler, api());
    await vm.load();
    await vm.setReminder('med_1', 'night');
    expect(scheduler.set).not.toHaveBeenCalled();
    expect(store).toEqual({});
    expect(vm.reminders).toEqual({});
    expect(vm.permissionDenied).toBe(true);
  });

  it('does not re-prompt once the OS has said no for good', async () => {
    const { scheduler } = phone('denied');
    const vm = new MedicineRemindersViewModel(scheduler, api());
    await vm.load();
    await vm.setReminder('med_1', 'evening');
    expect(scheduler.request).not.toHaveBeenCalled();
    expect(vm.permissionDenied).toBe(true);
  });

  it('never shows the OS prompt again after the student refused it', async () => {
    // Android 13+ keeps reporting "can ask again" after the first refusal.
    const { scheduler, store } = phone('undetermined', false);
    const vm = new MedicineRemindersViewModel(scheduler, api([plan, { ...plan, id: 'med_2' }]));
    await vm.load();
    await vm.setReminder('med_1', 'morning');
    await vm.setReminder('med_2', 'night');
    await vm.setReminder('med_1', 'evening');
    expect(scheduler.request).toHaveBeenCalledTimes(1);
    expect(scheduler.set).not.toHaveBeenCalled();
    expect(store).toEqual({});
    expect(vm.permissionDenied).toBe(true);
  });

  it('never shows the OS prompt on load, whatever the permission state', async () => {
    for (const state of ['undetermined', 'denied', 'granted'] as const) {
      const { scheduler } = phone(state);
      const vm = new MedicineRemindersViewModel(scheduler, api());
      await vm.load();
      expect(scheduler.request).not.toHaveBeenCalled();
    }
  });

  it('shows what the phone has scheduled, even when scheduling fails', async () => {
    const { scheduler } = phone('granted');
    scheduler.set.mockRejectedValueOnce(new Error('os refused'));
    const vm = new MedicineRemindersViewModel(scheduler, api());
    await vm.load();
    await vm.setReminder('med_1', 'afternoon');
    expect(vm.failed).toBe(true);
    expect(vm.reminders).toEqual({});
  });

  it('turns a reminder off', async () => {
    const { scheduler, store } = phone('granted', true, { med_1: 'morning' });
    const vm = new MedicineRemindersViewModel(scheduler, api());
    await vm.load();
    expect(vm.reminders).toEqual({ med_1: 'morning' });
    await vm.setReminder('med_1', null);
    expect(store).toEqual({});
    expect(vm.reminders).toEqual({});
  });

  it('drops reminders for medicines that are no longer active', async () => {
    const { scheduler, store } = phone('granted', true, { med_1: 'morning', med_old: 'night' });
    const vm = new MedicineRemindersViewModel(scheduler, api());
    await vm.load();
    expect(store).toEqual({ med_1: 'morning' });
    expect(vm.reminders).toEqual({ med_1: 'morning' });
  });

  it('shows an error, not an empty list, when medicines fail to load', async () => {
    const { scheduler } = phone('granted');
    const request = vi.fn(async () => { throw new Error('offline'); }) as unknown as Requester;
    const vm = new MedicineRemindersViewModel(scheduler, request);
    await vm.load();
    expect(vm.loadFailed).toBe(true);
    expect(vm.plans).toBeNull();
  });
});
