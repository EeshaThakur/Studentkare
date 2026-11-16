/**
 * Insights — descriptive only.
 *
 * I-3.1 Value restatement: value + range + plain-language meaning + provenance.
 * I-3.2 Flags come from clinicians, not the app (deterministic range check only).
 * I-3.3 Trends: a series over time. NEVER interpreted — no "improving"/"worsening".
 * I-3.4 Record completeness: what is present, missing, due.
 */
import type { HealthRecord, FHIRObservation } from '../../types';
import type { ValueRestatement } from './types';
import { getReferenceRange, isOutsideTypicalRange } from './referenceRanges';

const PLAIN_LANGUAGE: Record<string, string> = {
  '718-7': 'Haemoglobin carries oxygen in your blood.',
  '6690-2': 'White blood cells help your body fight infection.',
  '777-3': 'Platelets help your blood to clot.',
  '1558-6': 'Fasting blood glucose is a measure of sugar in your blood after not eating.',
  '8480-6': 'Systolic blood pressure is the pressure in your arteries when your heart beats.',
  '8462-4': 'Diastolic blood pressure is the pressure in your arteries between beats.',
  '39156-5': 'Body Mass Index (BMI) is a weight-for-height figure. Body metrics are shown for clinical context only.',
};

function sourceLabel(record: HealthRecord): string {
  switch (record.sourceType) {
    case 'CAMP':
      return 'Camp screening';
    case 'ABDM_PULL':
      return 'ABDM record';
    case 'SCAN':
      return 'Document scan';
    case 'UPLOAD':
      return 'Uploaded record';
    case 'MANUAL':
      return 'Manually entered';
    default:
      return 'Recorded';
  }
}

/**
 * I-3.1 Value restatement. Never a diagnosis, prediction, or advice on a
 * clinical finding. `outsideTypicalRange` is a deterministic range check only.
 */
export function restateValue(observation: FHIRObservation, record: HealthRecord): ValueRestatement {
  const range = getReferenceRange(observation.code);
  const typical = range?.typicalRange ?? observation.referenceRange ?? 'Not available';
  const plain = PLAIN_LANGUAGE[observation.code] ?? 'This measurement is recorded in your record.';
  const outside =
    typeof observation.value === 'number'
      ? isOutsideTypicalRange(observation.value, typical)
      : false;

  return {
    display: observation.display,
    value: observation.value,
    unit: observation.unit,
    referenceRange: typical,
    plainLanguage: plain,
    provenance: {
      sourceType: sourceLabel(record),
      facility: record.facilityName,
      takenOn: record.date,
    },
    isBodyMetric: range?.isBodyMetric ?? false,
    outsideTypicalRange: outside,
  };
}
