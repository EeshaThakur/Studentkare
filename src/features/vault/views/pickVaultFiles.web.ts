import type { PickedVaultFile } from '../viewmodel/VaultImportViewModel';

/** What the picker offers; the server checks each file's bytes again. */
export const VAULT_ACCEPT = 'application/pdf,image/png,image/jpeg,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const canPickVaultFiles = true;

/**
 * Opens the browser's file picker for several records at once. Nothing is read or
 * sent here: each file is held until the view-model uploads it. Resolves an empty
 * list when nothing was chosen.
 */
export function pickVaultFiles(): Promise<PickedVaultFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = VAULT_ACCEPT;
    input.onchange = () => {
      resolve(Array.from(input.files ?? []).map((file) => ({
        name: file.name, size: file.size, type: file.type, append: (form: FormData) => form.append('file', file),
      })));
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}
