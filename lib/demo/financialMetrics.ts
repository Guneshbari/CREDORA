// CREDORA Financial Metrics Calculator
// Pure deterministic functions converting synthetic telemetry and financial signals
// into documented quantitative metrics. Never fabricates missing observations.

import type { BackendFinancialSignalResponse } from '@/lib/api/types';
import type {
  DemoFinancialMetricsSnapshot,
  DemoTelemetryObservation,
} from './types';

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Computes population standard deviation over a numeric array.
 * Returns null if fewer than 2 observations exist.
 */
function computeStdDev(values: number[], mean: number): number | null {
  if (values.length < 2) return null;
  const variance =
    values.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Calculates documented financial metrics from observed telemetry and financial signals.
 *
 * Formulas & Units:
 * - totalObservedIncome (INR): sum of weekly net payout amounts (or daily earnings if weekly unavailable).
 * - averageWeeklyIncome (INR/week): totalObservedIncome / weeklyPayoutCount.
 * - incomeVolatility (0..1 unitless CV): clamp(stdDev(weeklyPayouts) / averageWeeklyIncome, 0, 1); null if < 2 weeks.
 * - incomeConsistency (0..1 unitless): 1 - incomeVolatility; null if incomeVolatility is null.
 * - activeDayRatio (0..1 unitless): activeDays / observedDays; null if observedDays <= 0.
 * - payoutRegularity (0..1 unitless): fraction of observed weeks with netAmount > 0; null if 0 weeks.
 * - incomeRecoveryRate (0..1 unitless): fraction of low-income weeks (< 75% of mean) followed within
 *   1-2 weeks by a rebound to >= 85% of mean; null if < 4 weeks or 0 low-income dips observed.
 * - obligationToIncomeRatio (ratio): monthlyObligations / estimatedMonthlyIncome; null if either is unavailable or income <= 0.
 */
export function calculateFinancialMetrics(params: {
  telemetry: DemoTelemetryObservation | null;
  signal: BackendFinancialSignalResponse | null;
  declaredMonthlyObligation?: number | null;
}): DemoFinancialMetricsSnapshot {
  const { telemetry, signal, declaredMonthlyObligation } = params;

  const weeklyAmounts: number[] = telemetry?.weeklyPayouts
    ? telemetry.weeklyPayouts
        .map((p) => p.netAmount)
        .filter((n) => Number.isFinite(n) && n >= 0)
    : [];

  const observedDays = telemetry?.observedDays ?? 0;
  const activeDays = telemetry?.activeDays ?? toFiniteNumber(signal?.active_days) ?? 0;
  const weeklyPayoutCount = weeklyAmounts.length;

  // 1. Total Observed Income (INR)
  const totalObservedIncome =
    weeklyAmounts.length > 0
      ? Math.round(weeklyAmounts.reduce((sum, v) => sum + v, 0))
      : 0;

  // 2. Average Weekly Income (INR/week)
  const averageWeeklyIncome =
    weeklyPayoutCount > 0 ? Math.round(totalObservedIncome / weeklyPayoutCount) : 0;

  // 3. Income Volatility (Coefficient of Variation clamped to [0, 1]) & 4. Income Consistency
  let incomeVolatility: number | null = null;
  let incomeConsistency: number | null = null;

  if (weeklyPayoutCount >= 2 && averageWeeklyIncome > 0) {
    const stdDev = computeStdDev(weeklyAmounts, averageWeeklyIncome);
    if (stdDev !== null) {
      const cv = Math.max(0, Math.min(1, stdDev / averageWeeklyIncome));
      incomeVolatility = roundTo(cv, 3);
      incomeConsistency = roundTo(1 - cv, 3);
    }
  } else {
    const fallbackVol = toFiniteNumber(signal?.income_volatility);
    if (fallbackVol !== null && fallbackVol >= 0 && fallbackVol <= 1) {
      incomeVolatility = roundTo(fallbackVol, 3);
      incomeConsistency = roundTo(1 - fallbackVol, 3);
    }
  }

  // 5. Active-Day Ratio
  const activeDayRatio =
    observedDays > 0 ? roundTo(Math.max(0, Math.min(1, activeDays / observedDays)), 3) : null;

  // 6. Payout Regularity
  let payoutRegularity: number | null = null;
  if (weeklyPayoutCount > 0) {
    const positiveWeeks = weeklyAmounts.filter((amt) => amt > 0).length;
    payoutRegularity = roundTo(positiveWeeks / weeklyPayoutCount, 3);
  } else {
    const fallbackReg = toFiniteNumber(signal?.payment_regularity);
    if (fallbackReg !== null && fallbackReg >= 0 && fallbackReg <= 1) {
      payoutRegularity = roundTo(fallbackReg, 3);
    }
  }

  // 7. Income Recovery Rate after Low-Income Periods
  let incomeRecoveryRate: number | null = null;
  if (weeklyPayoutCount >= 4 && averageWeeklyIncome > 0) {
    const dipThreshold = averageWeeklyIncome * 0.75;
    const reboundThreshold = averageWeeklyIncome * 0.85;
    let dipsEncountered = 0;
    let recoveredCount = 0;

    for (let i = 0; i < weeklyAmounts.length - 1; i++) {
      if (weeklyAmounts[i] < dipThreshold) {
        dipsEncountered++;
        const nextWeek = weeklyAmounts[i + 1] ?? 0;
        const twoWeeksOut = weeklyAmounts[i + 2] ?? 0;
        if (nextWeek >= reboundThreshold || twoWeeksOut >= reboundThreshold) {
          recoveredCount++;
        }
      }
    }

    if (dipsEncountered > 0) {
      incomeRecoveryRate = roundTo(recoveredCount / dipsEncountered, 3);
    }
  }

  // 8. Declared Obligation-to-Income Ratio
  const monthlyObligation =
    toFiniteNumber(declaredMonthlyObligation) ?? toFiniteNumber(signal?.existing_obligation);
  const estimatedMonthlyIncome =
    averageWeeklyIncome > 0
      ? averageWeeklyIncome * 4.33
      : toFiniteNumber(signal?.average_income) ?? 0;

  let obligationToIncomeRatio: number | null = null;
  if (
    monthlyObligation !== null &&
    monthlyObligation >= 0 &&
    estimatedMonthlyIncome > 0
  ) {
    obligationToIncomeRatio = roundTo(monthlyObligation / estimatedMonthlyIncome, 3);
  }

  return {
    totalObservedIncome,
    averageWeeklyIncome,
    incomeConsistency,
    incomeVolatility,
    activeDayRatio,
    payoutRegularity,
    incomeRecoveryRate,
    obligationToIncomeRatio,
    observedDays,
    activeDays,
    weeklyPayoutCount,
  };
}
