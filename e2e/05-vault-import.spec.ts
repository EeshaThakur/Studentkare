import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signUp } from './support/journeys';

const pdf = (name: string) => ({
  name, mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Title (${name}) >>\nendobj\ntrailer\n<<>>\n%%EOF`),
});

async function choose(page: Page, files: ReturnType<typeof pdf>[] | { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('vault-import-choose').click();
  await (await chooser).setFiles(files);
}

test('a student adds several records at once, sees each result, and nothing is added twice', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  // A failed attempt can leave the account in the shared fixture database.
  await signUp(page, `importer-${randomUUID()}@example.test`, 'Record Importer');
  await expect(page).toHaveURL(/\/health$/);
  await page.goto('/records');
  await page.getByRole('button', { name: /Upload a document|Add a document/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add records' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Choose for me', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // The student picks the folder: three files, one of them not a kind the vault takes.
  await sheet.getByRole('button', { name: 'Lab report', exact: true }).click();
  await choose(page, [pdf('cbc-blood-report.pdf'), pdf('urine-routine.pdf'), { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a record') }]);
  await expect(sheet.getByText('Waiting')).toHaveCount(2);
  await expect(sheet.getByText("This isn't a PDF, a JPEG or PNG photo, or a Word (.docx) file.")).toBeVisible();
  await sheet.getByLabel('Record name').first().fill('Blood count, March');
  await sheet.getByRole('button', { name: 'Add 2 records' }).click();
  await expect(sheet.getByTestId('vault-import-summary')).toHaveText('2 added · 0 already in your vault · 1 not added');
  await expect(sheet.getByText('In Lab report')).toHaveCount(2);
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();

  // Both are in the vault, filed by their file names, and not marked as filed by the system.
  const row = page.getByRole('row', { name: /Blood count, March/ });
  await expect(row.getByRole('cell', { name: 'Lab report · Blood tests' })).toBeVisible();
  await expect(page.getByRole('row', { name: /urine-routine/ }).getByRole('cell', { name: 'Lab report · Urine tests' })).toBeVisible();
  await expect(page.getByText('Filed for you')).toHaveCount(0);

  // The same file again is the same record.
  await page.getByRole('button', { name: 'Add a document' }).first().click();
  await sheet.getByRole('button', { name: 'Lab report', exact: true }).click();
  await choose(page, [pdf('cbc-blood-report.pdf')]);
  await sheet.getByRole('button', { name: 'Add 1 records' }).click();
  await expect(sheet.getByTestId('vault-import-summary')).toHaveText('0 added · 1 already in your vault · 0 not added');
  await sheet.getByRole('button', { name: 'Add more records' }).click();

  // Without a scanner, "Choose for me" fails closed with a 500. The sheet treats
  // this response as unconfirmed, and a fresh vault read verifies nothing was stored.
  await sheet.getByRole('button', { name: 'Choose for me', exact: true }).click();
  await choose(page, [pdf('prescription-from-clinic.pdf')]);
  const scanResponse = page.waitForResponse(response =>
    response.request().method() === 'POST' && response.url().endsWith('/api/health/documents'),
  );
  await sheet.getByRole('button', { name: 'Add 1 records' }).click();
  expect((await scanResponse).status()).toBe(500);
  await expect(sheet.getByTestId('vault-import-summary')).toHaveText('0 added · 0 already in your vault · 0 not added · 1 unconfirmed');
  await expect(sheet.getByRole('alert')).toHaveText("We couldn't confirm whether this file was saved. Check your vault before adding it again.");
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await page.reload();
  await expect(row).toBeVisible();
  await expect(page.getByRole('row', { name: /prescription-from-clinic/ })).toHaveCount(0);

  expect(errors).toEqual([]);
});
