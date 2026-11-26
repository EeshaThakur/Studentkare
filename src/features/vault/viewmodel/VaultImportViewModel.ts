import { makeAutoObservable, runInAction } from 'mobx';
import { ApiError, apiRequest } from '@/data/services/http';
import type { ViewModel } from '@/core/store/ViewModel';
import { captureSessionScope, isCurrentSessionScope } from '@/core/session/sessionScope';
import { RECORD_CATEGORIES } from './RecordCaptureViewModel';
import type { RecordCategory } from './RecordCaptureViewModel';

/**
 * Bring in many records at once (plan tier1-record-import-2026-11-16, parts A and B).
 *
 * Each file goes on its own through POST /health/documents, so every file still gets the
 * type check from its bytes, the virus scan, the duplicate check and the audit entry.
 * Fail closed: a file counts as added only when the server said so. One refused file never
 * stops the others, and nothing is retried silently. No file name or title is logged.
 */

/** Limits shown to the student before anything is sent; the server enforces them again. */
export const IMPORT_MAX_FILES = 20;
export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;
/** How many files are in flight at once, so twenty phone photos do not hold twenty connections. */
export const IMPORT_PARALLEL = 2;
const TITLE_MAX = 160;

/** The folder the student picked, or AUTO: "Choose for me". */
export type ImportFolder = RecordCategory | 'AUTO';
export const IMPORT_FOLDERS: readonly ImportFolder[] = ['AUTO', ...RECORD_CATEGORIES];

/** A file the student chose, held on the device until it is sent. */
export interface PickedVaultFile {
  name: string;
  size: number;
  /** The type the device reports; a hint only. The server decides from the bytes. */
  type: string;
  /** Adds the file as `file` to a multipart body. */
  append: (form: FormData) => void;
}

export type ImportState = 'waiting' | 'sending' | 'added' | 'duplicate' | 'refused' | 'unconfirmed';
/** Why a file was refused: a code the screen turns into words, never the server's free text. */
export type ImportRefusal = 'tooLarge' | 'type' | 'title' | 'virus' | 'failed';

export interface ImportItem {
  key: string;
  file: PickedVaultFile;
  title: string;
  state: ImportState;
  refusal: ImportRefusal | null;
  /** The folder the record ended up in, from the server's answer. */
  category: string;
  /** True when the system chose the folder and the student has not confirmed it yet. */
  filedForYou: boolean;
}

interface UploadAnswer {
  id: string;
  duplicate?: boolean;
  category?: string;
  filedForYou?: boolean;
}

