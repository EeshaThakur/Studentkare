export interface HospitalResourceNode {
  id: string;
  name: string;
  pincode: string;
  city: string;
  district: string;
  phone: string;
  emergencyHelpline: string;
  distanceKm: number;
  isVerifiedNABH: boolean;
  synergyRating: number; // 0 - 5 stars
  availableIcuBeds: number;
  totalIcuBeds: number;
  availableVentilators: number;
  oxygenStockHours: number;
  bloodUnits: Record<string, number>;
}

export interface LifeShareTransferRequest {
  id: string;
  requestingHospital: string;
  targetHospital: string;
  resourceType: 'BLOOD_UNIT' | 'VENTILATOR' | 'ICU_BED' | 'ORGAN_HEART' | 'ORGAN_KIDNEY';
  details: string;
  urgency: 'HIGH' | 'CRITICAL' | 'LIFE_THREATENING';
  status: 'PENDING' | 'APPROVED' | 'DISPATCHED' | 'DELIVERED';
  timestamp: string;
}

// Deterministic Blood Compatibility Rules (Who can receive from whom)
export const BLOOD_COMPATIBILITY_MAP: Record<string, string[]> = {
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'A-': ['A-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'AB+': ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], // Universal recipient
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'O+': ['O+', 'O-'],
  'O-': ['O-'], // Universal donor
};

export function getCompatibleDonorTypes(recipientType: string): string[] {
  return BLOOD_COMPATIBILITY_MAP[recipientType.toUpperCase()] || [recipientType.toUpperCase()];
}

