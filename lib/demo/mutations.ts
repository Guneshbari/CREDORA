// CREDORA Demo Store Mutations
// Centralized state mutation utilities that update the canonical persistent store
// and automatically record sanitized audit events.

import type {
  StudentFinancialEvidence,
  StudentProfileDetails,
  ThinFileDeclaration,
} from '@/types';
import { assertSegmentCompatible } from '@/lib/auth/accessControl';
import type {
  BackendApplicantProfileCreate,
  BackendApplicantProfileResponse,
  BackendApplicantProfileUpdate,
  BackendApplicationCreate,
  BackendApplicationResponse,
  BackendApplicationStatus,
  BackendApplicationUpdate,
  BackendConsentCreate,
  BackendConsentPreferences,
  BackendConsentPreferencesUpdate,
  BackendFinancialSignalCreate,
  BackendFinancialSignalResponse,
  BackendModelVersionResponse,
  BackendOperationalAlertResponse,
  BackendReviewOutcomeCreate,
  BackendReviewOutcomeResponse,
} from '@/lib/api/types';
import { appendAuditEventToState } from './audit';
import { resetDemoState, updateDemoState } from './storage';
import type {
  CredoraDemoState,
  DemoAssessmentRecord,
  DemoConsentRecord,
  DemoTelemetryObservation,
  DemoUserRecord,
} from './types';

function makeDeterministicId(prefix: string, existingCount: number): string {
  return `${prefix}-${String(existingCount + 1001)}`;
}

// --- Session & Users ---

export function setActiveSessionUser(userId: string | null): CredoraDemoState {
  return updateDemoState((state) => {
    const actor = userId ? state.users.find((u) => u.id === userId) : null;
    const next: CredoraDemoState = {
      ...state,
      activeSessionUserId: userId,
    };
    return appendAuditEventToState(next, {
      action: userId ? 'DEMO_SESSION_STARTED' : 'DEMO_SESSION_ENDED',
      entityType: 'SESSION',
      entityId: userId,
      userId,
      actorRole: actor?.role ?? 'SYSTEM',
      outcome: 'SUCCESS',
    });
  });
}

export function registerDemoUser(input: {
  name: string;
  email: string;
  passphraseVerifier: string;
  city?: string;
}): DemoUserRecord {
  const cleanEmail = input.email.trim().toLowerCase();
  let createdUser: DemoUserRecord | null = null;

  updateDemoState((state) => {
    const existing = state.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existing) {
      throw new Error('An account with this email address already exists.');
    }

    const nowIso = new Date().toISOString();
    const user: DemoUserRecord = {
      id: makeDeterministicId('USR', state.users.length),
      email: cleanEmail,
      name: input.name.trim(),
      role: 'APPLICANT',
      city: input.city?.trim() || 'Bengaluru, Karnataka',
      passphraseVerifier: input.passphraseVerifier,
      isActive: true,
      isDemo: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    createdUser = user;

    const next: CredoraDemoState = {
      ...state,
      users: [...state.users, user],
      consentPreferences: {
        ...state.consentPreferences,
        [user.id]: {
          user_id: user.id,
          consent_benchmark: false,
          consent_realtime: false,
          consent_alerts: false,
          updated_at: nowIso,
        },
      },
    };

    return appendAuditEventToState(
      next,
      {
        action: 'DEMO_USER_REGISTERED',
        entityType: 'USER',
        entityId: user.id,
        userId: user.id,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: { city: user.city },
      },
      nowIso
    );
  });

  if (!createdUser) {
    throw new Error('Failed to register demo user.');
  }
  return createdUser;
}

// --- Applicant Profiles ---

