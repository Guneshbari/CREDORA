// CREDORA Demo Store Selectors
// Pure typed read selectors over the canonical persistent demo store.
// Applicant and reviewer queries read from the same underlying records.

import type {
  ApplicantSegment,
  StudentFinancialEvidence,
  StudentProfileDetails,
  ThinFileDeclaration,
} from '@/types';
import type {
  BackendApplicantProfileResponse,
  BackendApplicationResponse,
  BackendAuditLogResponse,
  BackendConsentPreferences,
  BackendFinancialSignalResponse,
  BackendModelVersionResponse,
  BackendOperationalAlertResponse,
  BackendReviewOutcomeResponse,
} from '@/lib/api/types';
import { readDemoState } from './storage';
import type {
  ApplicationQueryFilter,
  AuditLogQueryFilter,
  ConsentDataSource,
  CredoraDemoState,
  DemoAssessmentRecord,
  DemoConsentRecord,
  DemoMetadata,
  DemoTelemetryObservation,
  DemoUserRecord,
} from './types';

function resolveState(state?: CredoraDemoState): CredoraDemoState {
  return state ?? readDemoState();
}

export function getDemoMetadata(state?: CredoraDemoState): DemoMetadata {
  return resolveState(state).metadata;
}

// --- Users & Session ---

export function getDemoUsers(state?: CredoraDemoState): DemoUserRecord[] {
  return resolveState(state).users;
}

export function getDemoUserById(userId: string, state?: CredoraDemoState): DemoUserRecord | null {
  return resolveState(state).users.find((u) => u.id === userId) ?? null;
}

export function getDemoUserByEmail(email: string, state?: CredoraDemoState): DemoUserRecord | null {
  const clean = email.trim().toLowerCase();
  return resolveState(state).users.find((u) => u.email.toLowerCase() === clean) ?? null;
}

export function getActiveSessionUser(state?: CredoraDemoState): DemoUserRecord | null {
  const s = resolveState(state);
  if (!s.activeSessionUserId) return null;
  return s.users.find((u) => u.id === s.activeSessionUserId) ?? null;
}

// --- Applicant Profiles ---

export function getApplicantProfiles(state?: CredoraDemoState): BackendApplicantProfileResponse[] {
  return resolveState(state).applicantProfiles;
}

export function getApplicantProfileById(
  profileId: string,
  state?: CredoraDemoState
): BackendApplicantProfileResponse | null {
  return resolveState(state).applicantProfiles.find((p) => p.id === profileId) ?? null;
}

export function getApplicantProfileByUserId(
  userId: string,
  state?: CredoraDemoState
): BackendApplicantProfileResponse | null {
  return resolveState(state).applicantProfiles.find((p) => p.user_id === userId) ?? null;
}

export function getApplicantSegmentByProfileId(
  profileId: string,
  state?: CredoraDemoState
): ApplicantSegment {
  const s = resolveState(state);
  const profile = s.applicantProfiles.find((p) => p.id === profileId);
  if (profile?.applicant_segment === 'STUDENT' || profile?.work_type === 'STUDENT') {
    return 'STUDENT';
  }
  if (s.studentProfiles?.[profileId]) {
    return 'STUDENT';
  }
  return 'GIG_WORKER';
}

export function getStudentProfileByProfileId(
  profileId: string,
  state?: CredoraDemoState
): StudentProfileDetails | null {
  return resolveState(state).studentProfiles?.[profileId] ?? null;
}

export function getStudentEvidenceByApplication(
  applicationId: string,
  state?: CredoraDemoState
): StudentFinancialEvidence | null {
  const records = resolveState(state).studentEvidenceRecords ?? [];
  const matches = records.filter((r) => r.applicationId === applicationId);
  return matches.length > 0 ? matches[matches.length - 1] : null;
}

export function getThinFileDeclaration(
  applicationOrProfileId: string,
  state?: CredoraDemoState
): ThinFileDeclaration | null {
  const map = resolveState(state).thinFileDeclarations ?? {};
  return map[applicationOrProfileId] ?? null;
}

export function getLatestStudentEvidenceByProfile(
  profileId: string,
  state?: CredoraDemoState
): StudentFinancialEvidence | null {
  const records = resolveState(state).studentEvidenceRecords ?? [];
  const matches = records.filter((r) => r.applicantProfileId === profileId);
  if (matches.length === 0) return null;
  return matches.reduce((latest, cur) =>
    (cur.updatedAt || cur.createdAt) >= (latest.updatedAt || latest.createdAt) ? cur : latest
  );
}

export function getLatestThinFileDeclarationByProfile(
  profileId: string,
  state?: CredoraDemoState
): ThinFileDeclaration | null {
  const map = resolveState(state).thinFileDeclarations ?? {};
  const matches = Object.values(map).filter((d) => d.applicantProfileId === profileId);
  if (matches.length === 0) return null;
  return matches.reduce((latest, cur) =>
    cur.declaredAt >= latest.declaredAt ? cur : latest
  );
}

// --- Applications ---

