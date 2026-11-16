export interface ModuleStore<T> {
  /** Get current state snapshot */
  get: () => T;
  /** Update state (partial object or updater function) */
  set: (updater: Partial<T> | ((prev: T) => T)) => void;
  /** Subscribe to state changes */
  subscribe: (listener: () => void) => () => void;
  /** Reset store to initial state */
  reset: () => void;
}

/**
 * Creates a light, typed observable store for module state.
 * Implements P59 Reactive State specifications.
 */
export function createModuleStore<T>(initialState: T): ModuleStore<T> {
  let state = initialState;
  const listeners = new Set<() => void>();

  return {
    get: () => state,
    set: (updater) => {
      const nextState =
        typeof updater === 'function'
          ? (updater as (prev: T) => T)(state)
          : { ...state, ...updater };

      if (!Object.is(state, nextState)) {
        state = nextState;
        listeners.forEach((listener) => listener());
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => {
      state = initialState;
      listeners.forEach((listener) => listener());
    },
  };
}