export function createApplicantProfileRecord(
  input: BackendApplicantProfileCreate,
  actorId?: string | null
): BackendApplicantProfileResponse {
  let created: BackendApplicantProfileResponse | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const userId = input.user_id || actorId || state.activeSessionUserId || 'USR-DEMO';
    const profile: BackendApplicantProfileResponse = {
      id: makeDeterministicId('PROF', state.applicantProfiles.length),
      user_id: userId,
      applicant_segment:
        input.applicant_segment ?? (input.work_type === 'STUDENT' ? 'STUDENT' : 'GIG_WORKER'),
      full_name: input.full_name ?? null,
      phone_number: input.phone_number ?? null,
      city: input.city ?? null,
      gig_work_type: input.gig_work_type || input.work_type || 'GIG_WORKER',
      work_type: input.work_type || input.gig_work_type || 'GIG_WORKER',
      years_working: input.years_working ?? null,
      experience_months: input.experience_months ?? null,
      average_working_days: input.average_working_days ?? null,
      average_working_days_per_week: input.average_working_days_per_week ?? null,
      primary_income_source: input.primary_income_source ?? null,
      declared_monthly_income: input.declared_monthly_income ?? null,
      business_or_loan_purpose: input.business_or_loan_purpose || input.preferred_loan_purpose || null,
      preferred_loan_purpose: input.preferred_loan_purpose || input.business_or_loan_purpose || null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    created = profile;

    const next: CredoraDemoState = {
      ...state,
      applicantProfiles: [...state.applicantProfiles, profile],
    };

    return appendAuditEventToState(
      next,
      {
        action: 'APPLICANT_PROFILE_CREATED',
        entityType: 'APPLICANT_PROFILE',
        entityId: profile.id,
        userId,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
      },
      nowIso
    );
  });

  if (!created) {
    throw new Error('Failed to create applicant profile.');
  }
  return created;
}

export function updateApplicantProfileRecord(
  profileId: string,
  patch: BackendApplicantProfileUpdate,
  actorId?: string | null
): BackendApplicantProfileResponse {
  let updated: BackendApplicantProfileResponse | null = null;

  updateDemoState((state) => {
    const idx = state.applicantProfiles.findIndex((p) => p.id === profileId);
    if (idx === -1) {
      throw new Error(`Applicant profile not found: ${profileId}`);
    }

    const nowIso = new Date().toISOString();
    const current = state.applicantProfiles[idx];
    const nextProfile: BackendApplicantProfileResponse = {
      ...current,
      ...patch,
      updated_at: nowIso,
    };
    updated = nextProfile;

    const profiles = [...state.applicantProfiles];
    profiles[idx] = nextProfile;

    const next: CredoraDemoState = {
      ...state,
      applicantProfiles: profiles,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'APPLICANT_PROFILE_UPDATED',
        entityType: 'APPLICANT_PROFILE',
        entityId: profileId,
        userId: actorId ?? current.user_id,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
      },
      nowIso
    );
  });

  if (!updated) {
    throw new Error(`Failed to update applicant profile: ${profileId}`);
  }
  return updated;
}

// --- Applications ---

export function createApplicationRecord(
  input: BackendApplicationCreate,
  actorId?: string | null
): BackendApplicationResponse {
  let created: BackendApplicationResponse | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const app: BackendApplicationResponse = {
      id: makeDeterministicId('APP', state.applications.length + 8400),
      applicant_profile_id: input.applicant_profile_id,
      requested_loan_amount: input.requested_loan_amount,
      loan_purpose: input.loan_purpose ?? null,
      preferred_repayment_period: input.preferred_repayment_period ?? 12,
      status: 'SUBMITTED',
      created_at: nowIso,
      updated_at: nowIso,
    };
    created = app;

    const next: CredoraDemoState = {
      ...state,
      applications: [app, ...state.applications],
    };

    return appendAuditEventToState(
      next,
      {
        action: 'APPLICATION_CREATED',
        entityType: 'APPLICATION',
        entityId: app.id,
        userId: actorId ?? null,
        applicationId: app.id,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: { requested_loan_amount: app.requested_loan_amount },
      },
      nowIso
    );
  });

  if (!created) {
    throw new Error('Failed to create application.');
  }
  return created;
}

export function updateApplicationRecord(
  applicationId: string,
  patch: BackendApplicationUpdate,
  actorId?: string | null,
  actorRole: string = 'REVIEWER'
): BackendApplicationResponse {
  let updated: BackendApplicationResponse | null = null;

  updateDemoState((state) => {
    const idx = state.applications.findIndex((a) => a.id === applicationId);
    if (idx === -1) {
      throw new Error(`Application not found: ${applicationId}`);
    }

    const nowIso = new Date().toISOString();
    const nextApp: BackendApplicationResponse = {
      ...state.applications[idx],
      ...patch,
      updated_at: nowIso,
    };
    updated = nextApp;

    const applications = [...state.applications];
    applications[idx] = nextApp;

    const next: CredoraDemoState = {
      ...state,
      applications,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'APPLICATION_UPDATED',
        entityType: 'APPLICATION',
        entityId: applicationId,
        userId: actorId ?? null,
        applicationId,
        actorRole,
        outcome: 'SUCCESS',
      },
      nowIso
    );
  });

  if (!updated) {
    throw new Error(`Failed to update application: ${applicationId}`);
  }
  return updated;
}

