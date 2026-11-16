/**
 * Studentkare design system — the core set from DESIGN.md §4, built on the
 * generated tokens and React Native primitives so one source serves web and
 * native. Overlays (sheet, side panel, confirm dialog) and inline validation
 * are web DOM components with the same API everywhere on web (overlays/,
 * feedback/); the Sheet has a native twin in Sheet.native.tsx.
 *
 * Web console layer (clinician shell, data tables, overlays, Sk* primitives): built
 * on design-system.css. Its Note/Skeleton/Toast are exported as SkNote/SkSkeleton/SkToast
 * so they never shadow the cross-platform ones above. Guide: DESIGN.md §4.
 */
export { Button } from './Button';
;
export { TextField } from './TextField';
;
export { Card, Eyebrow, Note } from './Surfaces';
export type {   NoteTone } from './Surfaces';
export { Stepper } from './Stepper';
export { ProgressRing } from './ProgressRing';
;
export { SwitchRow } from './SwitchRow';
export { RadioGroup } from './RadioGroup';
;
;
;
export { EmptyState, ErrorState, OfflineBanner, Skeleton, StateScreen, useOnline } from './States';
;
export {  CrisisLinks, EMERGENCY_NUMBER, TELE_MANAS_NUMBER } from './CrisisLinks';
export { Checkbox, Chip } from './Controls';
;
export { CodeInput, PhoneInput, Select } from './Inputs';
;
export { ListRow } from './ListRow';
;
export { Toast } from './Toast';
;
export { Banner } from './Banner';
;
export { Accordion,  } from './Accordion';
;
export { StarRating } from './StarRating';
;
export { StepDiagram } from './StepDiagram';
;
export { FormField } from './feedback/FormField';
;
export { Sheet } from './Sheet';
;
export { Overlay } from './overlays/Overlay';
;
export { ConfirmDialog } from './overlays/ConfirmDialog';
export type {   ConfirmIcon } from './overlays/ConfirmDialog';
export { SheetOption } from './overlays/SheetOption';
;
export { Table } from './Table';
;
export { SourceBadge, VerifiedBadge } from './Moments';
;
export { ResultMomentCard, ResultMomentScreen } from './ResultMoment';
export type {    ResultMomentCardProps,   } from './ResultMoment';
export { Rise, useReducedMotion,   bezierFromToken } from './motion';
export { TabBar } from './navigation/TabBar';
export type { TabBarItem,  } from './navigation/TabBar';
export { PhoneHeader } from './navigation/PhoneHeader';
;
export { usePhoneFrame, PHONE_FRAME_QUERY } from './navigation/usePhoneFrame';

// ---- web console layer ----
import './design-system.css';

;
;
export {
  StatusPill,
  SkButton,
  SkCard,
  Note as SkNote,
  Avatar,
  Skeleton as SkSkeleton,
  
  
  Toast as SkToast,
  DestinationButton,
} from './primitives';
export type { SkTone } from './primitives';
export {     TeamAccountBadge } from './console-shell/ConsoleShell';
;
export { ClinicianShell } from './clinician-shell/ClinicianShell';
;
export type { ClinicianNavId } from './clinician-shell/clinicianNav';
;
;
;
;
export { CampusShell } from './campus-shell/CampusShell';
export type {  CampusScopeOption,  } from './campus-shell/CampusShell';
export {  CAMPUS_NAV_ITEMS } from './campus-shell/campusNav';
export type {  CampusNavId,  } from './campus-shell/campusNav';
export { StatRow, DataTable } from './data/DataTable';
export type {
  Stat,   DataTableColumn, DataTableRow, DataTableCell, CellTone,  
} from './data/DataTable';
export { ConsoleTablePage, ConsolePageHeader, ConsoleEmptyState, ConsoleErrorState, ConsoleLoadingState } from './console/ConsoleTablePage';
export type {
  ConsoleTablePageProps,  ConsoleTableStatus,   
     ConsoleEmpty, ConsoleError, 
} from './console/ConsoleTablePage';
;
;
export { Drawer } from './overlays/Drawer';
;
export { Tabs } from './navigation/Tabs';
;
