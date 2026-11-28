import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { color, motion } from '../../theme';
import { useReducedMotion } from '../../motion';
import { SERVICE_HUES, tileStops, type ServiceHue } from '../../m2/servicePalette';

/**
 * The holder of an animated icon (`variant="3d"`). Founder decision,
 * 2026-11-27: no circle or disc behind an icon on a card, the icon alone. So
 * the drawing sits straight on the card in the service hue's deep ink; it
 * only presses in when touched, and holds still under reduced motion.
 */
export type TileHue = ServiceHue | 'danger';

/** The press-in area's share of its box, and the icon's share of that area. */
const TILE_RATIO = 0.86;
const GLYPH_RATIO = 0.78;
const PRESS_SCALE = 0.94;

export function tileColours(hue: TileHue): { stops: readonly string[]; deep: string } {
  if (hue === 'danger') return { stops: [color.dangerFill, color.dangerFill], deep: color.dangerFill };
  return { stops: tileStops(hue), deep: SERVICE_HUES[hue].deep };
}

const useNativeDriver = Platform.OS !== 'web';

export function AnimatedTile({ size, hue, children }: { size: number; hue: TileHue; children: (glyph: number, deep: string) => React.ReactNode }): React.ReactElement {
  const reduced = useReducedMotion();
  const press = useRef(new Animated.Value(1)).current;
  // The tile's host node (a DOM element on web), for pointer tracking.
  const [node, setNode] = useState<unknown>(null);
  const tile = size * TILE_RATIO;
  const { deep } = tileColours(hue);

  const to = (value: Animated.Value, toValue: number) =>
    Animated.timing(value, { toValue, duration: motion.duration.fast, useNativeDriver }).start();
  const settle = () => to(press, 1);

  // Web: press in while the pointer is down on the orb's control (or the orb).
  useEffect(() => {
    if (Platform.OS !== 'web' || reduced) return undefined;
    const el = node;
    if (!(typeof HTMLElement !== 'undefined' && el instanceof HTMLElement)) return undefined;
    const target = el.closest<HTMLElement>('a, button, [role="button"], [role="link"]') ?? el;
    const down = () => to(press, PRESS_SCALE);
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointerup', settle);
    target.addEventListener('pointerleave', settle);
    return () => {
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointerup', settle);
      target.removeEventListener('pointerleave', settle);
    };
    // The handlers only touch an Animated value that lives as long as the orb.
  }, [reduced, node]);

  useEffect(() => { if (reduced) settle(); }, [reduced]);

  const touch = Platform.OS !== 'web' && !reduced
    ? { onTouchStart: () => to(press, PRESS_SCALE), onTouchEnd: settle, onTouchCancel: settle }
    : {};

  return (
    <View ref={setNode} style={[styles.box, { width: size, height: size }]} {...touch}>
      <Animated.View style={[{ width: tile, height: tile }, { transform: [{ scale: press }] }]}>
        <View style={styles.glyph}>{children(tile * GLYPH_RATIO, deep)}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  glyph: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
