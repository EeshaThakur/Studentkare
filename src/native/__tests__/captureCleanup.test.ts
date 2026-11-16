import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ cacheDirectory: 'file:///app-cache/', deleteAsync: vi.fn() }));
vi.mock('expo-file-system', () => fs);
import { removeCapturedPhoto } from '../captureCleanup';

beforeEach(() => { fs.cacheDirectory = 'file:///app-cache/'; fs.deleteAsync.mockReset().mockResolvedValue(undefined); });
const photo = (uri: string) => ({ uri, width: 1200, height: 1600 });

describe('camera cache cleanup boundary', () => {
  it('deletes only the exact camera JPEG receipt, idempotently', async () => {
    await removeCapturedPhoto(photo('file:///app-cache/Camera/a1-b2.jpg'));
    expect(fs.deleteAsync).toHaveBeenCalledExactlyOnceWith('file:///app-cache/Camera/a1-b2.jpg', { idempotent: true });
  });

  it.each([
    'content://gallery/photo.jpg', 'file:///photos/original.jpg', 'file:///app-cache/Camera/',
    'file:///app-cache/Camera/../original.jpg', 'file:///app-cache/Camera/%2e%2e%2foriginal.jpg',
    'file:///app-cache/Camera/nested/photo.jpg', 'file:///app-cache/Camera/photo.jpg?other=1',
    'file:///app-cache/Camera/photo.jpg/child', 'file:///other-app/Camera/photo.jpg',
  ])('refuses originals, directories and escaped paths: %s', async uri => {
    await expect(removeCapturedPhoto(photo(uri))).rejects.toThrow('outside the camera cache');
    expect(fs.deleteAsync).not.toHaveBeenCalled();
  });

  it('propagates deletion failure for the screen’s retry state', async () => {
    fs.deleteAsync.mockRejectedValueOnce(new Error('Synthetic filesystem failure'));
    await expect(removeCapturedPhoto(photo('file:///app-cache/Camera/a.jpg'))).rejects.toThrow('Synthetic filesystem failure');
  });
});
