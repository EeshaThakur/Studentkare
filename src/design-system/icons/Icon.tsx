// Student Kare icons — the ONLY way screens draw icons.
// Data comes from ./generated/skIconData.ts (run `node scripts/icons/build-icons.mjs`).
// Web/react-native-web build: renders DOM <svg>. Native build: see Icon.native.tsx (react-native-svg).
import React from 'react';
import { skIcons, skIcons3d, skGlyphs, skIllustrations, skBrandLogo, type SkIconName, type SkIcon3dName, type SkGlyphName, type SkIllustrationName } from './generated/skIconData';

type A11y = {
  /** Accessible name. Leave empty when the icon sits next to visible text — it is then hidden from screen readers. */
  label?: string;
  style?: React.CSSProperties;
  className?: string;
  testID?: string;
};

const a11y = (label?: string) =>
  label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const, focusable: 'false' as const };

export interface IconProps extends A11y {
  name: SkIconName;
  /** px, default 24. Hit areas are the parent's job (min 44 px). */
  size?: number;
  /** Any token value, e.g. var(--sk-color-action). Defaults to currentColor. */
  color?: string;
  /** Line icons only. Designs use 1.6–2.4; default 2. */
  strokeWidth?: number;
}

/** 24 px line / solid icon. */
export function Icon({ name, size = 24, color = 'currentColor', strokeWidth = 2, label, style, className, testID }: IconProps) {
  const def = skIcons[name];
  if (!def) {
    if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) console.error(`[Icon] unknown icon "${String(name)}"`);
    return null;
  }
  const line = def.mode === 'line';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={line ? 'none' : color}
      stroke={line ? color : 'none'}
      strokeWidth={line ? strokeWidth : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, ...style }}
      className={className}
      data-testid={testID}
      data-icon={name}
      {...a11y(label)}
    >
      {label ? <title>{label}</title> : null}
      {def.els.map(([tag, attrs], i) => React.createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}

function Raw({ svg, size, width = size, height = size, label, style, className, testID, kind, name }: A11y & { svg: string; size: number; width?: number; height?: number; kind: string; name: string }) {
  // Gradient and clip ids are made unique per instance: the same artwork drawn twice
  // (e.g. a hidden phone header and the sidebar) would otherwise share ids, and a
  // url(#id) that resolves into a display:none copy paints nothing.
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  // Artwork is generated from the design files at build time (trusted, no user input).
  const html = svg.replace(/\bid="([^"]+)"/g, `id="$1-${uid}"`).replace(/url\(#([^)]+)\)/g, `url(#$1-${uid})`).replace(/<svg\b([^>]*?)\swidth="[^"]*"/, '<svg$1').replace(/<svg\b([^>]*?)\sheight="[^"]*"/, '<svg$1')
    .replace('<svg', `<svg width="${width}" height="${height}"`);
  return (
    <span
      style={{ display: 'inline-flex', width, height, flexShrink: 0, ...style }}
      className={className}
      data-testid={testID}
      data-icon={`${kind}:${name}`}
      {...a11y(label)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export interface Icon3dProps extends A11y {
  name: SkIcon3dName;
  /** px, default 72. */
  size?: number;
  /** Keeps the hover motion running (e.g. a new alert). Stops under prefers-reduced-motion. */
  live?: boolean;
}

/** Glossy 3D icon tile. Use only where the design shows one. */
/**
 * The colour of each tile family (the `--pN` at the end of a tile's name), as
 * a light and a deep stop from the service palette.
 */
const ORB_PALETTES: Readonly<Record<string, readonly [string, string]>> = {
  p1: ['var(--sk-color-service-rose)', 'var(--sk-color-service-rose-deep)'],
  p2: ['var(--sk-color-service-amber)', 'var(--sk-color-service-amber-deep)'],
  p3: ['var(--sk-color-service-orange)', 'var(--sk-color-service-orange-deep)'],
  p4: ['var(--sk-color-service-indigo)', 'var(--sk-color-brand-navy-light)'],
  p5: ['var(--sk-color-service-green)', 'var(--sk-color-service-green-deep)'],
};

/** "vault-alt--p4" is the line icon "vault-alt" in palette "p4". */
function orbParts(name: SkIcon3dName): { icon: SkIconName; palette: string } {
  const [icon, palette = 'p4'] = String(name).split('--');
  return { icon: icon as SkIconName, palette };
}

/** How much of its box the orb fills (the old tile left room for its shadow). */
const ORB_FILL = 0.86;
const ORB_GLYPH = 0.5;
const ORB_INK = 'var(--sk-color-on-hero)';

/**
 * An icon tile, drawn as a round gradient orb with a white line icon: the same
 * shape as the Ayush mark. Founder decision, 2026-11-15: flat icons on
 * gradients everywhere, no 3D tiles. The names are unchanged (briefs and
 * check-icons still refer to them); `live` is kept for callers and no longer
 * animates anything.
 */
export function Icon3d({ name, size = 72, label, style, className, testID }: Icon3dProps) {
  if (!skIcons3d[name]) return null;
  const { icon, palette } = orbParts(name);
  const [light, deep] = ORB_PALETTES[palette] ?? ORB_PALETTES.p4;
  const orb = Math.round(size * ORB_FILL);
  const glyph = Math.round(orb * ORB_GLYPH);
  const def = skIcons[icon];
  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, flexShrink: 0, ...style }}
      className={className}
      data-testid={testID}
      data-icon={`3d:${name}`}
      {...a11y(label)}
    >
      <span style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: orb, height: orb,
        borderRadius: '50%', backgroundColor: deep, backgroundImage: `radial-gradient(circle at 35% 30%, ${light} 0%, ${deep} 58%, ${deep} 100%)`,
      }}>
        {/* Drawn here, without its own data-icon, so the tile counts as one icon and not two. */}
        {def ? (
          <svg width={glyph} height={glyph} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
            fill={def.mode === 'line' ? 'none' : ORB_INK} stroke={def.mode === 'line' ? ORB_INK : 'none'}
            strokeWidth={def.mode === 'line' ? 2 : undefined} strokeLinecap="round" strokeLinejoin="round">
            {def.els.map(([tag, attrs], i) => React.createElement(tag, { key: i, ...attrs }))}
          </svg>
        ) : null}
      </span>
    </span>
  );
}

