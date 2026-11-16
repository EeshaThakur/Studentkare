import { captureSessionScope, isCurrentSessionScope } from '@/core/session/sessionScope';
import { ApiError, apiRequest } from '@/data/services/http';

/** JSON-compatible clinical export data; never an untyped payload in a view. */
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
interface JsonObject { [key: string]: JsonValue }
type Decoder<T> = (value: unknown) => T;
const invalid = (): never => { throw new ApiError('', 502); };
const text: Decoder<string> = (value) => typeof value === 'string' ? value : invalid();
const number: Decoder<number> = (value) => typeof value === 'number' && Number.isFinite(value) ? value : invalid();
const boolean: Decoder<boolean> = (value) => typeof value === 'boolean' ? value : invalid();
const nullable = <T extends JsonValue>(decode: Decoder<T>): Decoder<T | null> => (value) => value === null ? null : decode(value);
const array = <T extends JsonValue>(decode: Decoder<T>): Decoder<T[]> => (value) => Array.isArray(value) ? value.map(decode) : invalid();
const json: Decoder<JsonValue> = (value) => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return number(value);
  if (Array.isArray(value)) return value.map(json);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, json(item)]));
  return invalid();
};
type Decoded<S> = JsonObject & { [K in keyof S]: S[K] extends Decoder<infer T> ? T : never };
const object = <S extends Record<string, Decoder<JsonValue>>>(schema: S): Decoder<Decoded<S>> => (value) => {
  const parsed = json(value);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return invalid();
  for (const [key, decode] of Object.entries(schema)) decode(parsed[key]);
  // Every named field was checked; additional JSON fields are retained for portability.
  return parsed as Decoded<S>;
};

/** Actual /records/export fields from workflow_api.export_records/_care_export and lab_results.export_rows. */
const decodeExport = object({
  user: object({ id: text, fullName: text, role: text, partnerKind: nullable(text), isTeamAccount: boolean,
    email: text, phone: text, dob: text, university: text, rollNumber: text, ageVerified: boolean,
    isVerifiedStudent: boolean, bloodGroup: text, allergies: array(text), noKnownAllergies: boolean }),
  documents: array(object({ id: text, title: text, category: text, filename: text, mimeType: text,
    createdAt: number, downloadUrl: text })),
  readings: array(object({ id: text, metric: text, value: number, recordedAt: number, source: text })),
  policies: array(object({ id: text, insurer: text, policyNumber: text, sumInsured: number, validUntil: text })),
  labResults: array(object({ id: text, testKey: text, testCode: nullable(text), testName: text,
    testNameAsPrinted: text, bodySystem: nullable(text), valueNumeric: nullable(number), valueText: text,
    unit: text, refLow: nullable(number), refHigh: nullable(number), refText: text, rangeState: text,
    rangeSource: nullable(text), collectedOn: text, labName: text, source: text, documentId: nullable(text),
    labOrderId: nullable(text), status: text, createdAt: number, confirmedAt: nullable(number) })),
  pinnedLabTests: array(text),
  appointments: array(object({ id: text, providerId: text, serviceId: text, slotId: text,
    status: text, createdAt: number, updatedAt: number })),
  prescriptions: array(object({ id: text, prescriberRegNo: text, issuedAt: number, validUntil: number,
    status: text, advice: text, items: array(object({ genericName: text, brandName: text, strength: text,
      form: text, dose: text, frequency: text, durationDays: number, quantity: number, scheduleClass: text })) })),
  visitNotes: array(object({ id: text, appointmentId: text, subjective: text, objective: text,
    assessment: text, plan: text, createdAt: number, updatedAt: number })),
  consents: array(object({ version: text, purposes: array(text), language: text, recordedAt: number, withdrawnAt: nullable(number) })),
  crisisEvents: array(object({ id: text, kind: text, language: text, surface: text, detectedBy: text,
    createdAt: number, acknowledgedAt: nullable(number), outcome: text })),
});

export type RecordsExport = ReturnType<typeof decodeExport>;
export const validateRecordsExport = decodeExport;

export async function exportRecords(request: typeof apiRequest = apiRequest, signal?: AbortSignal): Promise<RecordsExport> {
  const scope = captureSessionScope();
  if (!isCurrentSessionScope(scope) || signal?.aborted) throw new ApiError('', 401);
  const raw = await request<unknown>('/records/export', { signal });
  if (!isCurrentSessionScope(scope) || signal?.aborted) throw new ApiError('', 401);
  const data = validateRecordsExport(raw);
  if (data.user.id !== scope.accountId) throw new ApiError('', 401);
  return data;
}
