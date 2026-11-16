import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dismissBootSplash } from '../bootSplash';

const root = join(__dirname, '../../..');

describe('the first-paint mark', () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = '<div id="root"></div><div id="sk-boot"></div>'; });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it('fades out and is then removed', () => {
    dismissBootSplash();
    expect(document.getElementById('sk-boot')?.classList.contains('sk-boot--done')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(document.getElementById('sk-boot')).toBeNull();
  });

  it('is safe to call twice, and when there is no mark', () => {
    dismissBootSplash();
    dismissBootSplash();
    vi.advanceTimersByTime(300);
    expect(() => dismissBootSplash()).not.toThrow();
  });
});

describe('what a visitor sees before the app starts', () => {
  const page = readFileSync(join(root, 'index.html'), 'utf-8');
  const prerender = readFileSync(join(root, 'scripts/prerender-public-routes.js'), 'utf-8');

  it('is the Ayush mark, announced once, with #root left empty for the app', () => {
    expect(page).toContain('<div id="root"></div>');
    expect(page).toMatch(/<div id="sk-boot" role="status" aria-label="Loading StudentKare">/);
    // The same spark as the tab bar and the in-app loader (icon ayush-spark).
    const spark = readFileSync(join(root, 'src/design-system/icons/generated/skIconData.ts'), 'utf-8').match(/"ayush-spark":[^\n]*"d":"([^"]+)"/)?.[1];
    expect(spark).toBeTruthy();
    expect(page).toContain(`d="${spark}"`);
  });

  it('steps aside by itself if the app never starts, and holds still under reduced motion', () => {
    expect(page).toMatch(/#sk-boot \{[^}]*animation: sk-boot-give-up/);
    expect(page).toMatch(/prefers-reduced-motion: reduce[\s\S]{0,200}animation: none/);
  });

  it('keeps the crawler text out of #root: it goes in <noscript>, never on screen for someone running the app', () => {
    expect(prerender).not.toMatch(/<div id="root">\$\{/);
    expect(prerender).toMatch(/<div id="root"><\/div>\\n\s*<noscript>\\n\$\{route\.fallbackHtml\.trim\(\)\}\\n\s*<\/noscript>/);
  });
});
