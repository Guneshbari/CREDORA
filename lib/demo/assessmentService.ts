// CREDORA Assessment Orchestration Service
// Coordinates consent validation, metric calculation, deterministic rule-based scoring,
// deduplication, and persistence through centralized Milestone 3 selectors and mutations.

import { calculateFinancialMetrics } from './financialMetrics';
import {
  recordBlockedAssessmentAudit,
  saveGeneratedAssessmentRecord,
} from './mutations';
import { SCORING_CONFIG, STUDENT_SCORING_CONFIG } from './scoringConfig';
import {
  computeDeterministicAssessment,
  computeStudentDeterministicAssessment,
} from './scoringEngine';
import {
  getActiveConsentsByApplication,
  getApplicantProfileById,
  getApplicantSegmentByProfileId,
  getApplicationById,
  getFinancialSignalsByApplication,
  getLatestAssessmentByApplication,
  getStudentEvidenceByApplication,
  getStudentProfileByProfileId,
  getTelemetryByApplication,
  getThinFileDeclaration,
  hasActiveConsent,
} from './selectors';
import type { DemoAssessmentRecord, DemoFactorEvaluation } from './types';

export class AssessmentConsentError extends Error {
  public readonly applicationId: string;

  constructor(applicationId: string, message?: string) {
    super(
      message ||
        `Active applicant consent is required before generating an assessment for ${applicationId}.`
    );
    this.name = 'AssessmentConsentError';
    this.applicationId = applicationId;
  }
}

export class AssessmentNotFoundError extends Error {
  constructor(applicationId: string) {
    super(`Application not found: ${applicationId}`);
    this.name = 'AssessmentNotFoundError';
  }
}

export interface GenerateAssessmentOptions {
  applicationId: string;
  actorId?: string | null;
  actorRole?: string;
  regenerate?: boolean;
}

function buildInputFingerprint(parts: {
  applicationId: string;
  tenureMonths: number | null;
  telemetryId: string | null;
  signalId: string | null;
  consentIds: string[];
}): string {
  return [
    parts.applicationId,
    parts.tenureMonths ?? 'na',
    parts.telemetryId ?? 'no-tel',
    parts.signalId ?? 'no-sig',
    parts.consentIds.slice().sort().join(',') || 'no-cns',
  ].join('|');
}

function mapFactorsToExplanationPayload(factors: DemoFactorEvaluation[]) {
  const protective = factors
    .filter((f) => f.evidenceStatus === 'POSITIVE')
    .map((f) => ({
      factor_name: f.label,
      technical_feature: f.id,
      borrower_explanation: f.interpretation,
      impact_direction: 'associated with lower predicted risk',
      attribution_value: Number((f.contribution / 100).toFixed(2)),
    }));

  const risk = factors
    .filter((f) => f.evidenceStatus === 'NEGATIVE')
    .map((f) => ({
      factor_name: f.label,
      technical_feature: f.id,
      borrower_explanation: f.interpretation,
      impact_direction: 'associated with higher predicted risk',
      attribution_value: Number((f.contribution / 100).toFixed(2)),
    }));

  const shapValues = factors
    .filter((f) => f.evidenceStatus !== 'UNAVAILABLE')
    .map((f) => ({
      feature: f.id,
      displayName: f.label,
      contributionValue: Number((f.contribution / 100).toFixed(2)),
      direction: f.contribution >= 0 ? 'POSITIVE' : 'NEGATIVE',
      explanationText: f.interpretation,
    }));

  return { protective, risk, shapValues };
}

