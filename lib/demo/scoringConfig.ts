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