export function updateApplicationStatusRecord(
  applicationId: string,
  status: BackendApplicationStatus,
  actorId?: string | null,
  note?: string
): BackendApplicationResponse {
  let updated: BackendApplicationResponse | null = null;

  updateDemoState((state) => {
    const idx = state.applications.findIndex((a) => a.id === applicationId);
    if (idx === -1) {
      throw new Error(`Application not found: ${applicationId}`);
    }

    const nowIso = new Date().toISOString();
    const prevStatus = state.applications[idx].status;
    if (
      prevStatus === 'COMPLETED' &&
      (status === 'DRAFT' || status === 'SUBMITTED')
    ) {
      throw new Error(`Invalid status transition from ${prevStatus} to ${status}.`);
    }
    const nextApp: BackendApplicationResponse = {
      ...state.applications[idx],
      status,
      updated_at: nowIso,
    };
    updated = nextApp;

    const applications = [...state.applications];
    applications[idx] = nextApp;

    const next: CredoraDemoState = {
      ...state,
      applications,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'APPLICATION_STATUS_CHANGED',
        entityType: 'APPLICATION',
        entityId: applicationId,
        userId: actorId ?? null,
        applicationId,
        actorRole: 'REVIEWER',
        outcome: 'SUCCESS',
        metadata: { from_status: prevStatus, to_status: status, note: note ?? null },
      },
      nowIso
    );
  });

  if (!updated) {
    throw new Error(`Failed to transition status for application: ${applicationId}`);
  }
  return updated;
}

// --- Consents ---

export function grantConsentRecord(
  input: BackendConsentCreate,
  actorId?: string | null
): DemoConsentRecord {
  let created: DemoConsentRecord | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const record: DemoConsentRecord = {
      id: makeDeterministicId('CNS', state.consents.length),
      application_id: input.application_id ?? null,
      applicant_profile_id: input.applicant_profile_id ?? null,
      data_source: input.data_source,
      purpose: input.purpose,
      granted: input.granted ?? true,
      granted_at: nowIso,
      revoked_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      isDemo: true,
    };
    created = record;

    const next: CredoraDemoState = {
      ...state,
      consents: [...state.consents, record],
    };

    return appendAuditEventToState(
      next,
      {
        action: 'CONSENT_GRANTED',
        entityType: 'CONSENT',
        entityId: record.id,
        userId: actorId ?? null,
        applicationId: record.application_id,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: { data_source: record.data_source },
      },
      nowIso
    );
  });

  if (!created) {
    throw new Error('Failed to create consent record.');
  }
  return created;
}

export function revokeConsentRecord(
  consentId: string,
  actorId?: string | null
): DemoConsentRecord {
  let revoked: DemoConsentRecord | null = null;

  updateDemoState((state) => {
    const idx = state.consents.findIndex((c) => c.id === consentId);
    if (idx === -1) {
      throw new Error(`Consent record not found: ${consentId}`);
    }

    const nowIso = new Date().toISOString();
    const nextRecord: DemoConsentRecord = {
      ...state.consents[idx],
      granted: false,
      revoked_at: nowIso,
      updated_at: nowIso,
    };
    revoked = nextRecord;

    const consents = [...state.consents];
    consents[idx] = nextRecord;

    const next: CredoraDemoState = {
      ...state,
      consents,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'CONSENT_REVOKED',
        entityType: 'CONSENT',
        entityId: consentId,
        userId: actorId ?? null,
        applicationId: nextRecord.application_id,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: { data_source: nextRecord.data_source },
      },
      nowIso
    );
  });

  if (!revoked) {
    throw new Error(`Failed to revoke consent record: ${consentId}`);
  }
  return revoked;
}

