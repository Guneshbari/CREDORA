// CREDORA Deterministic Rule-Based Scoring Engine
// Pure function: identical inputs always produce identical scores, risk tiers, and explanations.
// Uses explicit illustrative rules—NOT a trained ML model, bureau score, or lending decision.

import type {
  StudentFinancialEvidence,
  StudentProfileDetails,
  ThinFileDeclaration,
  ThinFileStatus,
} from '@/types';
import type { BackendRiskLevel } from '@/lib/api/types';
import { normalizeToMonthlyAmount } from '@/lib/validation';
import {
  RULE_BASED_DISCLAIMER,
  SCORING_CONFIG,
  STUDENT_SCORING_CONFIG,
} from './scoringConfig';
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

// =========================================================================
// STUDENT THIN-FILE DETERMINISTIC SCORING
// =========================================================================

export interface StudentScoringInput {
  studentProfile: StudentProfileDetails | null;
  evidence: StudentFinancialEvidence | null;
  thinFileDeclaration: ThinFileDeclaration | null;
  hasActiveConsent: boolean;
}

export interface StudentScoringOutput extends ScoringOutput {
  thinFileStatus: ThinFileStatus;
  evidenceCoveragePct: number;
}

function evaluateEducationContinuity(profile: StudentProfileDetails | null): DemoFactorEvaluation {
  const bounds = STUDENT_SCORING_CONFIG.factorBounds.educationContinuity;
  if (!profile || profile.enrolmentStatus === 'UNAVAILABLE' || !profile.courseOrProgramme.trim()) {
    return {
      id: 'student_education_continuity',
      label: 'Education Continuity',
      description: 'Declared enrolment status and programme continuity (institution prestige is never used).',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'enrolment status',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Enrolment details were not provided; treated neutrally.',
    };
  }

  let raw = 15;
  const status: DemoFactorEvaluation['evidenceStatus'] = 'POSITIVE';
  let interpretation = `Declared ${profile.enrolmentStatus.toLowerCase().replace('_', '-')} enrolment in ${profile.courseOrProgramme}.`;

  if (profile.enrolmentStatus === 'FULL_TIME') {
    raw = 35;
    interpretation = `Full-time declared enrolment (${profile.courseOrProgramme}, ${profile.academicYearOrSemester}).`;
  } else if (profile.enrolmentStatus === 'PART_TIME' || profile.enrolmentStatus === 'CONTINUING') {
    raw = 22;
  }

  return {
    id: 'student_education_continuity',
    label: 'Education Continuity',
    description: 'Declared enrolment status and programme continuity (institution prestige is never used).',
    measuredValue: profile.enrolmentStatus.replace('_', ' '),
    numericValue: raw,
    unit: 'enrolment status',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluateSupportRegularity(evidence: StudentFinancialEvidence | null): DemoFactorEvaluation {
  const bounds = STUDENT_SCORING_CONFIG.factorBounds.supportRegularity;
  if (!evidence) {
    return {
      id: 'student_support_regularity',
      label: 'Declared Support Regularity',
      description: 'Recurring scholarship, stipend, family support, or other declared regular support.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'INR/month',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'No recurring support information declared; treated neutrally.',
    };
  }

  const scholarshipMo =
    evidence.scholarshipAvailability === 'AVAILABLE'
      ? normalizeToMonthlyAmount(evidence.scholarshipAmount, evidence.scholarshipFrequency)
      : 0;
  const stipendMo =
    evidence.stipendAvailability === 'AVAILABLE'
      ? normalizeToMonthlyAmount(evidence.stipendAmount, evidence.stipendFrequency)
      : 0;
  const familyMo =
    evidence.familySupportAvailability === 'AVAILABLE'
      ? normalizeToMonthlyAmount(evidence.familySupportAmount, evidence.familySupportFrequency)
      : 0;
  const otherMo =
    evidence.otherSupportAvailability === 'AVAILABLE'
      ? normalizeToMonthlyAmount(evidence.otherSupportAmount, evidence.otherSupportFrequency)
      : 0;

  const totalSupportMo = scholarshipMo + stipendMo + familyMo + otherMo;
  const recurringCount = [
    scholarshipMo > 0 && evidence.scholarshipFrequency !== 'ONE_TIME',
    stipendMo > 0 && evidence.stipendFrequency !== 'ONE_TIME',
    familyMo > 0 && evidence.familySupportFrequency !== 'ONE_TIME',
    otherMo > 0 && evidence.otherSupportFrequency !== 'ONE_TIME',
  ].filter(Boolean).length;

  if (totalSupportMo === 0) {
    return {
      id: 'student_support_regularity',
      label: 'Declared Support Regularity',
      description: 'Recurring scholarship, stipend, family support, or other declared regular support.',
      measuredValue: 'None declared',
      numericValue: 0,
      unit: 'INR/month',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'NEUTRAL',
      interpretation: 'No scholarship, stipend, or family support declared; evaluated neutrally without penalty.',
    };
  }

  const raw = recurringCount >= 2 ? 48 : recurringCount === 1 ? 32 : 12;
  return {
    id: 'student_support_regularity',
    label: 'Declared Support Regularity',
    description: 'Recurring scholarship, stipend, family support, or other declared regular support.',
    measuredValue: `₹${totalSupportMo.toLocaleString('en-IN')}/mo (${recurringCount} recurring)`,
    numericValue: totalSupportMo,
    unit: 'INR/month',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: 'POSITIVE',
    interpretation: `${recurringCount} recurring declared support stream(s) totaling ₹${totalSupportMo.toLocaleString('en-IN')}/month (self-declared/demo).`,
  };
}

function evaluateStudentEarningsContinuity(
  evidence: StudentFinancialEvidence | null
): DemoFactorEvaluation {
  const bounds = STUDENT_SCORING_CONFIG.factorBounds.studentEarningsContinuity;
  if (!evidence) {
    return {
      id: 'student_earnings_continuity',
      label: 'Student Earnings Continuity',
      description: 'Optional part-time or internship earnings; missing earnings are never penalized.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'INR/month',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'No internship or part-time earnings provided; treated neutrally.',
    };
  }

  const internshipMo =
    evidence.internshipAvailability === 'AVAILABLE'
      ? normalizeToMonthlyAmount(evidence.internshipAmount, evidence.internshipFrequency)
      : 0;
  const partTimeMo =
    evidence.partTimeAvailability === 'AVAILABLE'
      ? normalizeToMonthlyAmount(evidence.partTimeAmount, evidence.partTimeFrequency)
      : 0;
  const earnedMo = internshipMo + partTimeMo;

  if (earnedMo === 0) {
    return {
      id: 'student_earnings_continuity',
      label: 'Student Earnings Continuity',
      description: 'Optional part-time or internship earnings; missing earnings are never penalized.',
      measuredValue: 'Not applicable / ₹0',
      numericValue: 0,
      unit: 'INR/month',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'NEUTRAL',
      interpretation: 'No personal earned income declared; students supported by scholarships or family are not penalized.',
    };
  }

  const raw = earnedMo >= 12000 ? 35 : earnedMo >= 5000 ? 22 : 12;
  return {
    id: 'student_earnings_continuity',
    label: 'Student Earnings Continuity',
    description: 'Optional part-time or internship earnings; missing earnings are never penalized.',
    measuredValue: `₹${earnedMo.toLocaleString('en-IN')}/mo`,
    numericValue: earnedMo,
    unit: 'INR/month',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: 'POSITIVE',
    interpretation: `Declared internship/part-time earnings of ₹${earnedMo.toLocaleString('en-IN')}/month supplement overall capacity.`,
  };
}

function evaluateStudentExpenseCoverage(evidence: StudentFinancialEvidence | null): DemoFactorEvaluation {
  const bounds = STUDENT_SCORING_CONFIG.factorBounds.expenseObligationCoverage;
  if (!evidence) {
    return {
      id: 'student_expense_coverage',
      label: 'Expense & Obligation Coverage',
      description: 'Declared recurring resources relative to education, living expenses, and obligations.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'coverage ratio',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Expense and obligation details unavailable; treated neutrally.',
    };
  }

  const availableResourceStreams: Array<{ amount: number | null | undefined; frequency: StudentFinancialEvidence['scholarshipFrequency'] }> = [
    ...(evidence.scholarshipAvailability === 'AVAILABLE'
      ? [{ amount: evidence.scholarshipAmount, frequency: evidence.scholarshipFrequency }]
      : []),
    ...(evidence.stipendAvailability === 'AVAILABLE'
      ? [{ amount: evidence.stipendAmount, frequency: evidence.stipendFrequency }]
      : []),
    ...(evidence.internshipAvailability === 'AVAILABLE'
      ? [{ amount: evidence.internshipAmount, frequency: evidence.internshipFrequency }]
      : []),
    ...(evidence.partTimeAvailability === 'AVAILABLE'
      ? [{ amount: evidence.partTimeAmount, frequency: evidence.partTimeFrequency }]
      : []),
    ...(evidence.familySupportAvailability === 'AVAILABLE'
      ? [{ amount: evidence.familySupportAmount, frequency: evidence.familySupportFrequency }]
      : []),
    ...(evidence.otherSupportAvailability === 'AVAILABLE'
      ? [{ amount: evidence.otherSupportAmount, frequency: evidence.otherSupportFrequency }]
      : []),
  ];

  const monthlyResources = availableResourceStreams.reduce(
    (sum, stream) =>
      sum +
      (stream.amount != null && Number.isFinite(stream.amount) && stream.amount > 0
        ? normalizeToMonthlyAmount(stream.amount, stream.frequency)
        : 0),
    0
  );

  const eduProvided = evidence.educationExpensesMonthly != null && Number.isFinite(evidence.educationExpensesMonthly);
  const livProvided = evidence.livingExpensesMonthly != null && Number.isFinite(evidence.livingExpensesMonthly);
  const oblProvided = evidence.existingObligationsMonthly != null && Number.isFinite(evidence.existingObligationsMonthly);

  if (!eduProvided && !livProvided && !oblProvided) {
    return {
      id: 'student_expense_coverage',
      label: 'Expense & Obligation Coverage',
      description: 'Declared recurring resources relative to education, living expenses, and obligations.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'coverage ratio',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Monthly expense figures were not provided; treated neutrally.',
    };
  }

  // Do not treat unavailable/missing resource evidence as ₹0 resources against declared expenses.
  if (availableResourceStreams.length === 0) {
    return {
      id: 'student_expense_coverage',
      label: 'Expense & Obligation Coverage',
      description: 'Declared recurring resources relative to education, living expenses, and obligations.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'coverage ratio',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'No available declared resource streams to compare against expenses; treated neutrally.',
    };
  }

  const eduExp = eduProvided ? Math.max(0, evidence.educationExpensesMonthly!) : 0;
  const livExp = livProvided ? Math.max(0, evidence.livingExpensesMonthly!) : 0;
  const oblExp = oblProvided ? Math.max(0, evidence.existingObligationsMonthly!) : 0;
  const totalOutflow = eduExp + livExp + oblExp;

  if (totalOutflow === 0) {
    return {
      id: 'student_expense_coverage',
      label: 'Expense & Obligation Coverage',
      description: 'Declared recurring resources relative to education, living expenses, and obligations.',
      measuredValue: monthlyResources > 0 ? 'Full surplus (₹0 declared outflow)' : '₹0 outflow',
      numericValue: monthlyResources > 0 ? 2 : 1,
      unit: 'coverage ratio',
      contribution: monthlyResources > 0 ? 45 : 0,
      maxImpact: bounds.max,
      evidenceStatus: monthlyResources > 0 ? 'POSITIVE' : 'NEUTRAL',
      interpretation: 'Minimal or zero monthly fixed expenses/obligations declared.',
    };
  }

  const ratio = Number((monthlyResources / totalOutflow).toFixed(2));
  let raw = 0;
  let status: DemoFactorEvaluation['evidenceStatus'] = 'NEUTRAL';
  let interpretation = 'Declared resources approximately match monthly expenses.';

  if (ratio >= 1.35) {
    raw = 55;
    status = 'POSITIVE';
    interpretation = `Declared resources cover ${ratio}x of monthly education, living, and obligation outflows.`;
  } else if (ratio >= 1.0) {
    raw = 28;
    status = 'POSITIVE';
    interpretation = `Declared resources cover ${ratio}x of monthly outflows with positive or balanced margin.`;
  } else if (ratio >= 0.75) {
    raw = -15;
    status = 'NEGATIVE';
    interpretation = `Declared resources cover ${Math.round(ratio * 100)}% of monthly outflows, leaving a modest gap.`;
  } else {
    raw = -45;
    status = 'NEGATIVE';
    interpretation = `Declared resources cover ${Math.round(ratio * 100)}% of monthly outflows.`;
  }

  return {
    id: 'student_expense_coverage',
    label: 'Expense & Obligation Coverage',
    description: 'Declared recurring resources relative to education, living expenses, and obligations.',
    measuredValue: `${ratio}x coverage`,
    numericValue: ratio,
    unit: 'ratio',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: status,
    interpretation,
  };
}

function evaluateStudentRepaymentExperience(
  declaration: ThinFileDeclaration | null
): DemoFactorEvaluation {
  const bounds = STUDENT_SCORING_CONFIG.factorBounds.declaredRepaymentExperience;
  if (
    !declaration ||
    declaration.priorRepaymentExperience === 'UNAVAILABLE' ||
    declaration.priorRepaymentExperience === 'NONE'
  ) {
    return {
      id: 'student_repayment_experience',
      label: 'Declared Repayment Experience',
      description: 'Optional self-reported repayment history; thin credit history is never penalized.',
      measuredValue:
        declaration?.thinFileStatus === 'NO_TRADITIONAL_CREDIT_HISTORY'
          ? 'No bureau history (Neutral)'
          : 'Unavailable',
      numericValue: null,
      unit: 'self-declared',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: declaration ? 'NEUTRAL' : 'UNAVAILABLE',
      interpretation:
        'Absence of traditional credit history is never treated as a negative risk factor.',
    };
  }

  if (declaration.priorRepaymentExperience === 'ON_TIME') {
    return {
      id: 'student_repayment_experience',
      label: 'Declared Repayment Experience',
      description: 'Optional self-reported repayment history; thin credit history is never penalized.',
      measuredValue: 'On-time (Self-declared)',
      numericValue: 1,
      unit: 'self-declared',
      contribution: clamp(24, bounds.min, bounds.max),
      maxImpact: bounds.max,
      evidenceStatus: 'POSITIVE',
      interpretation: 'Self-reported on-time settlement on prior small obligations (not bureau-verified).',
    };
  }

  return {
    id: 'student_repayment_experience',
    label: 'Declared Repayment Experience',
    description: 'Optional self-reported repayment history; thin credit history is never penalized.',
    measuredValue: 'Occasional delay (Self-declared)',
    numericValue: 0,
    unit: 'self-declared',
    contribution: clamp(-18, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: 'NEGATIVE',
    interpretation: 'Self-reported occasional delay on prior obligations.',
  };
}

function evaluateStudentBuffer(evidence: StudentFinancialEvidence | null): DemoFactorEvaluation {
  const bounds = STUDENT_SCORING_CONFIG.factorBounds.financialBuffer;
  if (!evidence || evidence.liquidBufferAmount === null || evidence.liquidBufferAmount === undefined) {
    return {
      id: 'student_financial_buffer',
      label: 'Declared Financial Buffer',
      description: 'Optional liquid buffer after near-term expenses; missing buffer is neutral.',
      measuredValue: 'Unavailable',
      numericValue: null,
      unit: 'INR',
      contribution: 0,
      maxImpact: bounds.max,
      evidenceStatus: 'UNAVAILABLE',
      interpretation: 'Liquid buffer was not provided; treated neutrally without penalty.',
    };
  }

  const buffer = evidence.liquidBufferAmount;
  const raw = buffer >= 25000 ? 28 : buffer >= 10000 ? 16 : buffer > 0 ? 8 : 0;
  return {
    id: 'student_financial_buffer',
    label: 'Declared Financial Buffer',
    description: 'Optional liquid buffer after near-term expenses; missing buffer is neutral.',
    measuredValue: `₹${buffer.toLocaleString('en-IN')}`,
    numericValue: buffer,
    unit: 'INR',
    contribution: clamp(raw, bounds.min, bounds.max),
    maxImpact: bounds.max,
    evidenceStatus: raw > 0 ? 'POSITIVE' : 'NEUTRAL',
    interpretation:
      raw > 0
        ? `Declared liquid buffer of ₹${buffer.toLocaleString('en-IN')} provides short-term cushion.`
        : 'Zero liquid buffer declared; evaluated neutrally.',
  };
}

export function computeStudentDeterministicAssessment(
  input: StudentScoringInput
): StudentScoringOutput {
  const { studentProfile, evidence, thinFileDeclaration, hasActiveConsent } = input;
  const thinFileStatus: ThinFileStatus =
    thinFileDeclaration?.thinFileStatus ?? 'NO_TRADITIONAL_CREDIT_HISTORY';

  if (!hasActiveConsent) {
    return {
      eligibilityStatus: 'CONSENT_REQUIRED',
      score: null,
      riskLevel: 'INSUFFICIENT',
      riskProbability: null,
      confidence: 0,
      thinFileStatus,
      evidenceCoveragePct: 0,
      missingSignals: ['Active applicant consent for education and support data is required'],
      factorEvaluations: [],
      disclaimer: RULE_BASED_DISCLAIMER,
    };
  }

  const eduFactor = evaluateEducationContinuity(studentProfile);
  const supportFactor = evaluateSupportRegularity(evidence);
  const earningsFactor = evaluateStudentEarningsContinuity(evidence);
  const coverageFactor = evaluateStudentExpenseCoverage(evidence);
  const repaymentFactor = evaluateStudentRepaymentExperience(thinFileDeclaration);
  const bufferFactor = evaluateStudentBuffer(evidence);

  const coreFactors = [
    eduFactor,
    supportFactor,
    earningsFactor,
    coverageFactor,
    repaymentFactor,
    bufferFactor,
  ];
  const availableCategories = coreFactors.filter((f) => f.evidenceStatus !== 'UNAVAILABLE').length;
  const evidenceCoveragePct = Math.round((availableCategories / coreFactors.length) * 100);

  const completenessContribution =
    evidenceCoveragePct >= 65 ? 25 : evidenceCoveragePct >= 40 ? 12 : 0;
  const completenessFactor: DemoFactorEvaluation = {
    id: 'student_evidence_completeness',
    label: 'Evidence Completeness & Provenance',
    description: 'Share of student evidence categories provided (distinct from default probability).',
    measuredValue: `${evidenceCoveragePct}% (${availableCategories}/${coreFactors.length} categories)`,
    numericValue: evidenceCoveragePct,
    unit: 'percent',
    contribution: completenessContribution,
    maxImpact: STUDENT_SCORING_CONFIG.factorBounds.evidenceCompleteness.max,
    evidenceStatus: evidenceCoveragePct >= 40 ? 'POSITIVE' : 'NEUTRAL',
    interpretation: `${availableCategories} of ${coreFactors.length} student evidence categories supplied (self-declared/demo).`,
  };

  const allFactors = [...coreFactors, completenessFactor];
  const missingSignals: string[] = [];

  if (eduFactor.evidenceStatus === 'UNAVAILABLE') {
    missingSignals.push('Student enrolment and academic programme details');
  }
  const hasFinancialEvidence =
    supportFactor.evidenceStatus !== 'UNAVAILABLE' ||
    coverageFactor.evidenceStatus !== 'UNAVAILABLE' ||
    earningsFactor.evidenceStatus !== 'UNAVAILABLE';
  if (!hasFinancialEvidence) {
    missingSignals.push(
      'At least one declared support, earnings, or expense/obligation record'
    );
  }

  if (
    missingSignals.length > 0 ||
    availableCategories < STUDENT_SCORING_CONFIG.evidenceMinimums.minAvailableEvidenceCategories
  ) {
    return {
      eligibilityStatus: 'INSUFFICIENT_EVIDENCE',
      score: null,
      riskLevel: 'INSUFFICIENT',
      riskProbability: null,
      confidence: Number((evidenceCoveragePct / 100).toFixed(2)),
      thinFileStatus,
      evidenceCoveragePct,
      missingSignals:
        missingSignals.length > 0
          ? missingSignals
          : ['Additional student support or expense details required for rule-based assessment'],
      factorEvaluations: allFactors,
      disclaimer: RULE_BASED_DISCLAIMER,
    };
  }

  const totalContribution = allFactors.reduce((sum, f) => sum + f.contribution, 0);
  const score = clamp(
    Math.round(STUDENT_SCORING_CONFIG.scoreRange.baseline + totalContribution),
    STUDENT_SCORING_CONFIG.scoreRange.minimum,
    STUDENT_SCORING_CONFIG.scoreRange.maximum
  );
  const riskLevel = assignRiskCategory(score, 'ELIGIBLE');
  const riskProbability = Number(
    clamp(
      ((STUDENT_SCORING_CONFIG.scoreRange.maximum - score) /
        (STUDENT_SCORING_CONFIG.scoreRange.maximum - STUDENT_SCORING_CONFIG.scoreRange.minimum)) *
        0.65 +
        0.08,
      0.05,
      0.85
    ).toFixed(2)
  );

  return {
    eligibilityStatus: 'ELIGIBLE',
    score,
    riskLevel,
    riskProbability,
    confidence: Number((evidenceCoveragePct / 100).toFixed(2)),
    thinFileStatus,
    evidenceCoveragePct,
    missingSignals: [],
    factorEvaluations: allFactors,
    disclaimer: RULE_BASED_DISCLAIMER,
  };
}
