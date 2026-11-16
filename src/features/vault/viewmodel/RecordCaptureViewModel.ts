import { makeAutoObservable, runInAction } from 'mobx';
import { ApiError } from '@/data/services/http';
import type { ViewModel } from '@/core/store/ViewModel';
import { captureSessionScope, isCurrentSessionScope } from '@/core/session/sessionScope';

/** The categories POST /api/health/documents accepts; anything else is a 422. */
export const RECORD_CATEGORIES = ['PRESCRIPTION', 'LAB', 'VACCINE', 'DISCHARGE_SUMMARY', 'CAMP_REPORT', 'OTHER'] as const;
export type RecordCategory = (typeof RECORD_CATEGORIES)[number];

/** A photo the camera wrote to the app's own storage. */
export interface CapturedPhoto {
  uri: string;
  width: number;
  height: number;
}

export interface RecordDraft {
  title: string;
  category: RecordCategory;
  photo: CapturedPhoto;
}

/** Sends one record to the server. The platform builds the multipart body. */
export type RecordUploader = (draft: RecordDraft) => Promise<void>;
export type CaptureCleanup = (photo: CapturedPhoto) => Promise<void>;

export type CaptureProblem = 'title' | 'category' | 'tooLarge' | 'failed';

/**
 * Photograph a document and add it to the student's records.
 *
 * Fail closed: the record counts as saved only when the server accepted it.
 * A failed upload keeps the photo and the answers so the student can retry,
 * and nothing is kept anywhere but the server once it is saved.
 */
export class RecordCaptureViewModel implements ViewModel {
  photo: CapturedPhoto | null = null;
  title = '';
  category: RecordCategory | null = null;
  saving = false;
  saved = false;
  problem: CaptureProblem | null = null;
  capturing = false;
  cameraFailed = false;
  private disposed = false;
  private generation = 0;
  private owner = captureSessionScope();
  private uploadingPhoto: CapturedPhoto | null = null;
  private pendingCleanup = new Map<string, CapturedPhoto>();
  private failedCleanup = new Set<string>();
  private cleanupRuns = new Map<string, Promise<void>>();

  constructor(private readonly upload: RecordUploader, private readonly removePhoto: CaptureCleanup) {
    makeAutoObservable<RecordCaptureViewModel, 'upload' | 'removePhoto' | 'disposed' | 'generation' | 'owner' | 'uploadingPhoto' | 'cleanupRuns'>(
      this, { upload: false, removePhoto: false, disposed: false, generation: false, owner: false, uploadingPhoto: false, cleanupRuns: false }, { autoBind: true },
    );
  }

  get cleanupProblem(): boolean { return this.failedCleanup.size > 0; }

  /** Development remounts get a fresh lifetime; they cannot revive earlier camera/save replies. */
  activate(): void {
    this.generation += 1;
    this.owner = captureSessionScope();
    this.disposed = false;
  }

  private active(generation = this.generation): boolean {
    return !this.disposed && generation === this.generation && isCurrentSessionScope(this.owner);
  }

  private release(photo: CapturedPhoto | null): void {
    // An upload may still be reading the file. Its completion releases it instead.
    if (!photo || this.uploadingPhoto?.uri === photo.uri) return;
    this.pendingCleanup.set(photo.uri, photo);
    void this.cleanupOne(photo);
  }

  private cleanupOne(photo: CapturedPhoto): Promise<void> {
    const existing = this.cleanupRuns.get(photo.uri);
    if (existing) return existing;
    const run = this.removePhoto(photo).then(() => {
      runInAction(() => { this.pendingCleanup.delete(photo.uri); this.failedCleanup.delete(photo.uri); });
    }).catch(() => {
      runInAction(() => { this.failedCleanup.add(photo.uri); });
    }).finally(() => { this.cleanupRuns.delete(photo.uri); });
    this.cleanupRuns.set(photo.uri, run);
    return run;
  }

  async retryCleanup(): Promise<void> {
    await Promise.all([...this.pendingCleanup.values()].map(photo => this.cleanupOne(photo)));
  }

  async capture(take: () => Promise<CapturedPhoto | undefined>): Promise<void> {
    if (!this.active() || this.capturing || this.saving) return;
    const generation = this.generation;
    this.capturing = true;
    this.cameraFailed = false;
    try {
      const photo = await take();
      if (!this.active(generation)) { if (photo) this.release(photo); return; }
      runInAction(() => { if (photo) this.setPhoto(photo); else this.cameraFailed = true; });
    } catch {
      if (this.active(generation)) runInAction(() => { this.cameraFailed = true; });
    } finally {
      if (this.active(generation)) runInAction(() => { this.capturing = false; });
    }
  }

  setPhoto(photo: CapturedPhoto): void {
    if (!this.active() || this.saving) { this.release(photo); return; }
    if (this.photo?.uri !== photo.uri) this.release(this.photo);
    this.photo = photo;
    this.saved = false;
    this.problem = null;
  }

  setTitle(title: string): void {
    if (!this.active() || this.saving) return;
    this.title = title;
    if (this.problem === 'title') this.problem = null;
  }

  setCategory(category: RecordCategory): void {
    if (!this.active() || this.saving) return;
    this.category = category;
    if (this.problem === 'category') this.problem = null;
  }

  retake(): void {
    if (!this.active() || this.saving) return;
    this.generation += 1;
    this.release(this.photo);
    this.photo = null;
    this.problem = null;
    this.capturing = false;
    this.cameraFailed = false;
  }

  /** Clears everything for the next document. */
  reset(): void {
    if (!this.active() || this.saving) return;
    this.generation += 1;
    this.release(this.photo);
    this.photo = null;
    this.title = '';
    this.category = null;
    this.saving = false;
    this.saved = false;
    this.problem = null;
    this.capturing = false;
    this.cameraFailed = false;
  }

  async save(): Promise<void> {
    if (!this.active() || this.saving || !this.photo) return;
    const generation = this.generation;
    const photo = this.photo;
    const title = this.title.trim();
    if (!title) {
      this.problem = 'title';
      return;
    }
    if (!this.category) {
      this.problem = 'category';
      return;
    }
    this.saving = true;
    this.problem = null;
    this.uploadingPhoto = photo;
    let accepted = false;
    try {
      await this.upload({ title: title.slice(0, 160), category: this.category, photo });
      accepted = true;
      if (!this.active(generation)) return;
      runInAction(() => {
        this.saving = false;
        this.saved = true;
        this.photo = null;
      });
    } catch (error) {
      if (!this.active(generation)) return;
      runInAction(() => {
        this.saving = false;
        this.problem = error instanceof ApiError && error.status === 413 ? 'tooLarge' : 'failed';
      });
    } finally {
      if (this.uploadingPhoto === photo) this.uploadingPhoto = null;
      if (accepted || !this.active(generation)) runInAction(() => { this.release(photo); });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.release(this.photo);
    this.photo = null;
    this.title = '';
    this.category = null;
    this.saving = false;
    this.saved = false;
    this.capturing = false;
    this.cameraFailed = false;
    this.problem = null;
  }
}
