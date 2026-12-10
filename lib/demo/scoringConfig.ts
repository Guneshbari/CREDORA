// CREDORA Deterministic Scoring & Telemetry Configuration
// Centralized thresholds, factor bounds, minimum observation rules, and disclosures.
// NOTE: All weights and thresholds are illustrative demonstration rules—NOT empirically
// calibrated ML parameters or credit-bureau underwriting rules.

export const RULE_BASED_DISCLAIMER =
  'CREDORA demo assessments use synthetic data and illustrative deterministic rules. They are not trained ML predictions, credit-bureau scores, or real lending decisions.' as const;

export const SCORING_CONFIG = {
  modelId: 'MV-240',
  modelName: 'CREDORA Deterministic Rule Rubric',
  modelVersion: 'demo-v1.0',

  scoreRange: {
    minimum: 300,
    maximum: 850,
    baseline: 580,
  },

  observationMinimums: {
    minObservedDays: 30,
    minActiveDays: 12,
    minWeeklyPayouts: 4,
  },

  riskCategoryThresholds: {
    lowerRiskMinScore: 720,
    moderateRiskMinScore: 640,
  },

  // Bounded illustrative factor weights (max positive / max negative point impact)
  factorBounds: {
    incomeConsistency: { min: -55, max: 65 },
    incomeVolatility: { min: -55, max: 65 },
    payoutRegularity: { min: -45, max: 50 },
    activeWorkHistory: { min: -35, max: 45 },
    platformTenure: { min: -20, max: 40 },
    obligationToIncome: { min: -60, max: 55 },
  },
} as const;

/**
 * Separate illustrative demonstration configuration for Indian Student thin-file pathways.
 * Does NOT require 30-day gig-worker payout telemetry.
 * All thresholds are uncalibrated demonstration rules—NOT ML weights or bureau rules.
 */
export const STUDENT_SCORING_CONFIG = {
  modelId: 'MV-240',
  modelName: 'CREDORA Student Thin-File Rule Rubric',
  modelVersion: 'demo-student-v1.0',

  scoreRange: {
    minimum: 300,
    maximum: 850,
    baseline: 580,
  },

  evidenceMinimums: {
    // Student requires enrolment details plus at least 1 financial resource/support or expense category
    minAvailableEvidenceCategories: 2,
  },

  riskCategoryThresholds: {
    lowerRiskMinScore: 720,
    moderateRiskMinScore: 640,
  },

  factorBounds: {
    educationContinuity: { min: -15, max: 40 },
    supportRegularity: { min: -10, max: 55 },
    studentEarningsContinuity: { min: 0, max: 40 },
    expenseObligationCoverage: { min: -55, max: 65 },
    evidenceCompleteness: { min: -10, max: 35 },
    declaredRepaymentExperience: { min: -20, max: 30 },
    financialBuffer: { min: 0, max: 30 },
  },
} as const;
