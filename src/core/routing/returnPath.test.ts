import { describe, expect, it } from 'vitest';
import { authReturnSearch, readReturnPath, readReturnVaultTab, returnPathWithTab } from './returnPath';

describe('authentication return destinations', () => {
  it('preserves a single supported Records tab without carrying other query fields', () => {
    const search = authReturnSearch('records', readReturnVaultTab('records', '?tab=prescriptions&search=unrelated'));
    expect(search).toBe('?next=records&tab=prescriptions');
    expect(returnPathWithTab('records', readReturnVaultTab(readReturnPath(search), search))).toBe('/records?tab=prescriptions');
  });

  it.each(['?tab=unknown', '?tab=prescriptions&tab=family', '?tab=prescriptions%3Fnext%3Dadmin'])(
    'drops unsupported or ambiguous tab parameters: %s',
    (search) => expect(readReturnVaultTab('records', search)).toBeNull(),
  );

  it('does not forward the Records tab to a different route', () => {
    expect(readReturnVaultTab('orders', '?tab=prescriptions')).toBeNull();
    expect(returnPathWithTab('orders', 'prescriptions')).toBe('/orders');
  });

  it.each(['checkout', 'records', 'admin/catalog', 'clinical-notes'])('preserves the protected destination %s', path => {
    expect(readReturnPath(`?next=${encodeURIComponent(path)}`)).toBe(path);
  });

  // A signed-out partner bounced off a console page by RouteGuard comes back to it.
  it.each(['dispensing', 'rx-review'])('preserves the partner console destination %s', path => {
    expect(readReturnPath(`?next=${encodeURIComponent(path)}`)).toBe(path);
  });

  it.each(['?next=/dispensing', '?next=https://example.com/dispensing', '?next=dispensing&next=rx-review', '?next=dispensing%3Fnext%3Dadmin'])('rejects a malformed partner destination: %s', search => {
    expect(readReturnPath(search)).toBeNull();
  });

  it.each(['', '?next=', '?next=login', '?next=signup', '?next=shop', '?next=https://example.com', '?next=//example.com', '?next=../admin', '?next=unknown', '?next=records&next=checkout', '?next=records%3Fnext%3Dadmin'])('rejects an invalid or ambiguous return query: %s', search => {
    expect(readReturnPath(search)).toBeNull();
  });
});
