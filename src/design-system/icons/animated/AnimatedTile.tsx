import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { color, motion, radius } from '../../theme';
import { useReducedMotion } from '../../motion';
import { Gradient } from '../../m2/Gradient';
import { SERVICE_HUES, tileStops, type ServiceHue } from '../../m2/servicePalette';

/**
 * The tile behind an animated icon (`variant="3d"`): a round gradient orb in
 * the service hue, the same shape as <Icon3d> and the Ayush mark. Founder
 * decision, 2026-11-15: flat icons on gradients, no 3D. So there is no gloss,
 * no tilt and no ground shadow; the orb only presses in when touched, and
 * holds still under reduced motion.
 */
export type TileHue = ServiceHue | 'danger';

/** The orb's share of its box, and the icon's share of the orb (matches <Icon3d>). */
const TILE_RATIO = 0.86;
const GLYPH_RATIO = 0.5;
const ORB_LIGHT = { x: 0.35, y: 0.3 };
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
  const { stops, deep } = tileColours(hue);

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
      <Animated.View style={[{ width: tile, height: tile, borderRadius: radius.full, overflow: 'hidden' }, { transform: [{ scale: press }] }]}>
        <Gradient colors={stops} radial={ORB_LIGHT} style={[StyleSheet.absoluteFill, { borderRadius: radius.full }]} />
        <View style={styles.glyph}>{children(tile * GLYPH_RATIO, deep)}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  glyph: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
