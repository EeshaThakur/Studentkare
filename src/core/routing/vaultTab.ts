const VAULT_TABS = ['documents', 'prescriptions', 'who', 'family'] as const;
export type VaultTab = typeof VAULT_TABS[number];

export function isVaultTab(value: string | null | undefined): value is VaultTab {
  return VAULT_TABS.some((tab) => tab === value);
}
