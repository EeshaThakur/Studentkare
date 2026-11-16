import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/data/services/http';
import { LabResultsRepository } from '../../data/LabResultsRepository';
import { InsightsValuesViewModel, ReportCheckViewModel, TrendsViewModel } from '../LabValuesViewModels';
import { list, value } from './labFixtures';

type Requester = typeof import('@/data/services/http').apiRequest;

function setup(routes: Record<string, unknown>) {
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    const answer = routes[`${init?.method ?? 'GET'} ${path}`];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return (answer as (body: unknown) => unknown)(init?.body ? JSON.parse(String(init.body)) : null);
    if (answer === undefined) throw new ApiError(`no route ${init?.method ?? 'GET'} ${path}`, 404);
    return answer;
  }) as unknown as Requester & ReturnType<typeof vi.fn>;
  return { repo: new LabResultsRepository(request), request };
}

const calls = (request: ReturnType<typeof vi.fn>, key: string) =>
  request.mock.calls.filter(([path, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${path}` === key);

describe('InsightsValuesViewModel', () => {
  it('shows the latest report with the server counts and toggles the count cards', async () => {
    const { repo } = setup({ 'GET /health/lab-results': list([value(), value({ rangeState: 'IN_RANGE' })]) });
    const vm = new InsightsValuesViewModel(repo);
    await vm.load();
    expect(vm.phase).toBe('ready');
    expect([vm.needsLookCount, vm.inRangeCount]).toEqual([1, 1]);
    vm.toggleFilter('needsLook');
    expect(vm.rows).toHaveLength(1);
    vm.toggleFilter('needsLook');
    expect(vm.filter).toBe('all');
  });

  it('is empty with no stored values and an error when the call fails', async () => {
    const empty = new InsightsValuesViewModel(setup({ 'GET /health/lab-results': list([]) }).repo);
    await empty.load();
    expect(empty.phase).toBe('empty');
    const failing = new InsightsValuesViewModel(setup({ 'GET /health/lab-results': new ApiError('down', 503) }).repo);
    await failing.load();
    expect(failing.phase).toBe('error');
  });
});

describe('TrendsViewModel', () => {
  const chips = {
    items: [
      { testKey: '4548-4', testCode: '4548-4', testName: 'HbA1c', bodySystem: 'BLOOD_SUGAR', count: 2,
        latestCollectedOn: '2026-06-20', latestRangeState: 'ABOVE', pinned: true },
      { testKey: 'name:hdl', testCode: null, testName: 'HDL', bodySystem: null, count: 1,
        latestCollectedOn: '2026-06-20', latestRangeState: 'IN_RANGE', pinned: false },
    ],
    pinned: ['4548-4'],
    minPointsForLine: 2,
  };

  it('opens the bookmarked test first and builds the chart view from its rows', async () => {
    const { repo, request } = setup({
      'GET /health/lab-results/tests': chips,
      'GET /health/lab-results/trends?test=4548-4': { testKey: '4548-4', testName: 'HbA1c', pinned: true,
        minPointsForLine: 2, items: [value(), value({ collectedOn: '2025-06-20' })] },
    });
    const vm = new TrendsViewModel(repo);
    await vm.load();
    expect(vm.selectedKey).toBe('4548-4');
    expect(vm.view?.points).toHaveLength(2);
    expect(vm.view?.drawLine).toBe(true);
    expect(calls(request, 'GET /health/lab-results/trends?test=4548-4')).toHaveLength(1);
  });

  it('encodes a printed-name key and keeps bookmarks to what the server saved', async () => {
    const { repo, request } = setup({
      'GET /health/lab-results/tests': chips,
      'GET /health/lab-results/trends?test=name%3Ahdl': { testKey: 'name:hdl', testName: 'HDL', pinned: false,
        minPointsForLine: 2, items: [value({ testKey: 'name:hdl' })] },
      'PUT /health/lab-results/pinned': (body: { codes: string[] }) => ({ codes: body.codes, max: 8 }),
    });
    const vm = new TrendsViewModel(repo);
    await vm.load('name:hdl');
    expect(vm.selectedKey).toBe('name:hdl');
    await vm.togglePin();
    expect(vm.pinned).toEqual(['4548-4', 'name:hdl']);
    expect(vm.tests.every(t => t.pinned)).toBe(true);
    expect(calls(request, 'PUT /health/lab-results/pinned')).toHaveLength(1);
  });

  it('a refused bookmark leaves the list as the server had it', async () => {
    const { repo } = setup({
      'GET /health/lab-results/tests': chips,
      'GET /health/lab-results/trends?test=4548-4': { testKey: '4548-4', testName: 'HbA1c', pinned: true,
        minPointsForLine: 2, items: [value()] },
      'PUT /health/lab-results/pinned': new ApiError('You have bookmarked as many tests as you can.', 422),
    });
    const vm = new TrendsViewModel(repo);
    await vm.load();
    await vm.togglePin();
    expect(vm.pinned).toEqual(['4548-4']);
    expect(vm.pinError).toContain('bookmarked');
    expect(vm.pinSaving).toBe(false);
  });

  it('is empty when nothing is stored', async () => {
    const vm = new TrendsViewModel(setup({ 'GET /health/lab-results/tests': { items: [], pinned: [], minPointsForLine: 2 } }).repo);
    await vm.load();
    expect(vm.phase).toBe('empty');
    expect(vm.trendPhase).toBe('idle');
  });
});

describe('ReportCheckViewModel', () => {
  const LIMITS = { valueAbsMax: 1e7 };
  const base = {
    'GET /health/documents/doc-1/lab-results': { documentId: 'doc-1', items: [], maxRows: 3 },
    'GET /lab-tests/reference': { items: [{ code: '4548-4', displayName: 'HbA1c', bodySystem: 'BLOOD_SUGAR', defaultUnit: '%' }] },
  };

  async function ready(routes: Record<string, unknown>) {
    const { repo, request } = setup({ ...base, ...routes });
    const vm = new ReportCheckViewModel('doc-1', LIMITS, repo);
    await vm.load();
    vm.setReport({ collectedOn: '2026-06-20', labName: 'City Lab' });
    vm.addRow();
    const id = vm.rows[0]?.localId ?? '';
    vm.chooseTest(id, '4548-4');
    vm.updateRow(id, { value: '6.1', refLow: '4.0', refHigh: '5.6' });
    return { vm, request, id };
  }

  it('starts every typed row unticked and saves nothing until a row is ticked', async () => {
    const { vm, id } = await ready({});
    expect(vm.rows[0]).toMatchObject({ ticked: false, testCode: '4548-4', unit: '%' });
    expect(vm.canSave).toBe(false);
    vm.setTicked(id, true);
    expect(vm.canSave).toBe(true);
  });

  it('drafts only the ticked rows, then confirms exactly those ids', async () => {
    const confirmed = { documentId: 'doc-1', confirmed: 1, discarded: 0, outsideRange: 1,
      rangeCounts: { IN_RANGE: 0, ABOVE: 1, BELOW: 0, NO_RANGE: 0 }, items: [value({ id: 'srv-1' })] };
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': (body: { rows: unknown[] }) => ({
        documentId: 'doc-1', items: body.rows.map((_, i) => value({ id: `srv-${i + 1}`, status: 'DRAFT' })) }),
      'POST /health/documents/doc-1/lab-results/confirm': confirmed,
    });
    vm.addRow();   // a second row, left unticked and incomplete: never sent
    vm.setTicked(id, true);
    await vm.save();
    expect(vm.step).toBe('saved');
    expect(vm.result?.outsideRange).toBe(1);
    const [, draftInit] = calls(request, 'POST /health/documents/doc-1/lab-results')[0] ?? [];
    expect(JSON.parse(String((draftInit as RequestInit).body)).rows).toHaveLength(1);
    const [, confirmInit] = calls(request, 'POST /health/documents/doc-1/lab-results/confirm')[0] ?? [];
    expect(JSON.parse(String((confirmInit as RequestInit).body))).toEqual({ ids: ['srv-1'] });
  });

  it('a refused confirm (409) is shown with the server message and nothing is marked saved', async () => {
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': { documentId: 'doc-1', items: [value({ id: 'srv-1', status: 'DRAFT' })] },
      'POST /health/documents/doc-1/lab-results/confirm': new ApiError('Nothing was saved; check them again.', 409),
    });
    vm.setTicked(id, true);
    await vm.save();
    expect(vm.step).toBe('check');
    expect(vm.error).toBe('conflict');
    expect(vm.errorText).toContain('Nothing was saved');
    expect(vm.result).toBeNull();
    // Retrying does not draft the same row twice: it already has its server id.
    await vm.save();
    expect(calls(request, 'POST /health/documents/doc-1/lab-results')).toHaveLength(1);
  });

  it('maps a server validation refusal (422)', async () => {
    const { vm, id } = await ready({
      'POST /health/documents/doc-1/lab-results': new ApiError('Row 1: the report date is in the future.', 422),
    });
    vm.setTicked(id, true);
    await vm.save();
    expect(vm.error).toBe('validation');
    expect(vm.errorText).toContain('future');
  });

  it('resumes drafts already on the server, unticked, and corrects an edited one before confirming', async () => {
    const draft = value({ id: 'srv-9', status: 'DRAFT', valueNumeric: 6.1 });
    const { repo, request } = setup({
      ...base,
      'GET /health/documents/doc-1/lab-results': { documentId: 'doc-1', items: [draft], maxRows: 3 },
      'PATCH /health/lab-results/srv-9': value({ id: 'srv-9', status: 'DRAFT', valueNumeric: 5.2 }),
      'POST /health/documents/doc-1/lab-results/confirm': { documentId: 'doc-1', confirmed: 1, discarded: 0,
        outsideRange: 0, rangeCounts: { IN_RANGE: 1, ABOVE: 0, BELOW: 0, NO_RANGE: 0 }, items: [] },
    });
    const vm = new ReportCheckViewModel('doc-1', LIMITS, repo);
    await vm.load();
    const row = vm.rows[0];
    expect(row).toMatchObject({ serverId: 'srv-9', ticked: false, value: '6.1' });
    vm.updateRow(row?.localId ?? '', { value: '5.2' });
    vm.setTicked(row?.localId ?? '', true);
    await vm.save();
    expect(vm.step).toBe('saved');
    expect(calls(request, 'PATCH /health/lab-results/srv-9')).toHaveLength(1);
    expect(calls(request, 'POST /health/documents/doc-1/lab-results')).toHaveLength(0);
  });

  it('caps rows at the server maximum', async () => {
    const { vm } = await ready({});
    vm.addRow();
    vm.addRow();
    vm.addRow();
    expect(vm.rows).toHaveLength(3);
    expect(vm.canAddRow).toBe(false);
  });

  const confirmation = { documentId: 'doc-1', confirmed: 1, discarded: 0, outsideRange: 0,
    rangeCounts: { IN_RANGE: 1, ABOVE: 0, BELOW: 0, NO_RANGE: 0 }, items: [] };

  it('locks all edits while a request is pending and confirms the reviewed snapshot', async () => {
    let finish: (result: unknown) => void = () => { throw new Error('request not started'); };
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': () => new Promise(resolve => { finish = resolve; }),
      'POST /health/documents/doc-1/lab-results/confirm': confirmation,
    });
    vm.setTicked(id, true);
    const before = JSON.stringify(vm.rows);
    const saving = vm.save();
    await vi.waitFor(() => expect(calls(request, 'POST /health/documents/doc-1/lab-results')).toHaveLength(1));
    vm.updateRow(id, { value: '99' });
    vm.setTicked(id, false);
    vm.setReport({ collectedOn: '2025-01-01', labName: 'Changed' });
    vm.removeRow(id);
    vm.addRow();
    vm.chooseTest(id, '4548-4');
    await vm.load();
    expect(JSON.stringify(vm.rows)).toBe(before);
    expect(vm.labName).toBe('City Lab');
    finish({ documentId: 'doc-1', items: [value({ id: 'srv-new', status: 'DRAFT' })] });
    await saving;
    expect(vm.step).toBe('saved');
    expect(JSON.parse(String(calls(request, 'POST /health/documents/doc-1/lab-results/confirm')[0]?.[1]?.body)))
      .toEqual({ ids: ['srv-new'] });
  });

  it('retains a new draft id when a later existing-row correction fails', async () => {
    let attempts = 0;
    const { vm, request, id } = await ready({
      'GET /health/documents/doc-1/lab-results': { documentId: 'doc-1', items: [value({ id: 'srv-old', status: 'DRAFT' })], maxRows: 3 },
      'POST /health/documents/doc-1/lab-results': { documentId: 'doc-1', items: [value({ id: 'srv-new', status: 'DRAFT' })] },
      'PATCH /health/lab-results/srv-old': () => {
        if (++attempts === 1) throw new ApiError('lost', 503);
        return value({ id: 'srv-old', status: 'DRAFT' });
      },
      'POST /health/documents/doc-1/lab-results/confirm': confirmation,
    });
    const freshId = vm.rows[1]?.localId ?? '';
    vm.chooseTest(freshId, '4548-4');
    vm.updateRow(freshId, { value: '5.1' });
    vm.setTicked(freshId, true);
    vm.setTicked(id, true);
    await vm.save();
    expect(vm.rows[1]).toMatchObject({ serverId: 'srv-new', dirty: false });
    expect(vm.error).toBe('network');
    await vm.save();
    expect(vm.step).toBe('saved');
    expect(calls(request, 'POST /health/documents/doc-1/lab-results')).toHaveLength(1);
    expect(calls(request, 'PATCH /health/lab-results/srv-old')).toHaveLength(2);
  });

  it('replays the same immutable packet after a lost acknowledgment, then corrects newer reviewed edits', async () => {
    let attempts = 0;
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': () => {
        if (++attempts === 1) throw new ApiError('lost acknowledgment', 503);
        return { documentId: 'doc-1', items: [value({ id: 'srv-new', status: 'DRAFT' })] };
      },
      'PATCH /health/lab-results/srv-new': value({ id: 'srv-new', status: 'DRAFT' }),
      'POST /health/documents/doc-1/lab-results/confirm': confirmation,
    });
    vm.setTicked(id, true);
    await vm.save();
    vm.updateRow(id, { value: '5.2' });
    vm.setReport({ collectedOn: '2026-06-19', labName: 'New lab' });
    await vm.save();
    const posts = calls(request, 'POST /health/documents/doc-1/lab-results');
    expect(posts).toHaveLength(2);
    expect(posts[0]?.[1]?.body).toBe(posts[1]?.[1]?.body);
    expect(JSON.parse(String(posts[0]?.[1]?.body)).requestId).toEqual(expect.any(String));
    const patches = calls(request, 'PATCH /health/lab-results/srv-new');
    expect(patches).toHaveLength(1);
    expect(JSON.parse(String(patches[0]?.[1]?.body))).toMatchObject({ valueNumeric: 5.2, collectedOn: '2026-06-19', labName: 'New lab' });
    expect(vm.step).toBe('saved');
  });

  it('keeps newer metadata dirty when reconciliation succeeds but the correction fails', async () => {
    let attempts = 0;
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': () => {
        if (++attempts === 1) throw new ApiError('lost', 503);
        return { documentId: 'doc-1', items: [value({ id: 'srv-new', status: 'DRAFT' })] };
      },
      'PATCH /health/lab-results/srv-new': new ApiError('lost correction', 503),
    });
    vm.setTicked(id, true);
    await vm.save();
    vm.setReport({ labName: 'New lab' });
    await vm.save();
    expect(vm.rows[0]).toMatchObject({ serverId: 'srv-new', dirty: true });
    await vm.save();
    expect(calls(request, 'POST /health/documents/doc-1/lab-results')).toHaveLength(2);
    expect(calls(request, 'PATCH /health/lab-results/srv-new')).toHaveLength(2);
  });

  it('uses a new packet for corrected input after a definitive validation refusal', async () => {
    let attempts = 0;
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': () => {
        if (++attempts === 1) throw new ApiError('refused', 422);
        return { documentId: 'doc-1', items: [value({ id: 'srv-new', status: 'DRAFT' })] };
      },
      'POST /health/documents/doc-1/lab-results/confirm': confirmation,
    });
    vm.setTicked(id, true);
    await vm.save();
    vm.updateRow(id, { value: '5.2' });
    await vm.save();
    const posts = calls(request, 'POST /health/documents/doc-1/lab-results').map(call => JSON.parse(String(call[1]?.body)));
    expect(posts[0].requestId).not.toBe(posts[1].requestId);
    expect(posts[1].rows[0].valueNumeric).toBe(5.2);
    expect(vm.step).toBe('saved');
  });

  it('does not confirm a completed draft response after disposal', async () => {
    let finish: (result: unknown) => void = () => { throw new Error('not started'); };
    const { vm, request, id } = await ready({
      'POST /health/documents/doc-1/lab-results': () => new Promise(resolve => { finish = resolve; }),
    });
    vm.setTicked(id, true);
    const saving = vm.save();
    await vi.waitFor(() => expect(calls(request, 'POST /health/documents/doc-1/lab-results')).toHaveLength(1));
    vm.dispose();
    finish({ documentId: 'doc-1', items: [value({ id: 'srv-new', status: 'DRAFT' })] });
    await saving;
    expect(calls(request, 'POST /health/documents/doc-1/lab-results/confirm')).toHaveLength(0);
  });
});