export interface GlyphProps extends A11y { name: SkGlyphName; size?: number }
/** Small badges and glyphs that are not on the 24 px grid. */
export function Glyph({ name, size = 24, ...rest }: GlyphProps) {
  const svg = skGlyphs[name];
  if (!svg) return null;
  return <Raw svg={svg} size={size} kind="glyph" name={name} {...rest} />;
}

export interface IllustrationProps extends A11y {
  name: SkIllustrationName;
  /** px for a square box, default 120. */
  size?: number;
  /** px; override `size` for art that is not square (e.g. 300×280 hero art). The drawing keeps its aspect ratio. */
  width?: number;
  height?: number;
  /**
   * Drops the drawing's own words and numbers (`<text>`), keeping the shapes. For canvas art
   * whose lettering is not true for the product, e.g. board prices the server does not charge.
   */
  withoutText?: boolean;
}

/** Removes every `<text>` element from canvas artwork. */
const stripSvgText = (svg: string): string => svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, '');

/** Inline SVG illustration from the canvas (decorative unless you pass a label). */
export function Illustration({ name, size = 120, withoutText = false, ...rest }: IllustrationProps) {
  const svg = skIllustrations[name];
  if (!svg) return null;
  return <Raw svg={withoutText ? stripSvgText(svg) : svg} size={size} kind="illustration" name={name} {...rest} />;
}

/** The Student Kare shield. Pair with the wordmark text "Student Kare" ("Kare" in Georgia italic). */
export function BrandLogo({ size = 24, label = 'Student Kare', ...rest }: A11y & { size?: number }) {
  return <Raw svg={skBrandLogo} size={size} kind="brand" name="studentkare-logo" label={label} {...rest} />;
}

export type { SkIconName, SkIcon3dName, SkGlyphName, SkIllustrationName };
