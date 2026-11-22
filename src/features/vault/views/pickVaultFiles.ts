import type { PickedVaultFile } from '../viewmodel/VaultImportViewModel';

/**
 * The Expo app has no document picker installed, so several files cannot be chosen
 * there yet: it keeps the camera capture for one record at a time. The web build is
 * pickVaultFiles.web.ts.
 */
export const canPickVaultFiles = false;

export function pickVaultFiles(): Promise<PickedVaultFile[]> {
  return Promise.resolve([]);
}
