import { isVaultTab, type VaultTab } from './vaultTab';
import { isRoutePath, publicRoutes } from '@/lib/utils/workflowRouting';
import type { RoutePath } from '@/lib/utils/workflowRouting';

/** Only a single known, protected application route can be a sign-in return target. */
export function readReturnPath(search: string): RoutePath | null {
  const values = new URLSearchParams(search).getAll('next');
  const value = values[0];
  return values.length === 1 && value !== '' && isRoutePath(value) && !publicRoutes.includes(value) ? value : null;
}

/** Only the Records tab is restored. Drop duplicate and unsupported values. */
export function readReturnVaultTab(path: string | null, search: string): VaultTab | null {
  if (path !== 'records') return null;
  const values = new URLSearchParams(search).getAll('tab');
  const tab = values[0];
  return values.length === 1 && isVaultTab(tab) ? tab : null;
}

export function authReturnSearch(path: string, tab: VaultTab | null): string {
  const search = new URLSearchParams({ next: path });
  if (path === 'records' && tab) search.set('tab', tab);
  return `?${search}`;
}

export function returnPathWithTab(path: RoutePath, tab: VaultTab | null): string {
  return path === 'records' && tab ? `/records?tab=${tab}` : `/${path}`;
}