export function updateConsentPreferencesRecord(
  userId: string,
  patch: BackendConsentPreferencesUpdate,
  actorId?: string | null
): BackendConsentPreferences {
  let updated: BackendConsentPreferences | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const current = state.consentPreferences[userId] ?? {
      user_id: userId,
      consent_benchmark: false,
      consent_realtime: false,
      consent_alerts: false,
      updated_at: nowIso,
    };

    const nextPrefs: BackendConsentPreferences = {
      user_id: userId,
      consent_benchmark:
        patch.consent_benchmark ?? patch.consentBenchmark ?? current.consent_benchmark,
      consent_realtime:
        patch.consent_realtime ?? patch.consentRealtime ?? current.consent_realtime,
      consent_alerts: patch.consent_alerts ?? patch.consentAlerts ?? current.consent_alerts,
      updated_at: nowIso,
    };
    updated = nextPrefs;

    const next: CredoraDemoState = {
      ...state,
      consentPreferences: {
        ...state.consentPreferences,
        [userId]: nextPrefs,
      },
    };

    return appendAuditEventToState(
      next,
      {
        action: 'CONSENT_PREFERENCES_UPDATED',
        entityType: 'CONSENT_PREFERENCES',
        entityId: userId,
        userId: actorId ?? userId,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
      },
      nowIso
    );
  });

  if (!updated) {
    throw new Error('Failed to update consent preferences.');
  }
  return updated;
}

// --- Financial Signals & Telemetry ---

export function recordFinancialSignalObservation(
  applicationId: string,
  input: BackendFinancialSignalCreate,
  actorId?: string | null
): BackendFinancialSignalResponse {
  let created: BackendFinancialSignalResponse | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const linkedApp = state.applications.find((a) => a.id === applicationId);
    const targetProfileId = input.applicant_profile_id ?? linkedApp?.applicant_profile_id ?? null;
    if (targetProfileId) {
      const targetProfile = state.applicantProfiles.find((p) => p.id === targetProfileId) ?? null;
      if (targetProfile) {
        assertSegmentCompatible(
          'GIG_WORKER',
          targetProfile,
          Boolean(state.studentProfiles?.[targetProfile.id])
        );
      }
    }
    const existingIdx = state.financialSignals.findIndex(
      (s) => s.application_id === applicationId && s.source === input.source
    );
    const existing = existingIdx >= 0 ? state.financialSignals[existingIdx] : null;
    const signal: BackendFinancialSignalResponse = {
      id: existing ? existing.id : makeDeterministicId('SIG', state.financialSignals.length),
      application_id: applicationId,
      applicant_profile_id: input.applicant_profile_id ?? existing?.applicant_profile_id ?? null,
      source: input.source,
      average_income: input.average_income ?? null,
      median_income: input.median_income ?? null,
      income_volatility: input.income_volatility ?? null,
      income_trend: input.income_trend ?? null,
      active_days: input.active_days ?? null,
      payment_regularity: input.payment_regularity ?? null,
      cashflow_buffer: input.cashflow_buffer ?? null,
      existing_obligation: input.existing_obligation ?? null,
      platform_rating: input.platform_rating ?? null,
      repayment_reliability: input.repayment_reliability ?? null,
      signal_metadata: input.signal_metadata,
      telemetry_series: input.telemetry_series ?? null,
      measurement_period_start: input.measurement_period_start ?? null,
      measurement_period_end: input.measurement_period_end ?? null,
      created_at: nowIso,
    };
    created = signal;

    const financialSignals =
      existingIdx >= 0
        ? state.financialSignals.map((s, idx) => (idx === existingIdx ? signal : s))
        : [...state.financialSignals, signal];

    const next: CredoraDemoState = {
      ...state,
      financialSignals,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'FINANCIAL_SIGNAL_RECORDED',
        entityType: 'FINANCIAL_SIGNAL',
        entityId: signal.id,
        userId: actorId ?? null,
        applicationId,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: { source: signal.source },
      },
      nowIso
    );
  });

  if (!created) {
    throw new Error('Failed to record financial signal.');
  }
  return created;
}

