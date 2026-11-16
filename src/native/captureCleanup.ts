import * as FileSystem from 'expo-file-system';
import type { CapturedPhoto } from '@/features/vault/viewmodel/RecordCaptureViewModel';

/** Expo Camera writes unique JPEGs in this app's cache/Camera directory on iOS and Android. */
export async function removeCapturedPhoto(photo: CapturedPhoto): Promise<void> {
  const cache = FileSystem.cacheDirectory;
  if (!cache) throw new Error('Camera cache is unavailable.');
  const directory = `${cache}Camera/`;
  const filename = photo.uri.startsWith(directory) ? photo.uri.slice(directory.length) : '';
  // Never delete an original from a picker, a directory, or an escaped/encoded path.
  if (!/^[A-Za-z0-9_-]+\.jpg$/i.test(filename)) throw new Error('Photo is outside the camera cache.');
  await FileSystem.deleteAsync(photo.uri, { idempotent: true });
}
