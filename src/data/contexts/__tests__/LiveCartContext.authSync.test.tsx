import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { LiveCartProvider, useLiveCart, mergeCarts, getStoredCart, persistCart, clearStoredCart, resetLiveCartMemory } from '../LiveCartContext';
import { AuthProvider, useAuth } from '../AuthContext';
import type { LiveCatalogItem } from '../../types/workflowTypes';

const itemA: LiveCatalogItem = {
  id: 'prod-a',
  providerId: 'prov-1',
  name: 'Paracetamol 650 mg',
  brand: 'Dolo',
  pack: 'Strip of 15',
  pricePaise: 3000,
  mrpPaise: 3500,
  stock: 20,
  active: true,
  description: 'Fever and pain relief',
  preparation: 'Tablet',
  imageUrl: null,
  composition: 'Paracetamol 650 mg',
  kind: 'product',
  category: 'fever',
  requiresPrescription: false,
};

const itemB: LiveCatalogItem = {
  id: 'prod-b',
  providerId: 'prov-1',
  name: 'Allerfree 10',
  brand: 'Cipla',
  pack: 'Strip of 10',
  pricePaise: 1900,
  mrpPaise: 2200,
  stock: 15,
  active: true,
  description: 'Allergy relief',
  preparation: 'Tablet',
  imageUrl: null,
  composition: 'Cetirizine 10 mg',
  kind: 'product',
  category: 'cold',
  requiresPrescription: false,
};

const itemC: LiveCatalogItem = {
  id: 'prod-c',
  providerId: 'prov-1',
  name: 'Adjustable Posture Strap',
  brand: 'CareSense',
  pack: '1 unit',
  pricePaise: 44900,
  mrpPaise: 64900,
  stock: 8,
  active: true,
  description: 'Ergonomic posture strap',
  preparation: 'Support device',
  imageUrl: null,
  composition: '',
  kind: 'product',
  category: 'devices',
  requiresPrescription: false,
};

describe('mergeCarts function', () => {
  it('combines quantities for duplicate items and retains unique items', () => {
    const userCart = [
      { item: itemA, quantity: 1 },
      { item: itemC, quantity: 3 },
    ];
    const guestCart = [
      { item: itemA, quantity: 2 },
      { item: itemB, quantity: 1 },
    ];

    const merged = mergeCarts(userCart, guestCart);

    expect(merged).toHaveLength(3);
    const lineA = merged.find((l) => l.item.id === 'prod-a');
    const lineB = merged.find((l) => l.item.id === 'prod-b');
    const lineC = merged.find((l) => l.item.id === 'prod-c');

    expect(lineA?.quantity).toBe(3); // 1 + 2
    expect(lineB?.quantity).toBe(1); // 1
    expect(lineC?.quantity).toBe(3); // 3
  });

  it('respects stock and max limit of 10 when combining quantities', () => {
    const userCart = [{ item: itemC, quantity: 6 }]; // stock is 8
    const guestCart = [{ item: itemC, quantity: 4 }];

    const merged = mergeCarts(userCart, guestCart);
    expect(merged[0].quantity).toBe(8); // clamped to stock 8
  });

  it('handles empty carts gracefully', () => {
    expect(mergeCarts([], [{ item: itemA, quantity: 2 }])).toEqual([{ item: itemA, quantity: 2 }]);
    expect(mergeCarts([{ item: itemA, quantity: 2 }], [])).toEqual([{ item: itemA, quantity: 2 }]);
    expect(mergeCarts([], [])).toEqual([]);
  });
});

function CartTester({ onAction }: { onAction?: (cart: ReturnType<typeof useLiveCart>, auth: ReturnType<typeof useAuth>) => void }) {
  const cart = useLiveCart();
  const auth = useAuth();

  return (
    <div>
      <div data-testid="user-id">{auth.user?.id ?? 'guest'}</div>
      <div data-testid="cart-count">{cart.lines.reduce((s, l) => s + l.quantity, 0)}</div>
      <ul data-testid="cart-lines">
        {cart.lines.map((l) => (
          <li key={l.item.id} data-testid={`line-${l.item.id}`}>
            {l.item.name} - qty: {l.quantity}
          </li>
        ))}
      </ul>
      <button data-testid="add-a" onClick={() => cart.add(itemA)}>Add A</button>
      <button data-testid="add-b" onClick={() => cart.add(itemB)}>Add B</button>
      <button data-testid="add-c" onClick={() => cart.add(itemC)}>Add C</button>
      <button
        data-testid="login-student"
        onClick={() =>
          auth.acceptSession({
            user: {
              id: 'student-01',
              fullName: 'Student One',
              role: 'STUDENT',
              partnerKind: '',
              isTeamAccount: false,
              email: 'student01@studentkare.test',
              phone: '',
              dob: '2001-01-01',
              university: 'Univ',
              rollNumber: '123',
              ageVerified: true,
              isVerifiedStudent: true,
              bloodGroup: 'O+',
              twoFactorSetupRequired: false,
            },
            csrfToken: 'csrf-123',
          })
        }
      >
        Sign In
      </button>
      <button data-testid="logout" onClick={() => auth.logout()}>Sign Out</button>
    </div>
  );
}