export function recordTelemetryObservation(
  observation: Omit<DemoTelemetryObservation, 'id' | 'isDemo' | 'createdAt'>,
  actorId?: string | null
): DemoTelemetryObservation {
  let created: DemoTelemetryObservation | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const record: DemoTelemetryObservation = {
      ...observation,
      id: makeDeterministicId('TEL', state.telemetryRecords.length),
      isDemo: true,
      createdAt: nowIso,
    };
    created = record;

    const next: CredoraDemoState = {
      ...state,
      telemetryRecords: [...state.telemetryRecords, record],
    };

    return appendAuditEventToState(
      next,
      {
        action: 'TELEMETRY_RECORDED',
        entityType: 'TELEMETRY',
        entityId: record.id,
        userId: actorId ?? null,
        applicationId: record.applicationId,
        actorRole: 'SYSTEM',
        outcome: 'SUCCESS',
        metadata: { observed_days: record.observedDays, active_days: record.activeDays },
      },
      nowIso
    );
  });

  if (!created) {
    throw new Error('Failed to record telemetry observation.');
  }
  return created;
}

// --- Reviews & Operational Alerts ---

export function saveReviewDecisionRecord(
  applicationId: string,
  input: BackendReviewOutcomeCreate,
  actorId?: string | null
): BackendReviewOutcomeResponse {
  let created: BackendReviewOutcomeResponse | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const review: BackendReviewOutcomeResponse = {
      id: makeDeterministicId('REV', state.reviews.length),
      application_id: applicationId,
      reviewer_id: input.reviewer_id,
      outcome: input.outcome,
      notes: input.notes ?? null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    created = review;

    const next: CredoraDemoState = {
      ...state,
      reviews: [...state.reviews, review],
    };

    return appendAuditEventToState(
      next,
      {
        action: 'REVIEW_DECISION_RECORDED',
        entityType: 'REVIEW',
        entityId: review.id,
        userId: actorId ?? input.reviewer_id,
        applicationId,
        actorRole: 'REVIEWER',
        outcome: review.outcome,
      },
      nowIso
    );
  });

  if (!created) {
    throw new Error('Failed to save review decision.');
  }
  return created;
}

export function acknowledgeOperationalAlertRecord(
  alertId: string,
  actorId?: string | null
): BackendOperationalAlertResponse {
  let updated: BackendOperationalAlertResponse | null = null;

  updateDemoState((state) => {
    const idx = state.operationalAlerts.findIndex((a) => a.id === alertId);
    if (idx === -1) {
      throw new Error(`Operational alert not found: ${alertId}`);
    }

    const nowIso = new Date().toISOString();
    const nextAlert: BackendOperationalAlertResponse = {
      ...state.operationalAlerts[idx],
      status: 'ACKNOWLEDGED',
    };
    updated = nextAlert;

    const alerts = [...state.operationalAlerts];
    alerts[idx] = nextAlert;

    const next: CredoraDemoState = {
      ...state,
      operationalAlerts: alerts,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'OPERATIONAL_ALERT_ACKNOWLEDGED',
        entityType: 'OPERATIONAL_ALERT',
        entityId: alertId,
        userId: actorId ?? null,
        actorRole: 'REVIEWER',
        outcome: 'SUCCESS',
      },
      nowIso
    );
  });

  if (!updated) {
    throw new Error(`Failed to acknowledge alert: ${alertId}`);
  }
  return updated;
}

export function resolveOperationalAlertRecord(
  alertId: string,
  actorId?: string | null
): BackendOperationalAlertResponse {
  let updated: BackendOperationalAlertResponse | null = null;

  updateDemoState((state) => {
    const idx = state.operationalAlerts.findIndex((a) => a.id === alertId);
    if (idx === -1) {
      throw new Error(`Operational alert not found: ${alertId}`);
    }

    const existing = state.operationalAlerts[idx];
    if (existing.status === 'RESOLVED') {
      updated = existing;
      return state;
    }

    const nowIso = new Date().toISOString();
    const nextAlert: BackendOperationalAlertResponse = {
      ...existing,
      status: 'RESOLVED',
      resolved_at: existing.resolved_at || nowIso,
    };
    updated = nextAlert;

    const alerts = [...state.operationalAlerts];
    alerts[idx] = nextAlert;

    const next: CredoraDemoState = {
      ...state,
      operationalAlerts: alerts,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'OPERATIONAL_ALERT_RESOLVED',
        entityType: 'OPERATIONAL_ALERT',
        entityId: alertId,
        userId: actorId ?? null,
        actorRole: 'REVIEWER',
        outcome: 'SUCCESS',
      },
      nowIso
    );
  });

  if (!updated) {
    throw new Error(`Failed to resolve alert: ${alertId}`);
  }
  return updated;
}

