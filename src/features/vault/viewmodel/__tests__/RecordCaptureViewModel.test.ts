import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { ApiError } from '@/data/services/http';
import { RecordCaptureViewModel } from '../RecordCaptureViewModel';
import type { RecordDraft } from '../RecordCaptureViewModel';

const photo = { uri: 'file:///cache/Camera/abc.jpg', width: 1200, height: 1600 };

beforeEach(() => { invalidateSessionScope(); setSessionAccount('synthetic-A'); });
afterEach(() => invalidateSessionScope());

function ready(upload: (draft: RecordDraft) => Promise<void>, cleanup = vi.fn(async () => undefined)) {
  const vm = new RecordCaptureViewModel(upload, cleanup);
  vm.setPhoto(photo);
  vm.setTitle('  Blood test, March  ');
  vm.setCategory('LAB');
  return vm;
}

describe('RecordCaptureViewModel', () => {
  it('sends the photo with a trimmed title and a server-accepted category', async () => {
    const upload = vi.fn(async () => undefined);
    const vm = ready(upload);
    await vm.save();
    expect(upload).toHaveBeenCalledWith({ title: 'Blood test, March', category: 'LAB', photo });
    expect(vm.saved).toBe(true);
    expect(vm.photo).toBeNull();
  });

  it('does not send without a name or a category', async () => {
    const upload = vi.fn(async () => undefined);
    const vm = new RecordCaptureViewModel(upload, vi.fn(async () => undefined));
    vm.setPhoto(photo);
    await vm.save();
    expect(vm.problem).toBe('title');
    vm.setTitle('Prescription');
    await vm.save();
    expect(vm.problem).toBe('category');
    expect(upload).not.toHaveBeenCalled();
    expect(vm.saved).toBe(false);
  });

  it('never says saved when the upload fails, and keeps the photo to retry', async () => {
    const vm = ready(async () => {
      throw new ApiError('Cannot connect', 0);
    });
    await vm.save();
    expect(vm.saved).toBe(false);
    expect(vm.problem).toBe('failed');
    expect(vm.photo).toEqual(photo);
    expect(vm.title).toBe('  Blood test, March  ');
  });

  it('tells the student a photo is too large when the server says so', async () => {
    const vm = ready(async () => {
      throw new ApiError('Files must be 10 MB or smaller.', 413);
    });
    await vm.save();
    expect(vm.problem).toBe('tooLarge');
    expect(vm.saved).toBe(false);
  });

  it('ignores a second save while one is in flight', async () => {
    let finish: () => void = () => undefined;
    const upload = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const vm = ready(upload);
    const first = vm.save();
    await vm.save();
    finish();
    await first;
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('deletes a saved temporary capture and a discarded retake', async () => {
    const cleanup = vi.fn(async () => undefined);
    const vm = ready(async () => undefined, cleanup);
    await vm.save();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledExactlyOnceWith(photo));
    vm.reset(); vm.setPhoto({ ...photo, uri: 'file:///cache/Camera/retake.jpg' }); vm.retake();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(2));
  });

  it('retains a failed upload for retry and cleans it only on success', async () => {
    const cleanup = vi.fn(async () => undefined);
    const upload = vi.fn().mockRejectedValueOnce(new Error('Synthetic failure')).mockResolvedValue(undefined);
    const vm = ready(upload, cleanup);
    await vm.save();
    expect(cleanup).not.toHaveBeenCalled();
    expect(vm.photo).toEqual(photo);
    await vm.save();
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(photo);
  });

  it('blocks retake, reset and edits while the active upload reads its file', async () => {
    let finish: () => void = () => undefined;
    const upload = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const cleanup = vi.fn(async () => undefined);
    const vm = ready(upload, cleanup);
    const saving = vm.save();
    vm.retake(); vm.reset(); vm.setTitle('Changed'); vm.setCategory('OTHER');
    expect(vm.photo).toEqual(photo);
    expect(vm.title).toBe('  Blood test, March  ');
    expect(vm.category).toBe('LAB');
    expect(cleanup).not.toHaveBeenCalled();
    finish(); await saving;
    expect(vm.saved).toBe(true);
  });

  it.each([true, false])('retires an old save without changing a new draft (success=%s)', async success => {
    let finish: () => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const upload = () => new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
    const cleanup = vi.fn(async () => undefined);
    const vm = ready(upload, cleanup);
    const saving = vm.save();
    vm.dispose();
    expect(cleanup).not.toHaveBeenCalled();
    vm.activate();
    const nextPhoto = { ...photo, uri: 'file:///cache/Camera/new.jpg' };
    vm.setPhoto(nextPhoto); vm.setTitle('New report'); vm.setCategory('OTHER');
    if (success) finish(); else fail(new Error('Synthetic old failure'));
    await saving;
    expect(vm.photo).toEqual(nextPhoto);
    expect(vm.title).toBe('New report');
    expect(vm.saved).toBe(false);
    expect(vm.problem).toBeNull();
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(photo);
  });

  it('cleans a camera reply that arrives after disposal and a new mount', async () => {
    let finish: (value: typeof photo) => void = () => undefined;
    const cleanup = vi.fn(async () => undefined);
    const vm = new RecordCaptureViewModel(async () => undefined, cleanup);
    const taking = vm.capture(() => new Promise(resolve => { finish = resolve; }));
    vm.dispose(); vm.activate();
    const newer = { ...photo, uri: 'file:///cache/Camera/newer.jpg' };
    vm.setPhoto(newer);
    finish(photo); await taking;
    expect(vm.photo).toEqual(newer);
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(photo);
    expect(vm.cameraFailed).toBe(false);
  });

  it('denies anonymous/retired saves and deletes abandoned preview files', async () => {
    const upload = vi.fn(async () => undefined);
    const cleanup = vi.fn(async () => undefined);
    const vm = ready(upload, cleanup);
    invalidateSessionScope(); setSessionAccount('synthetic-B');
    await vm.save();
    expect(upload).not.toHaveBeenCalled();
    vm.dispose();
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(photo);
    const anonymous = new RecordCaptureViewModel(upload, cleanup);
    invalidateSessionScope(); anonymous.activate(); anonymous.setPhoto(photo);
    await anonymous.save();
    expect(upload).not.toHaveBeenCalled();
  });

  it('reports cleanup failure and retries the owned receipt without losing saved status', async () => {
    const cleanup = vi.fn().mockRejectedValueOnce(new Error('Synthetic deletion failure')).mockResolvedValue(undefined);
    const vm = ready(async () => undefined, cleanup);
    await vm.save();
    await vi.waitFor(() => expect(vm.cleanupProblem).toBe(true));
    expect(vm.saved).toBe(true);
    await vm.retryCleanup();
    expect(vm.cleanupProblem).toBe(false);
    expect(cleanup).toHaveBeenCalledTimes(2);
  });
});
