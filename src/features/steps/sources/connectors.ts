/**
 * The three automatic step sources, each written against a small interface so
 * the logic is the same on every phone and testable without one. The real
 * modules (expo-sensors Pedometer, react-native-health, react-native-health-connect)
 * are adapted to these interfaces in src/native/stepConnectors.ts, the only
 * file that imports them; the web never does.
 *
 * Rules every connector keeps:
 * - It never shows a platform prompt by itself. `status()` only looks; the
 *   prompt appears from `connect()`, which the Steps screen calls after its
 *   plain explainer and the student's "Continue".
 * - It registers a source (healthSources.registerHealthSource) only when the
 *   platform allows reading, and reads only steps (and distance where the
 *   platform has it). Nothing is ever written to Apple Health or Health Connect.
 * - A value the platform did not return is left out. Zero from Apple Health is
 *   treated as "nothing read" because HealthKit hides a refused read behind an
 *   empty result: a 0 could be a refusal, so it is not shown as a count.
 */
import type { StepProvider } from '../model/stepSources';
import { captureSessionScope, isCurrentSessionScope, type SessionScope } from '@/core/session/sessionScope';
import { registerHealthSource, unregisterHealthSource, type DayTotals } from './healthSources';

export type ConnectorStatus =
  /** This phone has no such source (no step sensor, no HealthKit, Health Connect not installed). */
  | 'unavailable'
  /** Health Connect is installed but must be updated first. */
  | 'update_required'
  /** Available; the student has not connected it. */
  | 'not_connected'
  /** The student said no; asking again is allowed. */
  | 'denied'
  /** The student said no and the platform will not ask again: only its settings can turn it on. */
  | 'blocked'
  | 'connected';

export interface StepConnector {
  provider: StepProvider;
  /** False when the source can only count live while the screen is open (Android's motion sensor). */
  readsDayTotal: boolean;
  /** The state now, without any prompt. Re-registers a source the platform still allows. */
  status(): Promise<ConnectorStatus>;
  /** Ask the platform (its prompt shows here) and register on success. */
  connect(): Promise<ConnectorStatus>;
  /** Stop reading it in this app session. */
  disconnect(): void;
  /** Steps counted since the call, while the screen is open. Returns the stop function. */
  watchLive?: (onSteps: (steps: number) => void) => () => void;
  /** Open the platform's own settings, where a refused permission is turned back on. */
  openSettings?: () => void;
}

/** Start and end (exclusive) of a local calendar day, the end capped at now. */
export function dayWindow(date: string, now: Date = new Date()): { start: Date; end: Date } | null {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return null;
  const start = new Date(y, m - 1, d);
  const next = new Date(y, m - 1, d + 1);
  const end = next.getTime() < now.getTime() ? next : now;
  return end.getTime() > start.getTime() ? { start, end } : null;
}

const positive = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

interface ConnectionAttempt { scope: SessionScope; revision: number }

/** OS permission is device-wide; the student's opt-in belongs to one login. */
function connectionLifetime() {
  let owner: SessionScope | null = null;
  let revision = 0;
  const current = (attempt: ConnectionAttempt) =>
    attempt.revision === revision && isCurrentSessionScope(attempt.scope);
  const capture = (): ConnectionAttempt => ({ scope: captureSessionScope(), revision });
  return {
    capture,
    current,
    connected: (attempt: ConnectionAttempt) => current(attempt) && owner === attempt.scope,
    begin() { revision += 1; owner = null; return capture(); },
    accept(attempt: ConnectionAttempt) { if (current(attempt)) owner = attempt.scope; },
    disconnect() { const previous = owner; revision += 1; owner = null; return previous; },
  };
}

// --- Phone motion sensor (expo-sensors Pedometer: iOS Core Motion, Android step counter) ---------

export interface MotionPermission { granted: boolean; canAskAgain: boolean }
export interface PedometerModule {
  isAvailableAsync(): Promise<boolean>;
  getPermissionsAsync(): Promise<MotionPermission>;
  requestPermissionsAsync(): Promise<MotionPermission>;
  /** Steps between two times. iOS only (Core Motion keeps 7 days); absent on Android. */
  getStepCountAsync?: (start: Date, end: Date) => Promise<{ steps: number }>;
  watchStepCount(callback: (result: { steps: number }) => void): { remove(): void };
}

function permissionStatus(p: MotionPermission): ConnectorStatus {
  if (p.granted) return 'connected';
  return p.canAskAgain ? 'not_connected' : 'blocked';
}

