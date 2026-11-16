import { expect, test } from '@playwright/test';
import axe from 'axe-core';
import { signUp } from './support/journeys';
import { uploadRecord } from './support/records';

test('shared search, tabs and crisis link work across student layouts and languages', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await signUp(page, 'shared-controls@example.test', 'Synthetic Controls Student');
  await expect(page).toHaveURL(/\/health$/);
  expect((await uploadRecord(page, 'Synthetic controls record', 'synthetic-controls.pdf')).status).toBe(201);
  const measurements: { width: number; lang: string; theme: string; tabs: { width: number; height: number }[]; crisis?: { width: number; height: number } }[] = [];

  for (const theme of ['light', 'dark']) for (const lang of ['en', 'te', 'hi']) for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.evaluate(({ theme, lang }) => {
      localStorage.setItem('sa_care_theme', theme);
      localStorage.setItem('studentkare_language_v1', JSON.stringify(lang));
    }, { theme, lang });
    await page.goto('/health');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    if (width !== 1440) {
      const search = page.getByTestId('m2-home-search');
      await expect(search).toHaveAttribute('role', 'button');
      await search.focus();
      await search.press('Space');
      await expect(page).toHaveURL(/\/search$/);
    } else {
      // The wide shell draws its editable header search instead of this trigger.
      await expect(page.getByRole('searchbox').first()).toBeVisible();
    }

    await page.goto('/records');
    const tabs = page.getByRole('tab');
    await expect(tabs.first()).toBeVisible();
    await tabs.first().focus();
    await tabs.first().press('ArrowRight');
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await tabs.nth(1).press('ArrowLeft');
    await expect(tabs.first()).toBeFocused();
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await page.evaluate(() => document.fonts.ready);
    const boxes = await tabs.evaluateAll(elements => elements.map(el => {
      const box = el.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }));
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const measurement: (typeof measurements)[number] = { width, lang, theme, tabs: boxes };
    if (width === 1440) {
      const crisis = page.locator('.sk-sshell__crisis a');
      await crisis.scrollIntoViewIfNeeded();
      const box = await crisis.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      await expect(crisis).toHaveAttribute('href', '/crisis');
      measurement.crisis = { width: box?.width ?? 0, height: box?.height ?? 0 };
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width === 390) {
      await page.addScriptTag({ content: axe.source });
      const violations = await page.evaluate(async () => (await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })).violations.map(item => ({ id: item.id, impact: item.impact })));
      expect(violations).toEqual([]);
    }
    if ((lang === 'en' && theme === 'light') || (lang === 'te' && width === 320 && theme === 'dark')) {
      await page.screenshot({ path: testInfo.outputPath(`records-${width}-${lang}-${theme}.png`), fullPage: true });
    }
    measurements.push(measurement);
  }
  expect(errors).toEqual([]);
  await testInfo.attach('control-measurements', { body: JSON.stringify({ measurements, errors }, null, 2), contentType: 'application/json' });
});
