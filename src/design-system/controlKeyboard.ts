import { useRef } from 'react';
import type React from 'react';
import { Platform, Pressable } from 'react-native';

type KeyEvent = Pick<React.KeyboardEvent, 'key' | 'repeat' | 'preventDefault'>;
type ControlRef = React.ElementRef<typeof Pressable>;
export interface RadioKeyboardProps {
  ref?: (node: ControlRef | null) => void;
  tabIndex?: 0 | -1;
  onKeyDown?: (event: KeyEvent) => void;
}

/** RN Web handles Enter for these roles, but only button roles get Space. */
export function spaceSelection(select: () => void, disabled: boolean) {
  return Platform.OS === 'web' ? {
    onKeyDown: (event: KeyEvent) => {
      if (event.key !== ' ') return;
      event.preventDefault();
      if (!disabled && !event.repeat) select();
    },
  } : {};
}

/** One tab stop, Space selection and wrapped arrow selection/focus on web. */
export function useRadioKeyboard<T extends string>(values: readonly T[], current: T | null,
                                                   select: (value: T) => void, disabled = false) {
  const refs = useRef(new Map<T, ControlRef>());
  const selected = values.findIndex(value => value === current);
  const tabStop = selected < 0 ? 0 : selected;
  return (value: T): RadioKeyboardProps => {
    if (Platform.OS !== 'web') return {};
    const index = values.indexOf(value);
    return {
      ref: node => { if (node) refs.current.set(value, node); else refs.current.delete(value); },
      tabIndex: !disabled && index === tabStop ? 0 : -1,
      onKeyDown: event => {
        if (event.key === ' ') {
          event.preventDefault();
          if (!disabled && !event.repeat) select(value);
          return;
        }
        const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
          : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
        if (!delta) return;
        event.preventDefault();
        if (disabled || !values.length) return;
        const next = values[(index + delta + values.length) % values.length];
        if (next === undefined) return;
        select(next);
        refs.current.get(next)?.focus();
      },
    };
  };
}
