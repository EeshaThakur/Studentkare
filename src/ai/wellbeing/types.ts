export type ContentKind = 'GUIDANCE' | 'SUGGESTION' | 'ACTIVITY' | 'NUTRITION';

export interface AdvisorContent {
  id: string;
  kind: ContentKind;
  titleEn: string;
  bodyEn: string;
  titleTe?: string;
  bodyTe?: string;
  source: string;
  /** Release gate: content without an explicit advisor sign-off does NOT render. */
  advisorApproved: boolean;
  version: string;
  approvedAt?: string;
}

export interface ReferenceRange {
  code: string;
  display: string;
  unit: string;
  typicalRange: string;
  source: string;
  version: string;
  advisorApproved: boolean;
  /** Body metric (weight/BMI/body-fat/waist) — shown only if clinician-recorded, never as a target. */
  isBodyMetric: boolean;
}

interface ProvenanceNote {
  sourceType: string;
  facility?: string;
  takenOn?: string;
}

export interface ValueRestatement {
  display: string;
  value: string | number;
  unit: string;
  referenceRange: string;
  /** Plain-language meaning of the measure — never a diagnosis or prediction. */
  plainLanguage: string;
  provenance: ProvenanceNote;
  isBodyMetric: boolean;
  /** Deterministic out-of-range check only. Interpretation is clinician's, never the app's. */
  outsideTypicalRange: boolean;
}

export interface RiskSignal {
  kind: 'RESTRICTION' | 'COMPENSATORY' | 'WEIGHT_QUERY' | 'EXCESSIVE_ACTIVITY';
  matched: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
}

type SuggestionTrigger =
  | 'SEASONAL'
  | 'ACADEMIC'
  | 'CAMPUS_EVENT'
  | 'ADMIN_STATE'
  | 'ENVIRONMENTAL'
  | 'AGGREGATE_SIGNAL';

export interface SuggestionContext {
  campusName: string;
  region: string;
  month: number; // 1-12
  isExamWeek: boolean;
  campDaySoon: boolean;
  monsoonSeason: boolean;
  summerHeat: boolean;
  clearanceExpiring: boolean;
  immunisationDue: boolean;
  campOverdue: boolean;
  aggregateGiReports: boolean;
}

export interface Suggestion {
  id: string;
  trigger: SuggestionTrigger;
  title: string;
  body: string;
  source: string;
  advisorApproved: boolean;
  /** Never more than one suggestion surface per session. */
  dismissible: boolean;
}

export type ScreeningQuestion = {
  id: string;
  prompt: string;
  /** A positive answer routes to a clinician and blocks structured content. */
  contraindication: boolean;
};

export interface ScreeningResult {
  anyPositive: boolean;
  positiveQuestionIds: string[];
  /** TRUE => route to clinician and block structured activity content. */
  blocksStructuredContent: boolean;
  /** T3. Not an analytics event. */
  sensitive: boolean;
}
