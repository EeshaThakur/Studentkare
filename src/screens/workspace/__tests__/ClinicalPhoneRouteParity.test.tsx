import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/theme/tokens/theme', () => ({ useTheme: () => ({ mode: 'light', setTheme: vi.fn() }) }));
vi.mock('@/data/contexts/AuthContext', () => ({ useAuth: () => ({ status: 'authenticated', user: {
  id: 'synthetic-student', fullName: 'Synthetic student', role: 'STUDENT', isVerifiedStudent: true,
}, logout: vi.fn() }) }));
vi.mock('@/data/services/http', async importOriginal => ({
  ...(await importOriginal<typeof import('@/data/services/http')>()), apiRequest: () => new Promise(() => undefined),
}));
vi.mock('@/core/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/navigation')>()), useNavigate: () => vi.fn(),
}));
vi.mock('@/screens/workspace/MemberPanels', () => ({
  MemberOverview: () => <div data-testid="synthetic-member-fallback" />, OrdersPanel: () => null,
}));
import { WorkspaceScreen } from '../WorkspaceScreen';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each([
  ['consent', 'consent-inbox', true], ['care-circle', 'family-circle', true],
  ['consent', 'consent-inbox', false], ['care-circle', 'family-circle', false],
] as const)('%s renders its clinical board at phone=%s instead of a silent home fallback', async (route, testId, phone) => {
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: phone, media: query, onchange: null,
    addListener: () => undefined, removeListener: () => undefined, addEventListener: () => undefined,
    removeEventListener: () => undefined, dispatchEvent: () => false,
  }));
  render(<WorkspaceScreen route={route} />);
  expect(await screen.findByTestId(testId)).toBeInTheDocument();
  expect(screen.queryByTestId('synthetic-member-fallback')).toBeNull();
});