export function createPhoneMotionConnector(pedometer: PedometerModule, options: { openSettings?: () => void; now?: () => Date } = {}): StepConnector {
  const now = options.now ?? (() => new Date());
  const readsDayTotal = typeof pedometer.getStepCountAsync === 'function';
  let off = false;
  let asked = false;
  const lifetime = connectionLifetime();

  const register = (attempt: ConnectionAttempt) => registerHealthSource({
    provider: 'phone_motion',
    readDay: async (date): Promise<DayTotals | null> => {
      if (!lifetime.connected(attempt)) return null;
      const window = dayWindow(date, now());
      if (!pedometer.getStepCountAsync || !window) return null;
      const { steps } = await pedometer.getStepCountAsync(window.start, window.end);
      if (!lifetime.connected(attempt)) return null;
      return Number.isFinite(steps) && steps >= 0 ? { steps } : null;
    },
  }, attempt.scope);

  const settle = (p: MotionPermission, attempt: ConnectionAttempt): ConnectorStatus => {
    if (!lifetime.current(attempt)) return 'not_connected';
    const status = permissionStatus(p);
    if (status === 'connected' && !off) { lifetime.accept(attempt); register(attempt); return 'connected'; }
    unregisterHealthSource('phone_motion', attempt.scope);
    if (status === 'connected') return 'not_connected';
    return status === 'not_connected' && asked ? 'denied' : status;
  };

  return {
    provider: 'phone_motion',
    readsDayTotal,
    openSettings: options.openSettings,
    async status() {
      const attempt = lifetime.capture();
      const available = await pedometer.isAvailableAsync();
      if (!lifetime.current(attempt)) return 'not_connected';
      if (!available) { unregisterHealthSource('phone_motion', attempt.scope); return 'unavailable'; }
      if (!lifetime.connected(attempt)) return 'not_connected';
      return settle(await pedometer.getPermissionsAsync(), attempt);
    },
    async connect() {
      const attempt = lifetime.begin();
      if (!lifetime.current(attempt)) return 'not_connected';
      const available = await pedometer.isAvailableAsync();
      if (!lifetime.current(attempt)) return 'not_connected';
      if (!available) return 'unavailable';
      off = false;
      asked = true;
      return settle(await pedometer.requestPermissionsAsync(), attempt);
    },
    disconnect() {
      off = true;
      const scope = lifetime.disconnect();
      if (scope) unregisterHealthSource('phone_motion', scope);
    },
    watchLive(onSteps) {
      const attempt = lifetime.capture();
      if (!lifetime.connected(attempt)) return () => undefined;
      const sub = pedometer.watchStepCount(({ steps }) => { if (lifetime.connected(attempt) && Number.isFinite(steps) && steps >= 0) onSteps(Math.round(steps)); });
      return () => sub.remove();
    },
  };
}

// --- Apple Health (HealthKit, read only) ---------------------------------------------------------

export interface HealthKitModule {
  isAvailable(): Promise<boolean>;
  /** Ask to read steps and walking distance (no write types). Resolves once the sheet is answered. */
  requestRead(): Promise<void>;
  /** The day's step total (the Health app's own de-duplicated sum), or null. */
  stepCount(day: Date): Promise<number | null>;
  /** The day's walking and running distance in metres, or null. */
  distanceMetres(day: Date): Promise<number | null>;
}

const METRES_PER_KM = 1000;

/** Local noon of a YYYY-MM-DD day: a moment inside that day in any timezone the phone is in. */
function middayOf(date: string): Date | null {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 12);
}

export function createHealthKitConnector(health: HealthKitModule, options: { openSettings?: () => void } = {}): StepConnector {
  // HealthKit never says whether reading was allowed, so "connected" means the
  // student connected it in this app session and the sheet was answered.
  const lifetime = connectionLifetime();
  const register = (attempt: ConnectionAttempt) => registerHealthSource({
    provider: 'healthkit',
    readDay: async (date): Promise<DayTotals | null> => {
      if (!lifetime.connected(attempt)) return null;
      const day = middayOf(date);
      if (!day) return null;
      const [steps, metres] = await Promise.all([health.stepCount(day), health.distanceMetres(day).catch(() => null)]);
      if (!lifetime.connected(attempt)) return null;
      const out: DayTotals = {};
      if (positive(steps)) out.steps = steps;
      if (positive(metres)) out.distanceKm = metres / METRES_PER_KM;
      return Object.keys(out).length ? out : null;
    },
  }, attempt.scope);
  return {
    provider: 'healthkit',
    readsDayTotal: true,
    openSettings: options.openSettings,
    async status() {
      const attempt = lifetime.capture();
      const available = await health.isAvailable();
      if (!lifetime.current(attempt)) return 'not_connected';
      if (!available) { unregisterHealthSource('healthkit', attempt.scope); return 'unavailable'; }
      return lifetime.connected(attempt) ? 'connected' : 'not_connected';
    },
    async connect() {
      const attempt = lifetime.begin();
      if (!lifetime.current(attempt)) return 'not_connected';
      const available = await health.isAvailable();
      if (!lifetime.current(attempt)) return 'not_connected';
      if (!available) return 'unavailable';
      await health.requestRead();
      if (!lifetime.current(attempt)) return 'not_connected';
      lifetime.accept(attempt);
      register(attempt);
      return 'connected';
    },
    disconnect() {
      const scope = lifetime.disconnect();
      if (scope) unregisterHealthSource('healthkit', scope);
    },
  };
}

