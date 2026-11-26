import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { ApiError } from '@/data/services/http';
import { IMPORT_MAX_BYTES, IMPORT_MAX_FILES, IMPORT_PARALLEL, VaultImportViewModel, titleFromFileName } from '../VaultImportViewModel';
import type { PickedVaultFile } from '../VaultImportViewModel';

const file = (name: string, size = 1000, type = 'application/pdf'): PickedVaultFile => ({ name, size, type, append: (form) => form.append('file', name) });
type Request = ConstructorParameters<typeof VaultImportViewModel>[0];
const answering = (answer: (form: FormData) => Promise<unknown>) => vi.fn((_path: string, options?: RequestInit) => answer(options?.body as FormData)) as unknown as Request & ReturnType<typeof vi.fn>;

beforeEach(() => { invalidateSessionScope(); setSessionAccount('synthetic-A'); });

describe('adding several records at once', () => {
  it('names each record from its file name, without the extension', () => {
    expect(titleFromFileName('blood_test_march.pdf')).toBe('blood test march');
    expect(titleFromFileName('Prescription.DOCX')).toBe('Prescription');
    expect(titleFromFileName('.pdf')).toBe('.pdf');
  });

  it('starts on "Choose for me" and sends that as the folder for every file', async () => {
    const request = answering(async () => ({ id: 'doc-1', duplicate: false, category: 'LAB', filedForYou: true }));
    const vm = new VaultImportViewModel(request);
    expect(vm.folder).toBe('AUTO');
    vm.addFiles([file('cbc.pdf'), file('rx.jpg', 500, 'image/jpeg')]);
    await vm.start();
    expect(request).toHaveBeenCalledTimes(2);
    for (const call of request.mock.calls) {
      expect(call[0]).toBe('/health/documents');
      expect((call[1]?.body as FormData).get('category')).toBe('AUTO');
    }
    expect(vm.items.map((item) => [item.state, item.category, item.filedForYou])).toEqual([['added', 'LAB', true], ['added', 'LAB', true]]);
    expect(vm.finished).toBe(true);
  });

  it('sends the folder the student picked, and their own title', async () => {
    const request = answering(async () => ({ id: 'doc-1', category: 'VACCINE', filedForYou: false }));
    const vm = new VaultImportViewModel(request);
    vm.setFolder('VACCINE');
    vm.addFiles([file('scan001.png', 10, 'image/png')]);
    vm.setTitle(vm.items[0].key, '  Hepatitis B, dose 2 ');
    await vm.start();
    const body = request.mock.calls[0][1]?.body as FormData;
    expect(body.get('category')).toBe('VACCINE');
    expect(body.get('title')).toBe('Hepatitis B, dose 2');
    expect(vm.items[0].filedForYou).toBe(false);
  });

  it(`holds ${IMPORT_MAX_FILES} files and says how many were left out`, () => {
    const vm = new VaultImportViewModel(answering(async () => ({ id: 'x' })));
    vm.addFiles(Array.from({ length: IMPORT_MAX_FILES + 3 }, (_, i) => file(`f${i}.pdf`)));
    expect(vm.items).toHaveLength(IMPORT_MAX_FILES);
    expect(vm.overLimit).toBe(3);
  });

  it('refuses a file that is too large or the wrong kind without sending it', async () => {
    const request = answering(async () => ({ id: 'doc-1' }));
    const vm = new VaultImportViewModel(request);
    vm.addFiles([file('big.pdf', IMPORT_MAX_BYTES + 1), file('movie.mp4', 100, 'video/mp4'), file('old.doc', 100, 'application/msword'), file('ok.docx', 100, '')]);
    expect(vm.items.map((item) => [item.state, item.refusal])).toEqual([['refused', 'tooLarge'], ['refused', 'type'], ['refused', 'type'], ['waiting', null]]);
    await vm.start();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps going when one file is refused, and reports each result on its own', async () => {
    const outcomes: Record<string, () => Promise<unknown>> = {
      'a': async () => ({ id: '1', category: 'LAB' }),
      'b': async () => { throw new ApiError('Upload a valid PDF, PNG, JPEG, or Word (.docx) file.', 422); },
      'c': async () => ({ id: '3', duplicate: true, category: 'OTHER' }),
      'd': async () => { throw new ApiError('Security Error', 400); },
      'e': async () => { throw new ApiError('Cannot connect', 0); },
      'f': async () => { throw new ApiError('Security scanner is currently offline.', 500); },
      'g': async () => ({ nothing: true }),
    };
    const request = answering((form) => outcomes[String(form.get('title'))]());
    const vm = new VaultImportViewModel(request);
    vm.addFiles(Object.keys(outcomes).map((name) => file(`${name}.pdf`)));
    expect(await vm.start()).toBe(true);
    expect(vm.items.map((item) => [item.state, item.refusal])).toEqual([
      ['added', null], ['refused', 'type'], ['duplicate', null], ['refused', 'virus'],
      ['unconfirmed', null], ['unconfirmed', null], ['unconfirmed', null],
    ]);
    expect(vm.count).toEqual({ waiting: 0, sending: 0, added: 1, duplicate: 1, refused: 2, unconfirmed: 3 });
    expect(request).toHaveBeenCalledTimes(7);   // nothing is retried
    // The server's free text is never kept: a refusal is a code the screen words itself.
    expect(JSON.stringify(vm.items.map(({ file: _file, ...rest }) => rest))).not.toMatch(/Security|Cannot connect|Upload a valid/);
  });

  it(`never has more than ${IMPORT_PARALLEL} files in flight`, async () => {
    let flying = 0;
    let most = 0;
    const request = answering(async () => {
      flying += 1; most = Math.max(most, flying);
      await new Promise((resolve) => setTimeout(resolve, 5));
      flying -= 1;
      return { id: 'doc' };
    });
    const vm = new VaultImportViewModel(request);
    vm.addFiles(Array.from({ length: 7 }, (_, i) => file(`f${i}.pdf`)));
    await vm.start();
    expect(most).toBe(IMPORT_PARALLEL);
    expect(vm.count.added).toBe(7);
  });

  it('will not start while a waiting file has no name, and locks the folder and list while sending', async () => {
    let release: (value: unknown) => void = () => undefined;
    const request = answering(() => new Promise((resolve) => { release = resolve; }));
    const vm = new VaultImportViewModel(request);
    vm.addFiles([file('a.pdf')]);
    vm.setTitle(vm.items[0].key, '   ');
    expect(vm.canStart).toBe(false);
    vm.setTitle(vm.items[0].key, 'A');
    const run = vm.start();
    expect(vm.running).toBe(true);
    vm.setFolder('LAB');
    vm.addFiles([file('late.pdf')]);
    vm.remove(vm.items[0].key);
    expect([vm.folder, vm.items.length]).toEqual(['AUTO', 1]);
    release({ id: 'doc' });
    await run;
    expect(vm.running).toBe(false);
  });

  it('drops a late answer after the sheet is closed', async () => {
    let release: (value: unknown) => void = () => undefined;
    const vm = new VaultImportViewModel(answering(() => new Promise((resolve) => { release = resolve; })));
    vm.addFiles([file('a.pdf')]);
    const run = vm.start();
    vm.dispose();
    release({ id: 'doc', category: 'LAB' });
    expect(await run).toBe(false);
    expect(vm.items[0].state).toBe('sending');
  });

  it('sends nothing more and keeps no answer once the account signs out', async () => {
    const waiting: ((value: unknown) => void)[] = [];
    const request = answering(() => new Promise((resolve) => { waiting.push(resolve); }));
    const vm = new VaultImportViewModel(request);
    vm.addFiles([file('a.pdf'), file('b.pdf'), file('c.pdf')]);
    const run = vm.start();
    setSessionAccount('synthetic-B');
    waiting.forEach((resolve) => resolve({ id: 'doc', category: 'LAB' }));
    await run;
    expect(request).toHaveBeenCalledTimes(2);   // the third file is never sent
    expect(vm.items.some((item) => item.state === 'added')).toBe(false);
  });

  it('works when the sheet was created before sign-in finished, and never sends while signed out', async () => {
    invalidateSessionScope();
    const request = answering(async () => ({ id: 'doc', category: 'LAB' }));
    const vm = new VaultImportViewModel(request);
    vm.addFiles([file('a.pdf')]);
    await vm.start();
    expect(request).not.toHaveBeenCalled();
    expect(vm.items[0].state).toBe('waiting');
    setSessionAccount('synthetic-A');
    await vm.start();
    expect(vm.items[0].state).toBe('added');
  });
});
