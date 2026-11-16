/**
 * Mobile 2.0 (canvas page 9, approved 2026-10-21): the pieces every M2 board
 * shares, built once here so later packages reuse them. See
 * design/screens/mobile-2-supersedes.md for the colour to token map.
 */
export { Gradient,  } from './Gradient';
;
export { M2_NAV_CLEARANCE, PillNav, PILL_NAV, PILL_NAV_HEIGHT } from './PillNav';
export type { PillNavKey,   } from './PillNav';
export { ServiceRail } from './ServiceRail';
export type { ServiceTile } from './ServiceRail';
export { HeroCarousel } from './HeroCarousel';
export type { HeroSlide,  } from './HeroCarousel';
export { GradientHeroCard } from './GradientHeroCard';
;
export {
  cardLabel, LiftCard, M2Card, M2Header, M2Heading, M2SearchField, M2SectionHead, M2_BOTTOM_SPACE, NotYetTile, RoundButton, SoftIcon, SoftTileGrid,
  m2Text, useLift, webAttrs,
} from './M2Parts';
export type {  PressState, SoftTileItem } from './M2Parts';
;
export { SosButton } from './M2SosButton';
export { M2EmptyState, M2ListRow, M2ProductCard } from './M2Blocks';
;
export { M2HeaderSos, M2SosProvider,  } from './m2Sos';
export { GlossTile, HeroButton, M2HeroPanel, M2Note, M2Pill, M2StatCard } from './M2Surfaces';
;
export { M2Table, M2Tabs, M2Timeline, M2TimerRing, m2TableText } from './M2Structure';
export type { M2Tab, M2TableColumn, M2TimelineItem } from './M2Structure';
export {  layoutFor, M2Grid,  M2Responsive, M2WideColumn, useM2Layout } from './m2Layout';
export { M2Screen } from './M2Screen';
export type {  M2Layout } from './m2Layout';
export { SERVICE_HUES, NAVY_STOPS, ORB_STOPS, heroStops, tileStops } from './servicePalette';
export type {  ServiceHue } from './servicePalette';
export { M2ActiveProvider, floatTransform, useAmbientMotion, useAutoAdvance, useLoop, useOnScreen,  } from './m2Motion';
;
export { useOwnPhoneChrome } from '../navigation/BoardHeader';
export { ProgressRing,  } from './ProgressRing';
;
export { M2Callout, M2Countdown, M2EdgeCard, M2ListLine, M2PageHero, M2Tile3d, M2Timeline as M2ConsentTimeline,  } from './M2Tier1';
export type {   M2TimelineItem as M2ConsentTimelineItem,  TileHue3d } from './M2Tier1';