// --- Google Health Connect (read only) -------------------------------------------------------------

type HealthConnectSdk = 'available' | 'unavailable' | 'update_required';
export type HealthConnectRecord = 'Steps' | 'Distance';
export interface HealthConnectModule {
  sdkStatus(): Promise<HealthConnectSdk>;
  initialize(): Promise<boolean>;
  /** Record types the app may read. */
  grantedReads(): Promise<HealthConnectRecord[]>;
  /** Ask to read these types (Health Connect's own screen); resolves with what was granted. */
  requestReads(types: HealthConnectRecord[]): Promise<HealthConnectRecord[]>;
  /** Health Connect's de-duplicated total between two times; `hasData` false when no app recorded any. */
  aggregate(type: HealthConnectRecord, start: Date, end: Date): Promise<{ value: number; hasData: boolean }>;
  openSettings(): void;
}

const READS: HealthConnectRecord[] = ['Steps', 'Distance'];

export function createHealthConnectConnector(hc: HealthConnectModule, options: { now?: () => Date } = {}): StepConnector {
  const now = options.now ?? (() => new Date());
  let off = false;
  let asked = false;
  let granted: HealthConnectRecord[] = [];
  const lifetime = connectionLifetime();

  const register = (attempt: ConnectionAttempt) => registerHealthSource({
    provider: 'health_connect',
    readDay: async (date): Promise<DayTotals | null> => {
      if (!lifetime.connected(attempt)) return null;
      const window = dayWindow(date, now());
      if (!window) return null;
      const out: DayTotals = {};
      const steps = await hc.aggregate('Steps', window.start, window.end);
      if (!lifetime.connected(attempt)) return null;
      if (steps.hasData && Number.isFinite(steps.value) && steps.value >= 0) out.steps = steps.value;
      if (granted.includes('Distance')) {
        const distance = await hc.aggregate('Distance', window.start, window.end).catch(() => null);
        if (!lifetime.connected(attempt)) return null;
        if (distance?.hasData && positive(distance.value)) out.distanceKm = distance.value;
      }
      return Object.keys(out).length ? out : null;
    },
  }, attempt.scope);

  const ready = async (attempt: ConnectionAttempt): Promise<ConnectorStatus | null> => {
    const sdk = await hc.sdkStatus();
    if (!lifetime.current(attempt)) return 'not_connected';
    if (sdk !== 'available') { unregisterHealthSource('health_connect', attempt.scope); return sdk; }
    const initialized = await hc.initialize();
    if (!lifetime.current(attempt)) return 'not_connected';
    if (!initialized) { unregisterHealthSource('health_connect', attempt.scope); return 'unavailable'; }
    return null;
  };

  const settle = (types: HealthConnectRecord[], attempt: ConnectionAttempt): ConnectorStatus => {
    if (!lifetime.current(attempt)) return 'not_connected';
    granted = types;
    if (types.includes('Steps') && !off) { lifetime.accept(attempt); register(attempt); return 'connected'; }
    unregisterHealthSource('health_connect', attempt.scope);
    return asked && !types.includes('Steps') ? 'denied' : 'not_connected';
  };

  return {
    provider: 'health_connect',
    readsDayTotal: true,
    openSettings: () => hc.openSettings(),
    async status() {
      const attempt = lifetime.capture();
      const blocked = await ready(attempt);
      if (blocked) return blocked;
      if (!lifetime.connected(attempt)) return 'not_connected';
      return settle(await hc.grantedReads(), attempt);
    },
    async connect() {
      const attempt = lifetime.begin();
      if (!lifetime.current(attempt)) return 'not_connected';
      const blocked = await ready(attempt);
      if (blocked) return blocked;
      off = false;
      asked = true;
      return settle(await hc.requestReads(READS), attempt);
    },
    disconnect() {
      off = true;
      const scope = lifetime.disconnect();
      if (scope) unregisterHealthSource('health_connect', scope);
    },
  };
}

