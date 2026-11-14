import React, { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { LiveCatalogItem } from '../types/workflowTypes';
import { useAuth } from './AuthContext';

export interface LiveCartLine { item: LiveCatalogItem; quantity: number }
interface CartContextValue { lines: LiveCartLine[]; add: (item: LiveCatalogItem) => void; setQuantity: (id: string, quantity: number) => void; clear: () => void }
const CartContext = createContext<CartContextValue | null>(null);
const CART_STORAGE_KEY = 'sk_live_cart';

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

function getStoredCart(userId: string | null): LiveCartLine[] {
  if (isTestEnv || typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(`${CART_STORAGE_KEY}_${userId ?? 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistCart(userId: string | null, lines: LiveCartLine[]) {
  if (isTestEnv || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${CART_STORAGE_KEY}_${userId ?? 'guest'}`, JSON.stringify(lines));
  } catch {
    /* sessionStorage unavailable */
  }
}

export function LiveCartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [lines, setLines] = useState<LiveCartLine[]>(() => getStoredCart(user?.id ?? null));
  const previousUser = useRef<string | null>(user?.id || null);

  useEffect(() => {
    if (previousUser.current !== (user?.id || null)) {
      setLines(getStoredCart(user?.id ?? null));
      previousUser.current = user?.id || null;
    }
  }, [user?.id]);

  useEffect(() => {
    persistCart(user?.id ?? null, lines);
  }, [lines, user?.id]);

  const add = (item: LiveCatalogItem) => {
    if (item.requiresPrescription || (item.kind === 'product' && item.stock < 1)) return;
    setLines(previous => {
      const line = previous.find(entry => entry.item.id === item.id);
      const maximum = item.kind === 'product' ? Math.min(10, item.stock) : 1;
      return line ? previous.map(entry => entry.item.id === item.id ? { item, quantity: Math.min(entry.quantity + 1, maximum) } : entry) : [...previous, { item, quantity: 1 }];
    });
  };

  const setQuantity = (id: string, quantity: number) => {
    if (!Number.isInteger(quantity) || quantity < 0) return;
    setLines(previous => previous.map(entry => entry.item.id === id ? { ...entry, quantity: Math.min(quantity, entry.item.kind === 'product' ? Math.min(entry.item.stock, 10) : 1) } : entry).filter(entry => entry.quantity > 0));
  };

  const clear = () => {
    setLines([]);
    persistCart(user?.id ?? null, []);
  };

  return <CartContext.Provider value={{ lines, add, setQuantity, clear }}>{children}</CartContext.Provider>;
}
export function useLiveCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useLiveCart must be used inside LiveCartProvider');
  return context;
}
/**
 * Items in the cart, for a count badge in a shared frame (the student web shell).
 * Outside a LiveCartProvider there is no cart, so the count is 0 and no badge shows.
 */
/** The cart when a LiveCartProvider is mounted, else null (a board drawn on its own, tests). */
export function useOptionalLiveCart(): CartContextValue | null {
  return useContext(CartContext);
}

export function useLiveCartCount(): number {
  const context = useContext(CartContext);
  return context ? context.lines.reduce((sum, line) => sum + line.quantity, 0) : 0;
}
