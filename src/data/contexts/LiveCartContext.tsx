import React, { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { LiveCatalogItem } from '../types/workflowTypes';
import { useAuth } from './AuthContext';

export interface LiveCartLine {
  item: LiveCatalogItem;
  quantity: number;
}

interface CartContextValue {
  lines: LiveCartLine[];
  add: (item: LiveCatalogItem) => void;
  setQuantity: (id: string, quantity: number) => void;
  clear: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);
const CART_STORAGE_PREFIX = 'sk_live_cart';

const memoryFallback = new Map<string, string>();

function getStorage(): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
} {
  if (typeof window !== 'undefined') {
    try {
      if (window.localStorage) {
        window.localStorage.setItem('__sk_probe__', '1');
        window.localStorage.removeItem('__sk_probe__');
        return window.localStorage;
      }
    } catch {
      /* localStorage disabled or quota exceeded */
    }
    try {
      if (window.sessionStorage) return window.sessionStorage;
    } catch {
      /* sessionStorage disabled */
    }
  }
  return {
    getItem: (key: string) => memoryFallback.get(key) ?? null,
    setItem: (key: string, val: string) => { memoryFallback.set(key, val); },
    removeItem: (key: string) => { memoryFallback.delete(key); },
  };
}

export function getStoredCart(userId: string | null): LiveCartLine[] {
  const storage = getStorage();
  try {
    const raw = storage.getItem(`${CART_STORAGE_PREFIX}_${userId ?? 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistCart(userId: string | null, lines: LiveCartLine[]): void {
  const storage = getStorage();
  try {
    storage.setItem(`${CART_STORAGE_PREFIX}_${userId ?? 'guest'}`, JSON.stringify(lines));
  } catch {
    /* storage unavailable */
  }
}

export function clearStoredCart(userId: string | null): void {
  const storage = getStorage();
  try {
    storage.removeItem(`${CART_STORAGE_PREFIX}_${userId ?? 'guest'}`);
  } catch {
    /* storage unavailable */
  }
}

/** Resets all in-memory fallback stores (useful for test isolation). */
export function resetLiveCartMemory(): void {
  memoryFallback.clear();
}

/**
 * Merges guest cart lines into an authenticated user's cart lines.
 *
 * Requirements:
 * - If an item exists in both carts, combine quantities up to the item's maximum stock (or 10 for products, 1 for services).
 * - Avoid duplicate entries.
 * - Retain accurate pricing and items.
 * - Preserve all existing user cart items.
 */
export function mergeCarts(userLines: LiveCartLine[], guestLines: LiveCartLine[]): LiveCartLine[] {
  if (!guestLines.length) return userLines;
  if (!userLines.length) return guestLines;

  const map = new Map<string, LiveCartLine>();

  // Populate map with existing authenticated user lines
  for (const line of userLines) {
    map.set(line.item.id, { ...line });
  }

  // Merge guest lines
  for (const line of guestLines) {
    const existing = map.get(line.item.id);
    if (existing) {
      const max = line.item.kind === 'product' ? Math.min(line.item.stock, 10) : 1;
      const combinedQty = Math.min(existing.quantity + line.quantity, max);
      map.set(line.item.id, {
        item: line.item,
        quantity: combinedQty,
      });
    } else {
      map.set(line.item.id, { ...line });
    }
  }

  return Array.from(map.values());
}

export function LiveCartProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const currentUserId = user?.id ?? null;
  const previousUserId = useRef<string | null>(currentUserId);

  // Initialize lines from storage for the active user / guest
  const [lines, setLines] = useState<LiveCartLine[]>(() => getStoredCart(currentUserId));

  // Keep a ref to the latest lines to prevent stale closures during rapid state changes
  const linesRef = useRef<LiveCartLine[]>(lines);
  linesRef.current = lines;

  useEffect(() => {
    const prevId = previousUserId.current;
    if (prevId === currentUserId) return;

    // Transition 1: Guest -> Authenticated (Sign-In)
    if (!prevId && currentUserId) {
      const storedGuest = getStoredCart(null);
      // Use stored guest lines or fallback to in-memory lines from the guest session
      const guestLines = storedGuest.length > 0 ? storedGuest : linesRef.current;
      const userLines = getStoredCart(currentUserId);

      const merged = mergeCarts(userLines, guestLines);
      setLines(merged);
      persistCart(currentUserId, merged);
      clearStoredCart(null); // Clean up guest cart so it doesn't linger
    }
    // Transition 2: Authenticated -> Guest (Sign-Out)
    else if (prevId && !currentUserId) {
      // Ensure the logged-out user's cart is NOT exposed to the next guest or user
      clearStoredCart(null);
      setLines([]);
    }
    // Transition 3: User A -> User B (Account Switch)
    else if (prevId && currentUserId && prevId !== currentUserId) {
      const newUserLines = getStoredCart(currentUserId);
      setLines(newUserLines);
    }

    previousUserId.current = currentUserId;
  }, [currentUserId]);

  // Persist current lines whenever they change or active user changes,
  // but only when auth status is resolved (prevents overwriting during session hydration)
  useEffect(() => {
    if (status === 'loading') return;
    persistCart(currentUserId, lines);
  }, [lines, currentUserId, status]);

  const add = (item: LiveCatalogItem) => {
    if (item.requiresPrescription || (item.kind === 'product' && item.stock < 1)) return;
    setLines((previous) => {
      const line = previous.find((entry) => entry.item.id === item.id);
      const maximum = item.kind === 'product' ? Math.min(10, item.stock) : 1;
      return line
        ? previous.map((entry) =>
            entry.item.id === item.id ? { item, quantity: Math.min(entry.quantity + 1, maximum) } : entry
          )
        : [...previous, { item, quantity: 1 }];
    });
  };

  const setQuantity = (id: string, quantity: number) => {
    if (!Number.isInteger(quantity) || quantity < 0) return;
    setLines((previous) =>
      previous
        .map((entry) =>
          entry.item.id === id
            ? {
                ...entry,
                quantity: Math.min(
                  quantity,
                  entry.item.kind === 'product' ? Math.min(entry.item.stock, 10) : 1
                ),
              }
            : entry
        )
        .filter((entry) => entry.quantity > 0)
    );
  };

  const clear = () => {
    setLines([]);
    clearStoredCart(currentUserId);
  };

  return (
    <CartContext.Provider value={{ lines, add, setQuantity, clear }}>
      {children}
    </CartContext.Provider>
  );
}

export function useLiveCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useLiveCart must be used inside LiveCartProvider');
  return context;
}

/** The cart when a LiveCartProvider is mounted, else null (a board drawn on its own, tests). */
export function useOptionalLiveCart(): CartContextValue | null {
  return useContext(CartContext);
}

export function useLiveCartCount(): number {
  const context = useContext(CartContext);
  return context ? context.lines.reduce((sum, line) => sum + line.quantity, 0) : 0;
}
