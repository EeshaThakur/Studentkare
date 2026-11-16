import '../ai/core/constitution';

/**
 * Utility to format aggregate counts enforcing Rule K-Anonymity (floor = 20).
 * Prevents identity leakage across small campus or department cohorts.
 */
export function formatKAnonymityCount(count: number): string {
  if (count < 20) {
    return '< 20 (Suppressed under K-Anonymity Rule)';
  }
  return count.toLocaleString('en-IN');
}
