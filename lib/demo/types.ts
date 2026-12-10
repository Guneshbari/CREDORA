// CREDORA Demo Infrastructure Types
// Centralized domain and persistence schema for the local browser demo store.
// Reuses canonical types from @/types and @/lib/api/types without duplication.

import type {
  ApplicantSegment,
  SegmentAssessmentStatus,
  StudentFinancialEvidence,
  StudentProfileDetails,
  ThinFileDeclaration,
  ThinFileStatus,
  UserRole,
} from '@/types';
import type {
  BackendApplicantProfileResponse,
  BackendApplicationResponse,
  BackendAuditLogResponse,
  BackendConsentDataSource,
  BackendConsentPreferences,
  BackendConsentResponse,
  BackendCreditAssessmentResponse,
  BackendFinancialSignalResponse,
  BackendModelVersionResponse,
  BackendOperationalAlertResponse,
  BackendReviewOutcomeResponse,
} from '@/lib/api/types';

export const DEMO_STORAGE_KEY = 'credora_demo_state_v1' as const;
export const DEMO_SCHEMA_VERSION = 2 as const;

export interface DemoUserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  applicantSegment?: ApplicantSegment;
  city: string;
  /** Non-secret deterministic demo passphrase verifier; plaintext passwords are never persisted. */
  passphraseVerifier: string;
  isActive: boolean;
  isDemo: true;
  createdAt: string;
  updatedAt: string;
}

export interface DemoConsentRecord extends BackendConsentResponse {
  isDemo: true;
}

export interface DemoWeeklyPayoutPoint {
  cycleIndex: number;
  payoutTimestamp: string;
  netAmount: number;
  grossAmount: number;
  activeDays: number;
  platformName: string;
}

export interface DemoDailyActivityPoint {
  date: string;
  hoursWorked: number;
  isActive: boolean;
  isWeekend: boolean;
  netEarnings: number;
  grossEarnings: number;
  platformFee: number;
}

export interface DemoTelemetryObservation {
  id: string;
  applicationId: string;
  applicantProfileId: string;
  observedDays: number;
  activeDays: number;
  workFrequencyPerWeek: number;
  platforms: string[];
  activeSignalGroups: string[];
  weeklyPayouts: DemoWeeklyPayoutPoint[];
  dailyActivity: DemoDailyActivityPoint[];
  observedPeriodStart: string;
  observedPeriodEnd: string;
  isDemo: true;
  createdAt: string;
}

export type AssessmentEligibilityStatus =
  | 'ELIGIBLE'
  | 'INSUFFICIENT_EVIDENCE'
  | 'CONSENT_REQUIRED';

export interface DemoFactorEvaluation {
  id: string;
  label: string;
  description: string;
  measuredValue: string;
  numericValue: number | null;
  unit: string;
  contribution: number;
  maxImpact: number;
  evidenceStatus: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'UNAVAILABLE';
  interpretation: string;
}

export interface DemoFinancialMetricsSnapshot {
  totalObservedIncome: number;
  averageWeeklyIncome: number;
  incomeConsistency: number | null;
  incomeVolatility: number | null;
  activeDayRatio: number | null;
  payoutRegularity: number | null;
  incomeRecoveryRate: number | null;
  obligationToIncomeRatio: number | null;
  observedDays: number;
  activeDays: number;
  weeklyPayoutCount: number;
}

export interface DemoAssessmentRecord extends BackendCreditAssessmentResponse {
  isIllustrative: boolean;
  scoringMethod: 'ILLUSTRATIVE_SEED' | 'RULE_BASED_DEMO';
  disclaimer: string;
  isDemo: true;
  applicantSegment?: ApplicantSegment;
  thinFileStatus?: ThinFileStatus;
  segmentAssessmentStatus?: SegmentAssessmentStatus;
  evidenceCoveragePct?: number | null;
  eligibilityStatus?: AssessmentEligibilityStatus;
  inputFingerprint?: string;
  metricsSnapshot?: DemoFinancialMetricsSnapshot;
  factorEvaluations?: DemoFactorEvaluation[];
}

export interface DemoMetadata {
  schemaVersion: number;
  initializedAt: string;
  lastUpdatedAt: string;
  lastResetAt: string | null;
  demoNotice: string;
  seedRecordCounts: {
    users: number;
    profiles: number;
    applications: number;
  };
}

export interface CredoraDemoState {
  metadata: DemoMetadata;
  users: DemoUserRecord[];
  activeSessionUserId: string | null;
  applicantProfiles: BackendApplicantProfileResponse[];
  studentProfiles: Record<string, StudentProfileDetails>;
  studentEvidenceRecords: StudentFinancialEvidence[];
  thinFileDeclarations: Record<string, ThinFileDeclaration>;
  applications: BackendApplicationResponse[];
  consents: DemoConsentRecord[];
  consentPreferences: Record<string, BackendConsentPreferences>;
  financialSignals: BackendFinancialSignalResponse[];
  telemetryRecords: DemoTelemetryObservation[];
  assessments: DemoAssessmentRecord[];
  reviews: BackendReviewOutcomeResponse[];
  operationalAlerts: BackendOperationalAlertResponse[];
  modelVersions: BackendModelVersionResponse[];
  auditLogs: BackendAuditLogResponse[];
}

export interface ApplicationQueryFilter {
  status?: string;
  applicantProfileId?: string;
}

export interface AuditLogQueryFilter {
  action?: string;
  entityType?: string;
  entityId?: string;
  userId?: string;
  applicationId?: string;
  skip?: number;
  limit?: number;
}

export interface RecordAuditEventInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  userId?: string | null;
  applicationId?: string | null;
  actorRole?: string | null;
  outcome?: string | null;
  metadata?: Record<string, unknown> | null;
}

export type ConsentDataSource = BackendConsentDataSource;