export function getApplications(
  filter?: ApplicationQueryFilter,
  state?: CredoraDemoState
): BackendApplicationResponse[] {
  let apps = [...resolveState(state).applications];

  if (filter?.status) {
    const targetStatus = filter.status.toUpperCase();
    apps = apps.filter((a) => a.status.toUpperCase() === targetStatus);
  }
  if (filter?.applicantProfileId) {
    apps = apps.filter((a) => a.applicant_profile_id === filter.applicantProfileId);
  }

  return apps.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export function getApplicationById(
  applicationId: string,
  state?: CredoraDemoState
): BackendApplicationResponse | null {
  return resolveState(state).applications.find((a) => a.id === applicationId) ?? null;
}

export function getApplicationsByApplicant(
  applicantProfileId: string,
  state?: CredoraDemoState
): BackendApplicationResponse[] {
  return getApplications({ applicantProfileId }, state);
}

// --- Consents ---

export function getConsentsByApplication(
  applicationId: string,
  state?: CredoraDemoState
): DemoConsentRecord[] {
  return resolveState(state).consents.filter((c) => c.application_id === applicationId);
}

export function getActiveConsentsByApplication(
  applicationId: string,
  state?: CredoraDemoState
): DemoConsentRecord[] {
  return resolveState(state).consents.filter(
    (c) => c.application_id === applicationId && c.granted && !c.revoked_at
  );
}

export function hasActiveConsent(
  applicationId: string,
  dataSource?: ConsentDataSource,
  state?: CredoraDemoState
): boolean {
  const active = getActiveConsentsByApplication(applicationId, state);
  if (!dataSource) return active.length > 0;
  return active.some((c) => c.data_source === dataSource);
}

export function getConsentPreferencesByUser(
  userId: string,
  state?: CredoraDemoState
): BackendConsentPreferences {
  const existing = resolveState(state).consentPreferences[userId];
  if (existing) return existing;
  return {
    user_id: userId,
    consent_benchmark: false,
    consent_realtime: false,
    consent_alerts: false,
    updated_at: null,
  };
}

// --- Financial Signals & Telemetry ---

export function getFinancialSignalsByApplication(
  applicationId: string,
  state?: CredoraDemoState
): BackendFinancialSignalResponse[] {
  return resolveState(state).financialSignals.filter(
    (s) => s.application_id === applicationId
  );
}

export function getLatestFinancialSignalByProfile(
  profileId: string,
  state?: CredoraDemoState
): BackendFinancialSignalResponse | null {
  const matches = resolveState(state).financialSignals.filter(
    (s) => s.applicant_profile_id === profileId
  );
  if (matches.length === 0) return null;
  return matches.reduce((latest, cur) =>
    cur.created_at >= latest.created_at ? cur : latest
  );
}

export function getLatestTelemetryByProfile(
  profileId: string,
  state?: CredoraDemoState
): DemoTelemetryObservation | null {
  const matches = resolveState(state).telemetryRecords.filter(
    (t) => t.applicantProfileId === profileId
  );
  if (matches.length === 0) return null;
  return matches.reduce((latest, cur) =>
    cur.createdAt >= latest.createdAt ? cur : latest
  );
}

export function getTelemetryByApplication(
  applicationId: string,
  state?: CredoraDemoState
): DemoTelemetryObservation[] {
  return resolveState(state).telemetryRecords.filter(
    (t) => t.applicationId === applicationId
  );
}

// --- Assessments & Reviews ---

export function getAssessmentsByApplication(
  applicationId: string,
  state?: CredoraDemoState
): DemoAssessmentRecord[] {
  return resolveState(state)
    .assessments.filter((a) => a.application_id === applicationId)
    .sort((a, b) => new Date(b.assessed_at).getTime() - new Date(a.assessed_at).getTime());
}

export function getLatestAssessmentByApplication(
  applicationId: string,
  state?: CredoraDemoState
): DemoAssessmentRecord | null {
  return getAssessmentsByApplication(applicationId, state)[0] ?? null;
}

export function getAssessmentById(
  assessmentId: string,
  state?: CredoraDemoState
): DemoAssessmentRecord | null {
  return resolveState(state).assessments.find((a) => a.id === assessmentId) ?? null;
}

export function getReviewsByApplication(
  applicationId: string,
  state?: CredoraDemoState
): BackendReviewOutcomeResponse[] {
  return resolveState(state)
    .reviews.filter((r) => r.application_id === applicationId)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

export function getReviewsByReviewer(
  reviewerId: string,
  state?: CredoraDemoState
): BackendReviewOutcomeResponse[] {
  return resolveState(state)
    .reviews.filter((r) => r.reviewer_id === reviewerId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

// --- Operational Alerts, Model Versions & Audit Logs ---

export function getOperationalAlerts(
  status?: string,
  state?: CredoraDemoState
): BackendOperationalAlertResponse[] {
  const alerts = resolveState(state).operationalAlerts;
  if (!status) return alerts;
  const target = status.toUpperCase();
  return alerts.filter((a) => a.status.toUpperCase() === target);
}

export function getModelVersions(state?: CredoraDemoState): BackendModelVersionResponse[] {
  return resolveState(state).modelVersions;
}

export function getAuditLogs(
  filter?: AuditLogQueryFilter,
  state?: CredoraDemoState
): BackendAuditLogResponse[] {
  let logs = [...resolveState(state).auditLogs];

  if (filter?.action) {
    const action = filter.action.toUpperCase();
    logs = logs.filter((l) => l.action.toUpperCase() === action);
  }
  if (filter?.entityType) {
    const entity = filter.entityType.toUpperCase();
    logs = logs.filter((l) => l.entity_type.toUpperCase() === entity);
  }
  if (filter?.entityId) {
    logs = logs.filter((l) => l.entity_id === filter.entityId);
  }
  if (filter?.userId) {
    logs = logs.filter((l) => l.user_id === filter.userId);
  }
  if (filter?.applicationId) {
    logs = logs.filter((l) => l.application_id === filter.applicationId);
  }

  logs.sort(
    (a, b) =>
      new Date(b.created_at || b.timestamp || 0).getTime() -
      new Date(a.created_at || a.timestamp || 0).getTime()
  );

  const skip = filter?.skip ?? 0;
  const limit = filter?.limit ?? logs.length;
  return logs.slice(skip, skip + limit);
}
