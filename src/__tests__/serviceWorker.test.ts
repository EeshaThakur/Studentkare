// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

interface WorkerFetchEvent {
  request: { url: string; method: string; mode: string };
  respondWith: (result: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}

function worker() {
  const origin = 'https://synthetic.example.test';
  const events = new Map<string, (event: WorkerFetchEvent) => void>();
  const contents = new Map<string, Response>();
  const keyOf = (request: string | { url: string }) => typeof request === 'string' ? new URL(request, origin).href : request.url;
  const cache = {
    put: vi.fn(async (request: { url: string }, response: Response) => { contents.set(keyOf(request), response.clone()); }),
    match: async (request: string | { url: string }) => contents.get(keyOf(request))?.clone(),
    addAll: async () => undefined,
  };
  let networkResponse = new Response('synthetic script', { status: 200 });
  let offline = false;
  const network = vi.fn(async () => {
    if (offline) throw new TypeError('synthetic offline');
    return networkResponse.clone();
  });
  runInNewContext(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    self: { location: { origin }, addEventListener: (name: string, listener: (event: WorkerFetchEvent) => void) => { events.set(name, listener); } },
    URL, Response, fetch: network,
    caches: { open: async () => cache, match: cache.match, keys: async () => [], delete: async () => true },
  });
  return {
    network, cache,
    response: (status: number, headers?: HeadersInit) => { networkResponse = new Response('synthetic', { status, headers }); },
    offline: () => { offline = true; },
    fetch: async (path: string, method = 'GET', mode = 'cors') => {
      let response: Promise<Response> | undefined;
      const work: Promise<unknown>[] = [];
      events.get('fetch')?.({ request: { url: new URL(path, origin).href, method, mode },
        respondWith: result => { response = result; }, waitUntil: promise => { work.push(promise); } });
      const result = await response;
      await Promise.all(work);
      return result;
    },
  };
}

describe('public service-worker cache boundary', () => {
  it('retries a failed asset after recovery and caches only its successful response', async () => {
    const sw = worker();
    sw.response(503);
    expect((await sw.fetch('/assets/app.synthetic.js'))?.status).toBe(503);
    expect(sw.cache.put).not.toHaveBeenCalled();
    sw.response(200);
    expect((await sw.fetch('/assets/app.synthetic.js'))?.status).toBe(200);
    expect(sw.network).toHaveBeenCalledTimes(2);
    sw.offline();
    expect((await sw.fetch('/assets/app.synthetic.js'))?.status).toBe(200);
    expect(sw.network).toHaveBeenCalledTimes(2);
  });

  it.each(['/api/health/documents/file', '/api/auth/session', '/health/documents/file.jpg', '/private/data.json',
    'https://external.example.test/assets/script.js'])('does not intercept or cache %s', async path => {
    const sw = worker();
    expect(await sw.fetch(path)).toBeUndefined();
    expect(sw.network).not.toHaveBeenCalled();
    expect(sw.cache.put).not.toHaveBeenCalled();
  });

  it.each(['no-store', 'private'])('respects %s on public assets', async control => {
    const sw = worker();
    sw.response(200, { 'cache-control': control });
    expect((await sw.fetch('/brand/sk-mark.png'))?.ok).toBe(true);
    expect(sw.cache.put).not.toHaveBeenCalled();
    await sw.fetch('/brand/sk-mark.png');
    expect(sw.network).toHaveBeenCalledTimes(2);
  });

  it('bypasses writes and gives an uncached offline asset a network error', async () => {
    const sw = worker();
    expect(await sw.fetch('/assets/app.js', 'POST')).toBeUndefined();
    sw.offline();
    expect((await sw.fetch('/assets/app.js'))?.type).toBe('error');
    expect(sw.cache.put).not.toHaveBeenCalled();
  });
});