const ACCEPTED_TYPES = new Set([
  'application/pdf', 'image/png', 'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const ACCEPTED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.docx'];

/** The record's title to start with: the file name without its extension. */
export const titleFromFileName = (name: string): string => {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ').trim();
  return (base || name).slice(0, TITLE_MAX);
};

const looksAccepted = (file: PickedVaultFile): boolean => {
  const lower = file.name.toLowerCase();
  return ACCEPTED_TYPES.has(file.type) || ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
};

const refusalOf = (error: unknown): ImportRefusal | null => {
  if (!(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500) return null;
  if (error.status === 413) return 'tooLarge';
  if (error.status === 422) return 'type';
  if (error.status === 400) return 'virus';
  return 'failed';
};

export class VaultImportViewModel implements ViewModel {
  items: ImportItem[] = [];
  folder: ImportFolder = 'AUTO';
  running = false;
  /** How many chosen files were left out because the batch was already full. */
  overLimit = 0;
  private nextKey = 0;
  private disposed = false;
  private owner = captureSessionScope();

  constructor(private readonly request: typeof apiRequest = apiRequest) {
    makeAutoObservable<VaultImportViewModel, 'request' | 'nextKey' | 'disposed' | 'owner'>(
      this, { request: false, nextKey: false, disposed: false, owner: false }, { autoBind: true });
  }

  private active(): boolean {
    return !this.disposed && isCurrentSessionScope(this.owner);
  }

  get count(): Record<ImportState, number> {
    const out: Record<ImportState, number> = { waiting: 0, sending: 0, added: 0, duplicate: 0, refused: 0, unconfirmed: 0 };
    for (const item of this.items) out[item.state] += 1;
    return out;
  }

  /** Something is still to be sent, and every waiting file has a title. */
  get canStart(): boolean {
    const waiting = this.items.filter((item) => item.state === 'waiting');
    return !this.running && waiting.length > 0 && waiting.every((item) => item.title.trim() !== '');
  }

  /** No chosen file is still waiting or sending. */
  get finished(): boolean {
    return this.items.length > 0 && !this.running && this.count.waiting === 0 && this.count.sending === 0;
  }

  setFolder(folder: ImportFolder): void {
    if (!this.running) this.folder = folder;
  }

  /** Adds chosen files up to the batch limit. Too large or the wrong kind is refused here, unsent. */
  addFiles(files: readonly PickedVaultFile[]): void {
    if (this.running) return;
    const room = IMPORT_MAX_FILES - this.items.length;
    this.overLimit = Math.max(0, files.length - room);
    for (const file of files.slice(0, Math.max(0, room))) {
      const refusal: ImportRefusal | null = file.size > IMPORT_MAX_BYTES ? 'tooLarge' : looksAccepted(file) ? null : 'type';
      this.nextKey += 1;
      this.items.push({
        key: `file-${this.nextKey}`, file, title: titleFromFileName(file.name),
        state: refusal ? 'refused' : 'waiting', refusal, category: '', filedForYou: false,
      });
    }
  }

  setTitle(key: string, title: string): void {
    const item = this.items.find((entry) => entry.key === key);
    if (item && item.state === 'waiting') item.title = title.slice(0, TITLE_MAX);
  }

  remove(key: string): void {
    const item = this.items.find((entry) => entry.key === key);
    if (item && item.state !== 'sending') this.items = this.items.filter((entry) => entry.key !== key);
  }

  /** Sends the waiting files. Returns whether the current account's vault should reload. */
  async start(): Promise<boolean> {
    if (!this.canStart) return false;
    // The batch belongs to whoever is signed in when it starts (the sheet may have been mounted
    // before sign-in finished, or remounted in development). A sign-out afterwards stops it.
    this.owner = captureSessionScope();
    this.disposed = false;
    if (!this.active()) return false;
    this.running = true;
    const folder = this.folder;
    const queue = this.items.filter((item) => item.state === 'waiting').map((item) => item.key);
    const worker = async (): Promise<void> => {
      for (;;) {
        const key = queue.shift();
        if (key === undefined || !this.active()) return;
        await this.send(key, folder);
      }
    };
    await Promise.all(Array.from({ length: Math.min(IMPORT_PARALLEL, queue.length) }, worker));
    if (!this.active()) return false;
    runInAction(() => { this.running = false; });
    const { added, duplicate, unconfirmed } = this.count;
    return added + duplicate + unconfirmed > 0;
  }

  private async send(key: string, folder: ImportFolder): Promise<void> {
    const item = this.items.find((entry) => entry.key === key);
    if (!item) return;
    const title = item.title.trim();
    if (!title) { runInAction(() => { item.state = 'refused'; item.refusal = 'title'; }); return; }
    runInAction(() => { item.state = 'sending'; });
    try {
      const form = new FormData();
      form.append('title', title);
      form.append('category', folder);
      item.file.append(form);
      const answer = await this.request<UploadAnswer>('/health/documents', { method: 'POST', body: form });
      if (!answer || typeof answer.id !== 'string' || answer.id === '') throw new ApiError('', 502);
      if (!this.active()) return;
      runInAction(() => {
        item.state = answer.duplicate === true ? 'duplicate' : 'added';
        item.category = typeof answer.category === 'string' ? answer.category : '';
        item.filedForYou = answer.filedForYou === true;
      });
    } catch (error) {
      if (!this.active()) return;
      runInAction(() => {
        item.refusal = refusalOf(error);
        item.state = item.refusal ? 'refused' : 'unconfirmed';
      });
    }
  }

  /** Clears the list for another batch. */
  reset(): void {
    if (this.running) return;
    this.items = [];
    this.overLimit = 0;
  }

  dispose(): void {
    this.disposed = true;
  }
}