export function saveGeneratedAssessmentRecord(
  assessment: Omit<DemoAssessmentRecord, 'id' | 'created_at' | 'assessed_at'>,
  options?: { isRegeneration?: boolean; actorId?: string | null; actorRole?: string }
): DemoAssessmentRecord {
  let saved: DemoAssessmentRecord | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const record: DemoAssessmentRecord = {
      ...assessment,
      id: makeDeterministicId('EVA', state.assessments.length + 9000),
      assessed_at: nowIso,
      created_at: nowIso,
    };
    saved = record;

    // Update application status to reflect assessment outcome while preserving all previous assessments
    const nextApps = state.applications.map((app) => {
      if (app.id !== record.application_id) return app;
      const nextStatus =
        record.risk_level === 'INSUFFICIENT' ? 'MANUAL_REVIEW' : 'ASSESSED';
      return {
        ...app,
        status: nextStatus as BackendApplicationStatus,
        updated_at: nowIso,
      };
    });

    const next: CredoraDemoState = {
      ...state,
      applications: nextApps,
      assessments: [record, ...state.assessments],
    };

    return appendAuditEventToState(
      next,
      {
        action: options?.isRegeneration ? 'ASSESSMENT_REGENERATED' : 'ASSESSMENT_GENERATED',
        entityType: 'ASSESSMENT',
        entityId: record.id,
        userId: options?.actorId ?? null,
        applicationId: record.application_id,
        actorRole: options?.actorRole ?? 'SYSTEM',
        outcome: record.risk_level === 'INSUFFICIENT' ? 'INSUFFICIENT_EVIDENCE' : 'SUCCESS',
        metadata: {
          scoring_method: record.scoringMethod,
          risk_level: record.risk_level,
          score: record.score,
        },
      },
      nowIso
    );
  });

  if (!saved) {
    throw new Error('Failed to persist generated assessment record.');
  }
  return saved;
}

export function recordBlockedAssessmentAudit(
  applicationId: string,
  reason: string,
  actorId?: string | null
): void {
  updateDemoState((state) =>
    appendAuditEventToState(state, {
      action: 'ASSESSMENT_BLOCKED',
      entityType: 'APPLICATION',
      entityId: applicationId,
      userId: actorId ?? null,
      applicationId,
      actorRole: 'SYSTEM',
      outcome: 'BLOCKED',
      metadata: { reason },
    })
  );
}

export function activateModelVersionRecord(
  modelVersionId: string,
  actorId?: string | null
): BackendModelVersionResponse {
  let activated: BackendModelVersionResponse | null = null;

  updateDemoState((state) => {
    const exists = state.modelVersions.some((m) => m.id === modelVersionId);
    if (!exists) {
      throw new Error(`Model version not found: ${modelVersionId}`);
    }

    const nowIso = new Date().toISOString();
    const nextVersions = state.modelVersions.map((m) => {
      const isTarget = m.id === modelVersionId;
      const updated = {
        ...m,
        is_active: isTarget,
        updated_at: isTarget ? nowIso : m.updated_at,
      };
      if (isTarget) activated = updated;
      return updated;
    });

    const next: CredoraDemoState = {
      ...state,
      modelVersions: nextVersions,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'MODEL_VERSION_ACTIVATED',
        entityType: 'MODEL_VERSION',
        entityId: modelVersionId,
        userId: actorId ?? null,
        actorRole: 'ADMIN',
        outcome: 'SUCCESS',
        metadata: { is_demo: true, note: 'Demo rubric selection updated' },
      },
      nowIso
    );
  });

  if (!activated) {
    throw new Error(`Failed to activate model version: ${modelVersionId}`);
  }
  return activated;
}