export function generateAssessmentForApplication(
  options: GenerateAssessmentOptions
): DemoAssessmentRecord {
  const { applicationId, actorId, actorRole, regenerate = false } = options;

  const application = getApplicationById(applicationId);
  if (!application) {
    throw new AssessmentNotFoundError(applicationId);
  }

  // 1. Validate active consent strictly
  const consentActive = hasActiveConsent(applicationId);
  if (!consentActive) {
    recordBlockedAssessmentAudit(
      applicationId,
      'Missing or revoked applicant consent',
      actorId ?? null
    );
    throw new AssessmentConsentError(applicationId);
  }

  const profile = getApplicantProfileById(application.applicant_profile_id);
  const segment = getApplicantSegmentByProfileId(application.applicant_profile_id);
  const activeConsents = getActiveConsentsByApplication(applicationId);

  if (segment === 'STUDENT') {
    const studentProfile = getStudentProfileByProfileId(application.applicant_profile_id);
    const studentEvidence = getStudentEvidenceByApplication(applicationId);
    const thinFileDecl =
      getThinFileDeclaration(applicationId) ||
      getThinFileDeclaration(application.applicant_profile_id);

    const fingerprint = buildInputFingerprint({
      applicationId,
      tenureMonths: null,
      telemetryId: studentProfile ? 'stu-prof' : 'no-stu-prof',
      signalId: studentEvidence?.id ?? null,
      consentIds: activeConsents.map((c) => c.id),
    });

    const existingLatest = getLatestAssessmentByApplication(applicationId);
    if (
      !regenerate &&
      existingLatest &&
      existingLatest.scoringMethod === 'RULE_BASED_DEMO' &&
      existingLatest.inputFingerprint === fingerprint
    ) {
      return existingLatest;
    }

    const scoring = computeStudentDeterministicAssessment({
      studentProfile,
      evidence: studentEvidence,
      thinFileDeclaration: thinFileDecl,
      hasActiveConsent: consentActive,
    });

    const { protective, risk, shapValues } = mapFactorsToExplanationPayload(
      scoring.factorEvaluations
    );
    const keyFactors = scoring.factorEvaluations
      .filter((f) => f.evidenceStatus === 'POSITIVE' || f.evidenceStatus === 'NEGATIVE')
      .map((f) =>
        `${f.evidenceStatus === 'POSITIVE' ? '[Strength]' : '[Attention]'} ${f.label}: ${f.interpretation}`
      );
    const recommendations =
      scoring.eligibilityStatus !== 'ELIGIBLE'
        ? [
            'Complete your student enrolment details (institution, programme, and academic status).',
            'Provide at least one declared financial support, earnings, or monthly expense record.',
          ]
        : [
            'Keep scholarship, stipend, or internship documentation details up to date.',
            'Optional: adding a declared liquid buffer or prior repayment record improves evidence coverage.',
          ];

    return saveGeneratedAssessmentRecord(
      {
        application_id: applicationId,
        model_version_id: STUDENT_SCORING_CONFIG.modelId,
        credit_score: scoring.score,
        score: scoring.score,
        risk_probability: scoring.riskProbability,
        risk_level: scoring.riskLevel,
        confidence: scoring.confidence,
        assessment_status:
          scoring.eligibilityStatus === 'ELIGIBLE' ? 'COMPLETED' : 'MANUAL_REVIEW',
        model_name: STUDENT_SCORING_CONFIG.modelName,
        model_version: STUDENT_SCORING_CONFIG.modelVersion,
        key_factors: keyFactors,
        explanation: {
          applicant_segment: 'STUDENT',
          thin_file_status: scoring.thinFileStatus,
          segment_assessment_status:
            scoring.eligibilityStatus === 'ELIGIBLE'
              ? 'ELIGIBLE_FOR_DEMO_ASSESSMENT'
              : 'INSUFFICIENT_EVIDENCE',
          evidence_coverage_pct: scoring.evidenceCoveragePct,
          is_insufficient_evidence: scoring.eligibilityStatus !== 'ELIGIBLE',
          missing_signals: scoring.missingSignals,
          disclaimer: scoring.disclaimer,
          key_protective_factors: protective,
          key_risk_factors: risk,
          shap_values: shapValues,
          recommendations,
          scoring_method: 'RULE_BASED_DEMO',
        },
        isIllustrative: false,
        scoringMethod: 'RULE_BASED_DEMO',
        disclaimer: scoring.disclaimer,
        isDemo: true,
        applicantSegment: 'STUDENT',
        thinFileStatus: scoring.thinFileStatus,
        segmentAssessmentStatus:
          scoring.eligibilityStatus === 'ELIGIBLE'
            ? 'ELIGIBLE_FOR_DEMO_ASSESSMENT'
            : 'INSUFFICIENT_EVIDENCE',
        evidenceCoveragePct: scoring.evidenceCoveragePct,
        eligibilityStatus: scoring.eligibilityStatus,
        inputFingerprint: fingerprint,
        factorEvaluations: scoring.factorEvaluations,
      },
      {
        isRegeneration: regenerate,
        actorId: actorId ?? null,
        actorRole: actorRole ?? 'SYSTEM',
      }
    );
  }

  const signals = getFinancialSignalsByApplication(applicationId);
  const telemetryList = getTelemetryByApplication(applicationId);

  const latestSignal = signals.length > 0 ? signals[signals.length - 1] : null;
  const latestTelemetry = telemetryList.length > 0 ? telemetryList[telemetryList.length - 1] : null;

  const tenureMonths =
    profile?.experience_months ??
    (profile?.years_working != null ? Math.round(Number(profile.years_working) * 12) : null);

  const fingerprint = buildInputFingerprint({
    applicationId,
    tenureMonths,
    telemetryId: latestTelemetry?.id ?? null,
    signalId: latestSignal?.id ?? null,
    consentIds: activeConsents.map((c) => c.id),
  });

  // 2. Prevent duplicate assessment creation on repeated identical requests unless regenerate=true
  const existingLatest = getLatestAssessmentByApplication(applicationId);
  if (
    !regenerate &&
    existingLatest &&
    existingLatest.scoringMethod === 'RULE_BASED_DEMO' &&
    existingLatest.inputFingerprint === fingerprint
  ) {
    return existingLatest;
  }

  // 3. Calculate metrics & deterministic score
  const metrics = calculateFinancialMetrics({
    telemetry: latestTelemetry,
    signal: latestSignal,
    declaredMonthlyObligation:
      latestSignal?.existing_obligation != null ? Number(latestSignal.existing_obligation) : null,
  });

  const scoring = computeDeterministicAssessment({
    metrics,
    tenureMonths,
    hasActiveConsent: consentActive,
  });

  const { protective, risk, shapValues } = mapFactorsToExplanationPayload(
    scoring.factorEvaluations
  );

  const keyFactors = scoring.factorEvaluations
    .filter((f) => f.evidenceStatus === 'POSITIVE' || f.evidenceStatus === 'NEGATIVE')
    .map((f) =>
      `${f.evidenceStatus === 'POSITIVE' ? '[Strength]' : '[Attention]'} ${f.label}: ${f.interpretation}`
    );

  const recommendations =
    scoring.eligibilityStatus !== 'ELIGIBLE'
      ? [
          'Provide at least 30 days of continuous synthetic platform or UPI inflow observations.',
          'Ensure active applicant data-processing consent is granted before re-evaluating.',
        ]
      : [
          'Maintain consistent weekly platform activity to support steady inflow cadence.',
          'Keep monthly fixed obligations balanced relative to average weekly earnings.',
        ];

  // 4. Persist through centralized mutation (preserves all previous assessment history)
  return saveGeneratedAssessmentRecord(
    {
      application_id: applicationId,
      model_version_id: SCORING_CONFIG.modelId,
      credit_score: scoring.score,
      score: scoring.score,
      risk_probability: scoring.riskProbability,
      risk_level: scoring.riskLevel,
      confidence: scoring.confidence,
      debt_to_income: metrics.obligationToIncomeRatio,
      utilization: metrics.obligationToIncomeRatio,
      income_stability: metrics.incomeConsistency,
      repayment_reliability: metrics.payoutRegularity,
      assessment_status:
        scoring.eligibilityStatus === 'ELIGIBLE' ? 'COMPLETED' : 'MANUAL_REVIEW',
      model_name: SCORING_CONFIG.modelName,
      model_version: SCORING_CONFIG.modelVersion,
      key_factors: keyFactors,
      explanation: {
        is_insufficient_evidence: scoring.eligibilityStatus !== 'ELIGIBLE',
        missing_signals: scoring.missingSignals,
        disclaimer: scoring.disclaimer,
        key_protective_factors: protective,
        key_risk_factors: risk,
        shap_values: shapValues,
        recommendations,
        scoring_method: 'RULE_BASED_DEMO',
      },
      volatility_profile: {
        income_frequency: 'weekly',
        income_volatility_index: metrics.incomeVolatility ?? 0,
        income_trend:
          metrics.incomeVolatility !== null && metrics.incomeVolatility > 0.35
            ? 'volatile_stable'
            : 'stable',
        recovery_rate_after_low_income: metrics.incomeRecoveryRate,
        average_weekly_inflow: metrics.averageWeeklyIncome,
        repayment_history_rate:
          metrics.payoutRegularity !== null ? Math.round(metrics.payoutRegularity * 100) : 0,
      },
      isIllustrative: false,
      scoringMethod: 'RULE_BASED_DEMO',
      disclaimer: scoring.disclaimer,
      isDemo: true,
      eligibilityStatus: scoring.eligibilityStatus,
      inputFingerprint: fingerprint,
      metricsSnapshot: metrics,
      factorEvaluations: scoring.factorEvaluations,
    },
    {
      isRegeneration: regenerate,
      actorId: actorId ?? null,
      actorRole: actorRole ?? 'SYSTEM',
    }
  );
}
