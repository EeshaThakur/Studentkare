/** A blank optional field is absent. Invalid input is passed to the existing validators. */
export function parseCalculatorNumber(value: string): number | undefined {
  const typed = value.trim();
  if (!typed) return undefined;
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(typed) ? Number(typed) : Number.NaN;
}
