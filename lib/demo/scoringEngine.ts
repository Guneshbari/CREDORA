// CREDORA Deterministic Rule-Based Scoring Engine
// Pure function: identical inputs always produce identical scores, risk tiers, and explanations.
// Uses explicit illustrative rules—NOT a trained ML model, bureau score, or lending decision.

import type { BackendRiskLevel } from '@/lib/api/types';
import { RULE_BASED_DISCLAIMER, SCORING_CONFIG } from './scoringConfig';
import type {
  AssessmentEligibilityStatus,
  DemoFactorEvaluation,
  DemoFinancialMetricsSnapshot,
} from './types';

export interface ScoringInput {
  metrics: DemoFinancialMetricsSnapshot;
  tenureMonths: number | null;
  hasActiveConsent: boolean;
}

export interface ScoringOutput {
  eligibilityStatus: AssessmentEligibilityStatus;
  score: number | null;
  riskLevel: BackendRiskLevel;
  riskProbability: number | null;
  confidence: number;
  missingSignals: string[];
  factorEvaluations: DemoFactorEvaluation[];
  disclaimer: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function evaluateIncomeConsistency(consistency: number | null): DemoFactorEvaluation {
  const bounds = SCORING_CONFIG.factorBounds.incomeConsistency;
  if (consistency === null) {
    return {
      id: 'factor_income_consistency',
      label: 'Income Consistency',
      description: 'Stability of weekly net payouts across observed payout cycles.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'index (0–1)',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Insufficient weekly payout cycles to measure consistency; treated neutrally.',
    };
  }

  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Moderate week-to-week payout consistency observed.';

  if (consistency >= 0.78) {
    raw = 55;
    status = 'POSITIVE';
    interpretation = 'High week-to-week payout consistency across the observation window.';
  } else if (consistency >= 0.65) {
    raw = 30;
    status = 'POSITIVE';
    interpretation = 'Healthy weekly payout consistency with manageable cyclical dips.';
  } else if (consistency >= 0.5) {
    raw = 5;
    status = 'NEUTRAL';
    interpretation = 'Moderate earnings variation across observed weeks.';
  } else {
    raw = -40;
    status = 'NEGATIVE';
    interpretation = 'Wide week-to-week earnings dispersion observed during the window.';
  }

  return {
    id: 'factor_income_consistency',
    label: 'Income Consistency',
    description: 'Stability of weekly net payouts across observed payout cycles.',
    measuredValue: `${Math.round(consistency * 100)}%`,
    numericValue: consistency,
    unit: 'ratio',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluateIncomeVolatility(
  volatility: number | null,
  recoveryRate: number | null
): DemoFactorEvaluation {
  const bounds = SCORING_CONFIG.factorBounds.incomeVolatility;
  if (volatility === null) {
    return {
      id: 'factor_income_volatility',
      label: 'Income Volatility & Recovery',
      description: 'Coefficient of variation of weekly earnings adjusted for post-dip recovery.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'CV (0–1)',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Insufficient payout history to compute volatility; treated neutrally.',
    };
  }

  const recoveryBonus = recoveryRate !== null && recoveryRate >= 0.8 ? 15 : 0;
  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Observed earnings variation is within normal gig-work bounds.';

  if (volatility <= 0.22) {
    raw = 50 + recoveryBonus;
    status = 'POSITIVE';
    interpretation = 'Low weekly volatility with steady earnings cadence.';
  } else if (volatility <= 0.35) {
    raw = 20 + recoveryBonus;
    status = 'POSITIVE';
    interpretation =
      recoveryBonus > 0
        ? 'Moderate seasonal volatility offset by strong post-dip recovery.'
        : 'Moderate weekly earnings volatility across observed cycles.';
  } else if (volatility <= 0.5) {
    raw = -15 + recoveryBonus;
    status = raw >= 0 ? 'NEUTRAL' : 'NEGATIVE';
    interpretation =
      recoveryBonus > 0
        ? 'Elevated volatility partially mitigated by demonstrated recovery after dips.'
        : 'Elevated week-to-week income swings during the observation period.';
  } else {
    raw = -50 + recoveryBonus;
    status = 'NEGATIVE';
    interpretation = 'High earnings volatility with sharp week-to-week fluctuations.';
  }

  return {
    id: 'factor_income_volatility',
    label: 'Income Volatility & Recovery',
    description: 'Coefficient of variation of weekly earnings adjusted for post-dip recovery.',
    measuredValue: `${volatility.toFixed(2)} CV`,
    numericValue: volatility,
    unit: 'CV',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluatePayoutRegularity(regularity: number | null): DemoFactorEvaluation {
  const bounds = SCORING_CONFIG.factorBounds.payoutRegularity;
  if (regularity === null) {
    return {
      id: 'factor_payout_regularity',
      label: 'Payout Regularity',
      description: 'Share of observed weeks with verified positive platform or merchant inflows.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'ratio',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'No weekly payout observations available; treated neutrally.',
    };
  }

  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Regular weekly inflow cadence observed.';

  if (regularity >= 0.92) {
    raw = 45;
    status = 'POSITIVE';
    interpretation = 'Consistent weekly payouts across nearly all observed cycles.';
  } else if (regularity >= 0.75) {
    raw = 20;
    status = 'POSITIVE';
    interpretation = 'Steady payout cadence with minor inactive intervals.';
  } else if (regularity >= 0.5) {
    raw = -10;
    status = 'NEGATIVE';
    interpretation = 'Intermittent weekly payouts with several zero-inflow weeks.';
  } else {
    raw = -40;
    status = 'NEGATIVE';
    interpretation = 'Sparse payout frequency across the observation window.';
  }

  return {
    id: 'factor_payout_regularity',
    label: 'Payout Regularity',
    description: 'Share of observed weeks with verified positive platform or merchant inflows.',
    measuredValue: `${Math.round(regularity * 100)}%`,
    numericValue: regularity,
    unit: 'ratio',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluateActiveWorkHistory(
  activeDayRatio: number | null,
  activeDays: number,
  observedDays: number
): DemoFactorEvaluation {
  const bounds = SCORING_CONFIG.factorBounds.activeWorkHistory;
  if (activeDayRatio === null) {
    return {
      id: 'factor_active_work_history',
      label: 'Active Work History',
      description: 'Proportion of active earning days within the 90-day observation window.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'days ratio',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Work activity days were not observed; treated neutrally.',
    };
  }

  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Steady active workdays observed.';

  if (activeDayRatio >= 0.72) {
    raw = 40;
    status = 'POSITIVE';
    interpretation = `High engagement with ${activeDays} active days out of ${observedDays} observed days.`;
  } else if (activeDayRatio >= 0.55) {
    raw = 20;
    status = 'POSITIVE';
    interpretation = `Regular work cadence with ${activeDays} active days observed.`;
  } else if (activeDayRatio >= 0.35) {
    raw = 0;
    status = 'NEUTRAL';
    interpretation = `Part-time or seasonal work cadence (${activeDays}/${observedDays} active days).`;
  } else {
    raw = -30;
    status = 'NEGATIVE';
    interpretation = `Low active work density (${activeDays}/${observedDays} observed days).`;
  }

  return {
    id: 'factor_active_work_history',
    label: 'Active Work History',
    description: 'Proportion of active earning days within the 90-day observation window.',
    measuredValue: `${activeDays}/${observedDays} days (${Math.round(activeDayRatio * 100)}%)`,
    numericValue: activeDayRatio,
    unit: 'ratio',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluatePlatformTenure(tenureMonths: number | null): DemoFactorEvaluation {
  const bounds = SCORING_CONFIG.factorBounds.platformTenure;
  if (tenureMonths === null || !Number.isFinite(tenureMonths) || tenureMonths < 0) {
    return {
      id: 'factor_platform_tenure',
      label: 'Platform & Work Tenure',
      description: 'Self-declared or observed months of continuous gig/trade activity.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'months',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Platform tenure duration was not provided; treated neutrally.',
    };
  }

  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Established platform work history.';

  if (tenureMonths >= 18) {
    raw = 35;
    status = 'POSITIVE';
    interpretation = `Longstanding work tenure (${tenureMonths} months) indicates sustained platform participation.`;
  } else if (tenureMonths >= 12) {
    raw = 20;
    status = 'POSITIVE';
    interpretation = `Solid 1+ year platform tenure (${tenureMonths} months).`;
  } else if (tenureMonths >= 6) {
    raw = 5;
    status = 'NEUTRAL';
    interpretation = `Developing platform tenure (${tenureMonths} months).`;
  } else {
    raw = -15;
    status = 'NEGATIVE';
    interpretation = `Early-stage platform tenure (${tenureMonths} months); shorter historical track record.`;
  }

  return {
    id: 'factor_platform_tenure',
    label: 'Platform & Work Tenure',
    description: 'Self-declared or observed months of continuous gig/trade activity.',
    measuredValue: `${tenureMonths} months`,
    numericValue: tenureMonths,
    unit: 'months',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluateObligationRatio(ratio: number | null): DemoFactorEvaluation {
  const bounds = SCORING_CONFIG.factorBounds.obligationToIncome;
  if (ratio === null) {
    return {
      id: 'factor_obligation_ratio',
      label: 'Declared Obligation-to-Income Ratio',
      description: 'Monthly fixed obligations relative to estimated monthly observed income.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'ratio',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Monthly obligation data unavailable; treated neutrally.',
    };
  }

  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Manageable monthly obligations relative to observed inflows.';

  if (ratio <= 0.25) {
    raw = 50;
    status = 'POSITIVE';
    interpretation = `Low obligation burden (${Math.round(ratio * 100)}% of estimated monthly inflow) preserves cashflow buffer.`;
  } else if (ratio <= 0.4) {
    raw = 20;
    status = 'POSITIVE';
    interpretation = `Balanced obligation ratio (${Math.round(ratio * 100)}% of estimated monthly inflow).`;
  } else if (ratio <= 0.55) {
    raw = -15;
    status = 'NEGATIVE';
    interpretation = `Elevated obligation ratio (${Math.round(ratio * 100)}%) leaves tighter monthly buffer.`;
  } else {
    raw = -55;
    status = 'NEGATIVE';
    interpretation = `High declared obligations (${Math.round(ratio * 100)}% of estimated inflow) constrain repayment capacity.`;
  }

  return {
    id: 'factor_obligation_ratio',
    label: 'Declared Obligation-to-Income Ratio',
    description: 'Monthly fixed obligations relative to estimated monthly observed income.',
    measuredValue: `${Math.round(ratio * 100)}%`,
    numericValue: ratio,
    unit: 'ratio',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

export function assignRiskCategory(
  score: number | null,
  eligibilityStatus: AssessmentEligibilityStatus
): BackendRiskLevel {
  if (eligibilityStatus !== 'ELIGIBLE' || score === null) {
    return 'INSUFFICIENT';
  }
  if (score >= SCORING_CONFIG.riskCategoryThresholds.lowerRiskMinScore) {
    return 'LOWER';
  }
  if (score >= SCORING_CONFIG.riskCategoryThresholds.moderateRiskMinScore) {
    return 'MODERATE';
  }
  return 'HIGHER';
}

export function computeDeterministicAssessment(input: ScoringInput): ScoringOutput {
  const { metrics, tenureMonths, hasActiveConsent } = input;
  const missingSignals: string[] = [];

  if (!hasActiveConsent) {
    missingSignals.push('Active applicant data-processing consent is required');
    return {
      eligibilityStatus: 'CONSENT_REQUIRED',
      score: null,
      riskLevel: 'INSUFFICIENT',
      riskProbability: null,
      confidence: 0,
      missingSignals,
      factorEvaluations: [],
      disclaimer: RULE_BASED_DISCLAIMER,
    };
  }

  const mins = SCORING_CONFIG.observationMinimums;
  if (metrics.observedDays < mins.minObservedDays) {
    missingSignals.push(
      `Observed window (${metrics.observedDays} days) is below minimum ${mins.minObservedDays} days`
    );
  }
  if (metrics.weeklyPayoutCount < mins.minWeeklyPayouts) {
    missingSignals.push(
      `Weekly payout cycles (${metrics.weeklyPayoutCount}) below minimum ${mins.minWeeklyPayouts} cycles`
    );
  }
  if (metrics.activeDays < mins.minActiveDays) {
    missingSignals.push(
      `Active workdays (${metrics.activeDays}) below minimum ${mins.minActiveDays} days`
    );
  }

  const factorEvaluations: DemoFactorEvaluation[] = [
    evaluateIncomeConsistency(metrics.incomeConsistency),
    evaluateIncomeVolatility(metrics.incomeVolatility, metrics.incomeRecoveryRate),
    evaluatePayoutRegularity(metrics.payoutRegularity),
    evaluateActiveWorkHistory(metrics.activeDayRatio, metrics.activeDays, metrics.observedDays),
    evaluatePlatformTenure(tenureMonths),
    evaluateObligationRatio(metrics.obligationToIncomeRatio),
  ];

  if (missingSignals.length > 0) {
    return {
      eligibilityStatus: 'INSUFFICIENT_EVIDENCE',
      score: null,
      riskLevel: assignRiskCategory(null, 'INSUFFICIENT_EVIDENCE'),
      riskProbability: null,
      confidence: 0.35,
      missingSignals,
      factorEvaluations,
      disclaimer: RULE_BASED_DISCLAIMER,
    };
  }

  const totalContribution = factorEvaluations.reduce((sum, f) => sum + f.contribution, 0);
  const score = clamp(
    Math.round(SCORING_CONFIG.scoreRange.baseline + totalContribution),
    SCORING_CONFIG.scoreRange.minimum,
    SCORING_CONFIG.scoreRange.maximum
  );

  const riskLevel = assignRiskCategory(score, 'ELIGIBLE');
  const availableCount = factorEvaluations.filter((f) => f.evidenceStatus !== 'UNAVAILABLE').length;
  const confidence = Number((0.6 + (availableCount / factorEvaluations.length) * 0.32).toFixed(2));
  const riskProbability = Number(
    clamp((SCORING_CONFIG.scoreRange.maximum - score) / (SCORING_CONFIG.scoreRange.maximum - SCORING_CONFIG.scoreRange.minimum) * 0.65 + 0.08, 0.05, 0.85).toFixed(2)
  );

  return {
    eligibilityStatus: 'ELIGIBLE',
    score,
    riskLevel,
    riskProbability,
    confidence,
    missingSignals: [],
    factorEvaluations,
    disclaimer: RULE_BASED_DISCLAIMER,
  };
}
