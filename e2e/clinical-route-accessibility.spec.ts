import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { signUp } from './support/journeys';
import { uploadRecord } from './support/records';

test('clinical routes, search targets and readable emergency actions at phone widths', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await signUp(page, 'clinical-layout@example.test', 'Synthetic Layout Student');
  await expect(page).toHaveURL(/\/health$/);
  expect((await uploadRecord(page, 'Synthetic searchable report', 'layout-report.pdf')).status).toBe(201);

  for (const theme of ['light', 'dark']) for (const language of ['en', 'te', 'hi']) {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.evaluate(({ lang, theme }) => {
      localStorage.setItem('studentkare_language_v1', JSON.stringify(lang));
      localStorage.setItem('sa_care_theme', theme);
    }, { lang: language, theme });
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/consent');
      await expect(page.getByTestId('consent-inbox')).toBeVisible();
      await expect(page).toHaveURL(/\/consent$/);
      await page.goto('/care-circle');
      await expect(page.getByTestId('family-circle')).toBeVisible();
      await expect(page).toHaveURL(/\/care-circle$/);
      await page.goto('/records');
      const input = page.getByTestId('vault-search-input');
      await expect(input).toBeVisible();
      const box = await input.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
      const wrapper = await page.getByTestId('vault-search').boundingBox();
      expect(wrapper).not.toBeNull();
      if (wrapper) await page.mouse.click(wrapper.x + wrapper.width / 2, wrapper.y + 2);
      await expect(input).toBeFocused();
      await input.fill('Synthetic');
      await expect(input).toHaveValue('Synthetic');

      const skip = page.locator('.wf-skip-link');
      await skip.focus();
      expect((await skip.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();
      await expect(page).toHaveURL(/\/records$/);

      const sos = width === 1440 ? page.locator('.sk-sshell__sos') : page.getByTestId('vault-header-sos');
      await sos.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
      const calls = dialog.locator('.care-emergency-call');
      await expect(calls).toHaveCount(4);
      expect(await calls.evaluateAll(elements => elements.map(element => element.getAttribute('href')))).toEqual([
        'tel:112', 'tel:108', 'tel:14416', 'tel:1800116117',
      ]);
      for (const call of await calls.all()) {
        const target = await call.boundingBox();
        expect(target?.height).toBeGreaterThanOrEqual(44);
        expect(target?.width).toBeGreaterThanOrEqual(44);
        expect(await call.getAttribute('aria-label')).toBeTruthy();
        // The whole translated Call label stays together, beside its icon.
        expect(await call.locator('span').evaluate(element => getComputedStyle(element).whiteSpace)).toBe('nowrap');
        expect(await call.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        const description = await call.locator('..').locator('div').first().boundingBox();
        expect(description?.width).toBeGreaterThanOrEqual((target?.width ?? 0));
      }
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      for (let press = 0; press < 10; press++) {
        await page.keyboard.press('Tab');
        // Native dialog tab cycling may visit BODY, but never an actionable background control.
        expect(await dialog.evaluate(element => element.contains(document.activeElement) || document.activeElement === document.body)).toBe(true);
      }
      const evidence = process.env.UI_REPAIR_EVIDENCE_DIR;
      if (evidence) await page.screenshot({ path: join(evidence, `emergency-${width}-${language}-${theme}.png`) });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(sos).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});

test('report selection and payment choices respond to the standard keyboard keys', async ({ page }) => {
  await signUp(page, 'clinical-keyboard@example.test', 'Synthetic Keyboard Student');
  await expect(page).toHaveURL(/\/health$/);
  await page.goto('/health/report-upload');
  const picker = page.waitForEvent('filechooser');
  await page.getByTestId('m2-upload-pdf').click();
  await (await picker).setFiles({ name: 'synthetic-keyboard.pdf', mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF') });
  await page.getByRole('button', { name: 'Add the first value' }).click();
  const tick = page.getByTestId('m2-upload-tick-0');
  await tick.focus();
  await page.keyboard.press('Space');
  await expect(tick).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Enter');
  await expect(tick).toHaveAttribute('aria-checked', 'false');

  await page.goto('/shop');
  await page.getByRole('button', { name: 'Add, Campus digital thermometer', exact: true }).click();
  await page.getByRole('button', { name: 'Cart, 1 item', exact: true }).click();
  await page.getByLabel('City', { exact: true }).fill('Hyderabad');
  await page.getByLabel('Pincode', { exact: true }).fill('500001');
  await page.getByRole('button', { name: 'Continue to pay ₹250', exact: true }).click();
  await expect(page.getByText('This is a test payment', { exact: true })).toBeVisible();
  const success = page.getByTestId('pay-test-success');
  const declined = page.getByTestId('pay-test-declined');
  await success.focus();
  await page.keyboard.press('ArrowDown');
  await expect(declined).toBeFocused();
  await expect(declined).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(success).toBeFocused();
  await expect(success).toHaveAttribute('aria-checked', 'true');
  await declined.focus();
  await page.keyboard.press('Space');
  await expect(declined).toHaveAttribute('aria-checked', 'true');
  // This journey selects methods only. It never submits a payment or clinical value.
});
