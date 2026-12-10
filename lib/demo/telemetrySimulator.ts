// CREDORA Deterministic Synthetic Telemetry Simulator
// Generates reproducible 90-day gig-work activity and weekly payout observations
// from stable input parameters. Uses zero uncontrolled randomness.

import { recordTelemetryObservation } from './mutations';
import { getTelemetryByApplication } from './selectors';
import type {
  DemoDailyActivityPoint,
  DemoTelemetryObservation,
  DemoWeeklyPayoutPoint,
} from './types';

export interface TelemetrySimulationInput {
  applicationId: string;
  applicantProfileId: string;
  platforms: string[];
  averageMonthlyIncome: number;
  lowestMonthIncome?: number | null;
  workDaysPerWeek?: number;
  typicalRecoveryDays?: number;
  observedDays?: number;
  anchorDateIso?: string;
}

/** Deterministic 32-bit FNV-1a hash for stable per-profile variation without Math.random(). */
function fnv1aHash(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic pseudo-noise in [-1, 1] from seed + index. */
function deterministicWave(seedHash: number, index: number): number {
  const mixed = Math.imul(seedHash ^ (index + 1), 0x45d9f3b) >>> 0;
  return ((mixed % 2001) / 1000) - 1;
}

export function simulateTelemetryObservation(
  input: TelemetrySimulationInput
): Omit<DemoTelemetryObservation, 'id' | 'isDemo' | 'createdAt'> {
  const observedDays = Math.max(1, Math.min(90, Math.round(input.observedDays ?? 90)));
  const workDaysPerWeek = Math.max(1, Math.min(7, Math.round(input.workDaysPerWeek ?? 6)));
  const platforms =
    input.platforms.length > 0 ? input.platforms : ['Swiggy Delivery Partner'];

  const anchor = new Date(input.anchorDateIso || '2026-09-20T12:00:00.000Z');
  const start = new Date(anchor);
  start.setUTCDate(start.getUTCDate() - (observedDays - 1));

  const seedString = `${input.applicantProfileId}|${platforms.join(',')}|${workDaysPerWeek}|${Math.round(input.averageMonthlyIncome)}`;
  const seedHash = fnv1aHash(seedString);

  const weeklyBase = Math.max(500, Math.round(input.averageMonthlyIncome / 4.33));
  const lowestMonthly =
    input.lowestMonthIncome !== undefined && input.lowestMonthIncome !== null
      ? Math.max(0, input.lowestMonthIncome)
      : Math.round(input.averageMonthlyIncome * 0.72);
  const dipSeverity =
    input.averageMonthlyIncome > 0
      ? Math.max(0.1, Math.min(0.65, (input.averageMonthlyIncome - lowestMonthly) / input.averageMonthlyIncome))
      : 0.25;

  const dipWeekA = 3 + (seedHash % 3); // Week 3..5
  const dipWeekB = 8 + ((seedHash >> 4) % 3); // Week 8..10
  const recoveryWeeks = (input.typicalRecoveryDays ?? 12) > 16 ? 2 : 1;

  // Build daily activity over observedDays
  const dailyActivity: DemoDailyActivityPoint[] = [];
  const restDayIndex = seedHash % 7;
  let activeDaysCount = 0;

  for (let d = 0; d < observedDays; d++) {
    const cur = new Date(start);
    cur.setUTCDate(cur.getUTCDate() + d);
    const dayOfWeek = cur.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // Determine active workdays deterministically to match workDaysPerWeek
    const isActive =
      workDaysPerWeek === 7
        ? true
        : workDaysPerWeek >= 5
        ? dayOfWeek !== restDayIndex && (workDaysPerWeek === 6 || dayOfWeek !== (restDayIndex + 3) % 7)
        : (d % 7) < workDaysPerWeek;

    if (isActive) activeDaysCount++;

    const weekIdx = Math.floor(d / 7);
    const inDip =
      weekIdx === dipWeekA ||
      weekIdx === dipWeekB ||
      (recoveryWeeks === 2 && (weekIdx === dipWeekA + 1 || weekIdx === dipWeekB + 1));

    const wave = deterministicWave(seedHash, d) * 0.12;
    const dipMultiplier = inDip ? 1 - dipSeverity : 1;
    const weekendMultiplier = isWeekend ? 0.92 : 1.04;
    const dailyBase = weeklyBase / Math.max(1, workDaysPerWeek);

    const netEarnings = isActive
      ? Math.max(100, Math.round(dailyBase * (1 + wave) * dipMultiplier * weekendMultiplier))
      : 0;
    const grossEarnings = Math.round(netEarnings * 1.15);

    dailyActivity.push({
      date: cur.toISOString().slice(0, 10),
      hoursWorked: isActive ? (isWeekend ? 6.5 : 8.5) : 0,
      isActive,
      isWeekend,
      netEarnings,
      grossEarnings,
      platformFee: Math.max(0, grossEarnings - netEarnings),
    });
  }

  // Aggregate weekly payouts directly from dailyActivity so weekly & daily records are 100% consistent
  const totalWeeks = Math.max(1, Math.ceil(observedDays / 7));
  const weeklyPayouts: DemoWeeklyPayoutPoint[] = [];

  for (let w = 0; w < totalWeeks; w++) {
    const slice = dailyActivity.slice(w * 7, (w + 1) * 7);
    const netSum = slice.reduce((acc, item) => acc + item.netEarnings, 0);
    const grossSum = slice.reduce((acc, item) => acc + item.grossEarnings, 0);
    const activeInWeek = slice.filter((item) => item.isActive).length;
    const lastDay = slice[slice.length - 1]?.date ?? anchor.toISOString().slice(0, 10);
    const platformName = platforms[w % platforms.length];

    weeklyPayouts.push({
      cycleIndex: w + 1,
      payoutTimestamp: `${lastDay}T12:00:00.000Z`,
      netAmount: netSum,
      grossAmount: grossSum,
      activeDays: activeInWeek,
      platformName,
    });
  }

  const activeSignalGroups = ['GIG_PLATFORM', 'CASHFLOW_BUFFER'];
  if (observedDays >= 30) {
    activeSignalGroups.push('PAYMENT_DISCIPLINE');
  }

  return {
    applicationId: input.applicationId,
    applicantProfileId: input.applicantProfileId,
    observedDays,
    activeDays: activeDaysCount,
    workFrequencyPerWeek: workDaysPerWeek,
    platforms,
    activeSignalGroups,
    weeklyPayouts,
    dailyActivity,
    observedPeriodStart: start.toISOString(),
    observedPeriodEnd: anchor.toISOString(),
  };
}

/**
 * Generates and persists synthetic telemetry for an application if none exists yet
 * (or if forceRegenerate is true), avoiding duplicate records on repeated calls.
 */
export function ensureSimulatedTelemetryForApplication(
  input: TelemetrySimulationInput,
  options?: { forceRegenerate?: boolean; actorId?: string | null }
): DemoTelemetryObservation {
  const existing = getTelemetryByApplication(input.applicationId);
  if (existing.length > 0 && !options?.forceRegenerate) {
    return existing[existing.length - 1];
  }

  const simulated = simulateTelemetryObservation(input);
  return recordTelemetryObservation(simulated, options?.actorId ?? null);
}