export function upsertStudentProfileRecord(
  details: StudentProfileDetails,
  actorId?: string | null
): StudentProfileDetails {
  let saved: StudentProfileDetails | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    saved = details;

    const targetProfile =
      state.applicantProfiles.find((p) => p.id === details.applicantProfileId) ?? null;
    if (targetProfile) {
      assertSegmentCompatible(
        'STUDENT',
        targetProfile,
        Boolean(state.studentProfiles?.[targetProfile.id])
      );
    }

    const nextProfiles = state.applicantProfiles.map((p) =>
      p.id === details.applicantProfileId
        ? {
            ...p,
            applicant_segment: 'STUDENT' as const,
            work_type: 'STUDENT',
            gig_work_type: `Student — ${details.courseOrProgramme}`,
            city: details.city || p.city,
            updated_at: nowIso,
          }
        : p
    );

    const next: CredoraDemoState = {
      ...state,
      applicantProfiles: nextProfiles,
      studentProfiles: {
        ...(state.studentProfiles || {}),
        [details.applicantProfileId]: details,
      },
    };

    return appendAuditEventToState(
      next,
      {
        action: 'STUDENT_PROFILE_UPSERTED',
        entityType: 'STUDENT_PROFILE',
        entityId: details.applicantProfileId,
        userId: actorId ?? null,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: {
          enrolment_status: details.enrolmentStatus,
          scholarship_status: details.scholarshipStatus,
        },
      },
      nowIso
    );
  });

  if (!saved) throw new Error('Failed to save student profile.');
  return saved;
}

export function recordStudentEvidenceObservation(
  evidence: Omit<StudentFinancialEvidence, 'id' | 'createdAt' | 'updatedAt'>,
  actorId?: string | null
): StudentFinancialEvidence {
  let saved: StudentFinancialEvidence | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const targetProfile =
      state.applicantProfiles.find((p) => p.id === evidence.applicantProfileId) ?? null;
    if (targetProfile) {
      assertSegmentCompatible(
        'STUDENT',
        targetProfile,
        Boolean(state.studentProfiles?.[targetProfile.id])
      );
    }
    const records = state.studentEvidenceRecords || [];
    const existingIdx = records.findIndex((r) => r.applicationId === evidence.applicationId);
    const existing = existingIdx >= 0 ? records[existingIdx] : null;
    const record: StudentFinancialEvidence = {
      ...evidence,
      id: existing ? existing.id : makeDeterministicId('SEVD', records.length + 9500),
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    };
    saved = record;

    const nextRecords =
      existingIdx >= 0
        ? records.map((r, idx) => (idx === existingIdx ? record : r))
        : [...records, record];

    const next: CredoraDemoState = {
      ...state,
      studentEvidenceRecords: nextRecords,
    };

    return appendAuditEventToState(
      next,
      {
        action: 'STUDENT_EVIDENCE_RECORDED',
        entityType: 'STUDENT_EVIDENCE',
        entityId: record.id,
        userId: actorId ?? null,
        applicationId: record.applicationId,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: {
          scholarship_availability: record.scholarshipAvailability,
          family_support_availability: record.familySupportAvailability,
        },
      },
      nowIso
    );
  });

  if (!saved) throw new Error('Failed to record student evidence.');
  return saved;
}

export function saveThinFileDeclarationRecord(
  declaration: Omit<ThinFileDeclaration, 'id' | 'declaredAt'>,
  actorId?: string | null
): ThinFileDeclaration {
  let saved: ThinFileDeclaration | null = null;

  updateDemoState((state) => {
    const nowIso = new Date().toISOString();
    const key = declaration.applicationId || declaration.applicantProfileId;
    const record: ThinFileDeclaration = {
      ...declaration,
      id: makeDeterministicId('TFD', Object.keys(state.thinFileDeclarations || {}).length + 9500),
      declaredAt: nowIso,
    };
    saved = record;

    const next: CredoraDemoState = {
      ...state,
      thinFileDeclarations: {
        ...(state.thinFileDeclarations || {}),
        [key]: record,
      },
    };

    return appendAuditEventToState(
      next,
      {
        action: 'THIN_FILE_DECLARATION_SAVED',
        entityType: 'THIN_FILE_DECLARATION',
        entityId: record.id,
        userId: actorId ?? null,
        applicationId: declaration.applicationId ?? null,
        actorRole: 'APPLICANT',
        outcome: 'SUCCESS',
        metadata: { thin_file_status: record.thinFileStatus },
      },
      nowIso
    );
  });

  if (!saved) throw new Error('Failed to save thin-file declaration.');
  return saved;
}

export function resetDemoInfrastructure(actorId?: string | null): CredoraDemoState {
  return resetDemoState(actorId ?? null);
}
