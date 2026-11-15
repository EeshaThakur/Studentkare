// Native build of <Icon>. Requires react-native-svg.
// Same props and names as Icon.tsx so screens import from one place.
import React from 'react';
import Svg, { Path, Circle, Rect, Line, Polyline, Polygon, Ellipse, SvgXml, Defs, RadialGradient, Stop, G } from 'react-native-svg';
import { color as themeColor } from '../theme';
import { skIcons, skIcons3d, skGlyphs, skIllustrations, skBrandLogo, type SkIconElement, type SkIconName, type SkIcon3dName, type SkGlyphName, type SkIllustrationName } from './generated/skIconData';

const camel = (o: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), v]));

function shape([tag, attrs]: SkIconElement, key: number) {
  const p = camel(attrs);
  switch (tag) {
    case 'path': return <Path key={key} {...p} />;
    case 'circle': return <Circle key={key} {...p} />;
    case 'rect': return <Rect key={key} {...p} />;
    case 'line': return <Line key={key} {...p} />;
    case 'polyline': return <Polyline key={key} {...p} />;
    case 'polygon': return <Polygon key={key} {...p} />;
    case 'ellipse': return <Ellipse key={key} {...p} />;
  }
}

/** Labelled → announced as an image; unlabelled → hidden from screen readers (it sits next to visible text). */
const a11y = (label?: string) => (label
  ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label }
  : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const });

export function Icon({ name, size = 24, color = themeColor.text, strokeWidth = 2, label }: { name: SkIconName; size?: number; color?: string; strokeWidth?: number; label?: string }) {
  const def = skIcons[name];
  if (!def) return null;
  const line = def.mode === 'line';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={line ? 'none' : color} stroke={line ? color : 'none'}
      strokeWidth={line ? strokeWidth : undefined} strokeLinecap="round" strokeLinejoin="round" {...a11y(label)}>
      {def.els.map(shape)}
    </Svg>
  );
}
/** The colour of each tile family (the `--pN` in a tile's name): light and deep stops (see Icon.tsx). */
const ORB_PALETTES: Readonly<Record<string, readonly [string, string]>> = {
  p1: [themeColor.serviceRose, themeColor.serviceRoseDeep],
  p2: [themeColor.serviceAmber, themeColor.serviceAmberDeep],
  p3: [themeColor.serviceOrange, themeColor.serviceOrangeDeep],
  p4: [themeColor.serviceIndigo, themeColor.brandNavyLight],
  p5: [themeColor.serviceGreen, themeColor.serviceGreenDeep],
};
const ORB_FILL = 0.86;

/** An icon tile as a round gradient orb with a white line icon (founder decision 2026-11-15; see Icon.tsx). */
export function Icon3d({ name, size = 72, label }: { name: SkIcon3dName; size?: number; label?: string; live?: boolean }) {
  const id = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!skIcons3d[name]) return null;
  const [iconName, palette = 'p4'] = String(name).split('--');
  const def = skIcons[iconName as SkIconName];
  const [light, deep] = ORB_PALETTES[palette] ?? ORB_PALETTES.p4;
  // A 48-unit box: the orb is centred in it, and the 24-unit icon is centred in the orb.
  const radius = 24 * ORB_FILL;
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" {...a11y(label)}>
      <Defs>
        <RadialGradient id={`orb${id}`} cx="35%" cy="30%" r="75%">
          <Stop offset="0" stopColor={light} />
          <Stop offset="0.58" stopColor={deep} />
          <Stop offset="1" stopColor={deep} />
        </RadialGradient>
      </Defs>
      <Circle cx={24} cy={24} r={radius} fill={`url(#orb${id})`} />
      {def ? (
        <G transform="translate(13.7 13.7) scale(0.86)" fill={def.mode === 'line' ? 'none' : themeColor.onHero} stroke={def.mode === 'line' ? themeColor.onHero : 'none'}
          strokeWidth={def.mode === 'line' ? 2 : undefined} strokeLinecap="round" strokeLinejoin="round">
          {def.els.map(shape)}
        </G>
      ) : null}
    </Svg>
  );
}
export function Glyph({ name, size = 24, label }: { name: SkGlyphName; size?: number; label?: string }) {
  const xml = skGlyphs[name];
  return xml ? <SvgXml xml={xml} width={size} height={size} {...a11y(label)} /> : null;
}
/** `withoutText` drops the drawing's own lettering (see Icon.tsx). */
export function Illustration({ name, size = 120, width = size, height = size, label, withoutText = false }: { name: SkIllustrationName; size?: number; width?: number; height?: number; label?: string; withoutText?: boolean }) {
  const xml = skIllustrations[name];
  if (!xml) return null;
  return <SvgXml xml={withoutText ? xml.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, '') : xml} width={width} height={height} {...a11y(label)} />;
}
export function BrandLogo({ size = 24, label = 'Student Kare' }: { size?: number; label?: string }) {
  return <SvgXml xml={skBrandLogo} width={size} height={size} {...a11y(label)} />;
}
export type { SkIconName, SkIcon3dName, SkGlyphName, SkIllustrationName };