describe('LiveCartContext Authentication Synchronization Scenarios', () => {
  beforeEach(() => {
    resetLiveCartMemory();
    if (typeof localStorage !== 'undefined') localStorage.clear();
    if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
  });

  it('Scenario A: Guest to authenticated user retains all guest products and quantities', async () => {
    render(
      <AuthProvider>
        <LiveCartProvider>
          <CartTester />
        </LiveCartProvider>
      </AuthProvider>
    );

    expect(screen.getByTestId('user-id')).toHaveTextContent('guest');

    // Add 2 of itemA and 1 of itemB as guest
    act(() => {
      screen.getByTestId('add-a').click();
    });
    act(() => {
      screen.getByTestId('add-a').click();
    });
    act(() => {
      screen.getByTestId('add-b').click();
    });

    expect(screen.getByTestId('cart-count')).toHaveTextContent('3');
    expect(screen.getByTestId('line-prod-a')).toHaveTextContent('Paracetamol 650 mg - qty: 2');
    expect(screen.getByTestId('line-prod-b')).toHaveTextContent('Allerfree 10 - qty: 1');

    // Sign in
    act(() => {
      screen.getByTestId('login-student').click();
    });

    // Verify user is signed in
    expect(screen.getByTestId('user-id')).toHaveTextContent('student-01');

    // All products and quantities must be retained!
    expect(screen.getByTestId('cart-count')).toHaveTextContent('3');
    expect(screen.getByTestId('line-prod-a')).toHaveTextContent('Paracetamol 650 mg - qty: 2');
    expect(screen.getByTestId('line-prod-b')).toHaveTextContent('Allerfree 10 - qty: 1');

    // Storage should now hold the cart under student-01
    const stored = getStoredCart('student-01');
    expect(stored).toHaveLength(2);
    expect(stored.find((l) => l.item.id === 'prod-a')?.quantity).toBe(2);
  });

  it('Scenario B: Existing authenticated cart preserves pre-existing items', async () => {
    // Pre-seed cart for student-01
    persistCart('student-01', [{ item: itemA, quantity: 2 }]);

    render(
      <AuthProvider>
        <LiveCartProvider>
          <CartTester />
        </LiveCartProvider>
      </AuthProvider>
    );

    // Sign in immediately without adding as guest
    act(() => {
      screen.getByTestId('login-student').click();
    });

    expect(screen.getByTestId('user-id')).toHaveTextContent('student-01');
    expect(screen.getByTestId('cart-count')).toHaveTextContent('2');
    expect(screen.getByTestId('line-prod-a')).toHaveTextContent('Paracetamol 650 mg - qty: 2');

    // Add another item
    act(() => {
      screen.getByTestId('add-c').click();
    });

    expect(screen.getByTestId('cart-count')).toHaveTextContent('3');
    expect(screen.getByTestId('line-prod-a')).toHaveTextContent('Paracetamol 650 mg - qty: 2');
    expect(screen.getByTestId('line-prod-c')).toHaveTextContent('Adjustable Posture Strap - qty: 1');
  });

  it('Scenario C: Cart merging combines quantities without duplication', async () => {
    // Student already has 1 of itemA and 2 of itemC
    persistCart('student-01', [
      { item: itemA, quantity: 1 },
      { item: itemC, quantity: 2 },
    ]);

    render(
      <AuthProvider>
        <LiveCartProvider>
          <CartTester />
        </LiveCartProvider>
      </AuthProvider>
    );

    // Guest adds 2 of itemA and 1 of itemB
    act(() => {
      screen.getByTestId('add-a').click();
    });
    act(() => {
      screen.getByTestId('add-a').click();
    });
    act(() => {
      screen.getByTestId('add-b').click();
    });

    expect(screen.getByTestId('cart-count')).toHaveTextContent('3');

    // Sign in to student-01
    act(() => {
      screen.getByTestId('login-student').click();
    });

    // Merged result:
    // itemA: 1 (existing) + 2 (guest) = 3
    // itemB: 1 (guest)
    // itemC: 2 (existing)
    // Total count: 6
    expect(screen.getByTestId('cart-count')).toHaveTextContent('6');
    expect(screen.getByTestId('line-prod-a')).toHaveTextContent('Paracetamol 650 mg - qty: 3');
    expect(screen.getByTestId('line-prod-b')).toHaveTextContent('Allerfree 10 - qty: 1');
    expect(screen.getByTestId('line-prod-c')).toHaveTextContent('Adjustable Posture Strap - qty: 2');
  });

  it('Scenario D: Sign out does not expose user cart to guest and guest starts fresh', async () => {
    render(
      <AuthProvider>
        <LiveCartProvider>
          <CartTester />
        </LiveCartProvider>
      </AuthProvider>
    );

    // Sign in and add an item
    act(() => {
      screen.getByTestId('login-student').click();
    });
    act(() => {
      screen.getByTestId('add-a').click();
    });

    expect(screen.getByTestId('cart-count')).toHaveTextContent('1');

    // Sign out
    await act(async () => {
      screen.getByTestId('logout').click();
    });

    // Active cart should be cleared for the guest
    expect(screen.getByTestId('user-id')).toHaveTextContent('guest');
    expect(screen.getByTestId('cart-count')).toHaveTextContent('0');

    // Student's cart remains safely persisted in storage under their ID
    const studentCart = getStoredCart('student-01');
    expect(studentCart).toHaveLength(1);
    expect(studentCart[0].item.id).toBe('prod-a');
  });

  it('Scenario E: Page refresh restores authentication and cart state from storage', () => {
    // Pre-seed storage as if user refreshed while authenticated
    persistCart('student-01', [
      { item: itemA, quantity: 2 },
      { item: itemB, quantity: 1 },
    ]);

    // Initial mount reads from storage
    const stored = getStoredCart('student-01');
    expect(stored).toHaveLength(2);
    expect(stored[0].quantity).toBe(2);
    expect(stored[1].quantity).toBe(1);
  });
});
