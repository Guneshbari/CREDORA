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

function canonicalizeValue(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalizeValue(record[key]);
    }
    return sorted;
  }
  return String(value);
}

/**
 * Pure deterministic 64-bit FNV-1a-style hash (two independent 32-bit lanes)
 * over canonicalized JSON. Works identically in browser and Node without crypto deps.
 */
function hashCanonicalPayload(prefix: string, payload: unknown): string {
  const serialized = JSON.stringify(canonicalizeValue(payload));
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${prefix}-${part1}${part2}`;
}

export function buildStudentInputFingerprint(parts: {
  application: {
    id: string;
    applicant_profile_id: string;
    requested_loan_amount: number | string;
    loan_purpose?: string | null;
    preferred_repayment_period?: number | null;
    status: string;
  };
  profile: {
    id: string;
    applicant_segment?: string;
    work_type?: string | null;
    gig_work_type?: string | null;
    declared_monthly_income?: number | string | null;
  } | null;
  studentProfile: {
    applicantProfileId: string;
    institutionName: string;
    institutionType: string;
    courseOrProgramme: string;
    fieldOfStudy: string;
    academicYearOrSemester: string;
    expectedGraduationMonthYear: string;
    enrolmentStatus: string;
    scholarshipStatus: string;
    internshipStatus: string;
    partTimeStatus: string;
    city: string;
  } | null;
  studentEvidence: Record<string, unknown> | null;
  thinFileDeclaration: {
    id: string;
    applicationId?: string | null;
    applicantProfileId: string;
    thinFileStatus: string;
    hasPriorCreditAccounts: boolean | null;
    creditHistoryDurationMonths: number | null;
    priorRepaymentExperience: string;
    evidenceSource: string;
    availabilityStatus: string;
  } | null;
  consentIds: string[];
  hasActiveConsent: boolean;
  modelVersion: string;
}): string {
  const ev = parts.studentEvidence;
  return hashCanonicalPayload('fp-stu-v2', {
    segment: 'STUDENT',
    modelVersion: parts.modelVersion,
    hasActiveConsent: parts.hasActiveConsent,
    consentIds: parts.consentIds.slice().sort(),
    application: {
      id: parts.application.id,
      applicant_profile_id: parts.application.applicant_profile_id,
      requested_loan_amount: Number(parts.application.requested_loan_amount),
      loan_purpose: parts.application.loan_purpose ?? null,
      preferred_repayment_period: parts.application.preferred_repayment_period ?? null,
      status: parts.application.status,
    },
    applicantProfile: parts.profile
      ? {
          id: parts.profile.id,
          applicant_segment: parts.profile.applicant_segment ?? null,
          work_type: parts.profile.work_type ?? null,
          gig_work_type: parts.profile.gig_work_type ?? null,
          declared_monthly_income:
            parts.profile.declared_monthly_income != null
              ? Number(parts.profile.declared_monthly_income)
              : null,
        }
      : null,
    studentProfile: parts.studentProfile
      ? {
          applicantProfileId: parts.studentProfile.applicantProfileId,
          institutionName: parts.studentProfile.institutionName,
          institutionType: parts.studentProfile.institutionType,
          courseOrProgramme: parts.studentProfile.courseOrProgramme,
          fieldOfStudy: parts.studentProfile.fieldOfStudy,
          academicYearOrSemester: parts.studentProfile.academicYearOrSemester,
          expectedGraduationMonthYear: parts.studentProfile.expectedGraduationMonthYear,
          enrolmentStatus: parts.studentProfile.enrolmentStatus,
          scholarshipStatus: parts.studentProfile.scholarshipStatus,
          internshipStatus: parts.studentProfile.internshipStatus,
          partTimeStatus: parts.studentProfile.partTimeStatus,
          city: parts.studentProfile.city,
        }
      : null,
    studentEvidence: ev
      ? {
          id: ev.id ?? null,
          scholarshipAmount: ev.scholarshipAmount ?? null,
          scholarshipFrequency: ev.scholarshipFrequency ?? null,
          scholarshipDurationMonths: ev.scholarshipDurationMonths ?? null,
          scholarshipSource: ev.scholarshipSource ?? null,
          scholarshipProvenance: ev.scholarshipProvenance ?? null,
          scholarshipAvailability: ev.scholarshipAvailability ?? null,
          stipendAmount: ev.stipendAmount ?? null,
          stipendFrequency: ev.stipendFrequency ?? null,
          stipendDurationMonths: ev.stipendDurationMonths ?? null,
          stipendSource: ev.stipendSource ?? null,
          stipendProvenance: ev.stipendProvenance ?? null,
          stipendAvailability: ev.stipendAvailability ?? null,
          partTimeAmount: ev.partTimeAmount ?? null,
          partTimeFrequency: ev.partTimeFrequency ?? null,
          partTimeSource: ev.partTimeSource ?? null,
          partTimeProvenance: ev.partTimeProvenance ?? null,
          partTimeAvailability: ev.partTimeAvailability ?? null,
          internshipAmount: ev.internshipAmount ?? null,
          internshipFrequency: ev.internshipFrequency ?? null,
          internshipSource: ev.internshipSource ?? null,
          internshipProvenance: ev.internshipProvenance ?? null,
          internshipAvailability: ev.internshipAvailability ?? null,
          familySupportAmount: ev.familySupportAmount ?? null,
          familySupportFrequency: ev.familySupportFrequency ?? null,
          familySupportProvenance: ev.familySupportProvenance ?? null,
          familySupportAvailability: ev.familySupportAvailability ?? null,
          otherSupportAmount: ev.otherSupportAmount ?? null,
          otherSupportFrequency: ev.otherSupportFrequency ?? null,
          otherSupportCategory: ev.otherSupportCategory ?? null,
          otherSupportProvenance: ev.otherSupportProvenance ?? null,
          otherSupportAvailability: ev.otherSupportAvailability ?? null,
          educationExpensesMonthly: ev.educationExpensesMonthly ?? null,
          livingExpensesMonthly: ev.livingExpensesMonthly ?? null,
          existingObligationsMonthly: ev.existingObligationsMonthly ?? null,
          liquidBufferAmount: ev.liquidBufferAmount ?? null,
          transactionEvidenceStatus: ev.transactionEvidenceStatus ?? null,
        }
      : null,
    thinFileDeclaration: parts.thinFileDeclaration
      ? {
          id: parts.thinFileDeclaration.id,
          applicationId: parts.thinFileDeclaration.applicationId ?? null,
          applicantProfileId: parts.thinFileDeclaration.applicantProfileId,
          thinFileStatus: parts.thinFileDeclaration.thinFileStatus,
          hasPriorCreditAccounts: parts.thinFileDeclaration.hasPriorCreditAccounts,
          creditHistoryDurationMonths: parts.thinFileDeclaration.creditHistoryDurationMonths,
          priorRepaymentExperience: parts.thinFileDeclaration.priorRepaymentExperience,
          evidenceSource: parts.thinFileDeclaration.evidenceSource,
          availabilityStatus: parts.thinFileDeclaration.availabilityStatus,
        }
      : null,
  });
}

export function buildGigInputFingerprint(parts: {
  application: {
    id: string;
    applicant_profile_id: string;
    requested_loan_amount: number | string;
    loan_purpose?: string | null;
    preferred_repayment_period?: number | null;
    status: string;
  };
  profile: {
    id: string;
    applicant_segment?: string;
    work_type?: string | null;
    gig_work_type?: string | null;
    experience_months?: number | null;
    years_working?: number | null;
    average_working_days?: number | null;
    average_working_days_per_week?: number | null;
    declared_monthly_income?: number | string | null;
    primary_income_source?: string | null;
  } | null;
  tenureMonths: number | null;
  signal: Record<string, unknown> | null;
  telemetry: {
    id: string;
    observedDays: number;
    activeDays: number;
    workFrequencyPerWeek: number;
    platforms: string[];
    activeSignalGroups: string[];
    observedPeriodStart: string;
    observedPeriodEnd: string;
    weeklyPayouts: Array<{
      cycleIndex: number;
      payoutTimestamp: string;
      netAmount: number;
      grossAmount: number;
      activeDays: number;
      platformName: string;
    }>;
    dailyActivity: Array<{
      date: string;
      hoursWorked: number;
      isActive: boolean;
      netEarnings: number;
      grossEarnings: number;
      platformFee: number;
    }>;
  } | null;
  consentIds: string[];
  hasActiveConsent: boolean;
  modelVersion: string;
}): string {
  const sig = parts.signal;
  const tel = parts.telemetry;
  return hashCanonicalPayload('fp-gig-v2', {
    segment: 'GIG_WORKER',
    modelVersion: parts.modelVersion,
    hasActiveConsent: parts.hasActiveConsent,
    consentIds: parts.consentIds.slice().sort(),
    tenureMonths: parts.tenureMonths,
    application: {
      id: parts.application.id,
      applicant_profile_id: parts.application.applicant_profile_id,
      requested_loan_amount: Number(parts.application.requested_loan_amount),
      loan_purpose: parts.application.loan_purpose ?? null,
      preferred_repayment_period: parts.application.preferred_repayment_period ?? null,
      status: parts.application.status,
    },
    profile: parts.profile
      ? {
          id: parts.profile.id,
          applicant_segment: parts.profile.applicant_segment ?? null,
          work_type: parts.profile.work_type ?? null,
          gig_work_type: parts.profile.gig_work_type ?? null,
          experience_months: parts.profile.experience_months ?? null,
          years_working: parts.profile.years_working ?? null,
          average_working_days: parts.profile.average_working_days ?? null,
          average_working_days_per_week: parts.profile.average_working_days_per_week ?? null,
          declared_monthly_income:
            parts.profile.declared_monthly_income != null
              ? Number(parts.profile.declared_monthly_income)
              : null,
          primary_income_source: parts.profile.primary_income_source ?? null,
        }
      : null,
    signal: sig
      ? {
          id: sig.id ?? null,
          source: sig.source ?? null,
          average_income: sig.average_income != null ? Number(sig.average_income) : null,
          median_income: sig.median_income != null ? Number(sig.median_income) : null,
          income_volatility: sig.income_volatility != null ? Number(sig.income_volatility) : null,
          income_trend: sig.income_trend ?? null,
          active_days: sig.active_days != null ? Number(sig.active_days) : null,
          payment_regularity: sig.payment_regularity != null ? Number(sig.payment_regularity) : null,
          cashflow_buffer: sig.cashflow_buffer != null ? Number(sig.cashflow_buffer) : null,
          existing_obligation:
            sig.existing_obligation != null ? Number(sig.existing_obligation) : null,
          platform_rating: sig.platform_rating != null ? Number(sig.platform_rating) : null,
          repayment_reliability:
            sig.repayment_reliability != null ? Number(sig.repayment_reliability) : null,
          measurement_period_start: sig.measurement_period_start ?? null,
          measurement_period_end: sig.measurement_period_end ?? null,
        }
      : null,
    telemetry: tel
      ? {
          id: tel.id,
          observedDays: tel.observedDays,
          activeDays: tel.activeDays,
          workFrequencyPerWeek: tel.workFrequencyPerWeek,
          platforms: tel.platforms.slice().sort(),
          activeSignalGroups: tel.activeSignalGroups.slice().sort(),
          observedPeriodStart: tel.observedPeriodStart,
          observedPeriodEnd: tel.observedPeriodEnd,
          weeklyPayouts: tel.weeklyPayouts.map((p) => ({
            cycleIndex: p.cycleIndex,
            payoutTimestamp: p.payoutTimestamp,
            netAmount: p.netAmount,
            grossAmount: p.grossAmount,
            activeDays: p.activeDays,
            platformName: p.platformName,
          })),
          dailyActivityCount: tel.dailyActivity.length,
          dailyActivityTotals: tel.dailyActivity.reduce(
            (acc, d) => {
              acc.activeDays += d.isActive ? 1 : 0;
              acc.hours += d.hoursWorked;
              acc.net += d.netEarnings;
              acc.gross += d.grossEarnings;
              acc.fee += d.platformFee;
              return acc;
            },
            { activeDays: 0, hours: 0, net: 0, gross: 0, fee: 0 }
          ),
        }
      : null,
  });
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

    const fingerprint = buildStudentInputFingerprint({
      application,
      profile: profile ?? null,
      studentProfile,
      studentEvidence: studentEvidence as unknown as Record<string, unknown> | null,
      thinFileDeclaration: thinFileDecl,
      consentIds: activeConsents.map((c) => c.id),
      hasActiveConsent: consentActive,
      modelVersion: STUDENT_SCORING_CONFIG.modelVersion,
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

  const fingerprint = buildGigInputFingerprint({
    application,
    profile: profile ?? null,
    tenureMonths,
    signal: latestSignal as unknown as Record<string, unknown> | null,
    telemetry: latestTelemetry,
    consentIds: activeConsents.map((c) => c.id),
    hasActiveConsent: consentActive,
    modelVersion: SCORING_CONFIG.modelVersion,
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
