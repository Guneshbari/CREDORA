// CREDORA Local Demonstration API Adapter
// Drop-in replacement for HTTP API calls, backed by the centralized persistent demo store,
// deterministic telemetry simulator, and rule-based assessment service.

import type {
  AuditLogEntry,
  CreditAssessmentResult,
  LoginRequest,
  OperationalAlert,
  StudentFinancialEvidence,
  StudentProfileDetails,
  ThinFileDeclaration,
  TokenResponse,
  UserCreateRequest,
  UserResponse,
} from '@/types';
import {
  adaptAssessment,
  adaptAuditLog,
  adaptOperationalAlert,
  adaptPortfolioAnalytics,
  adaptSectorRisk,
  type AdaptedPortfolioAnalytics,
  type AdaptedSectorRisk,
} from '@/lib/api/adapters';
import { ApiError } from '@/lib/api/errors';
import type {
  BackendApplicantProfile,
  BackendApplicantProfileCreate,
  BackendApplicantProfileUpdate,
  BackendApplication,
  BackendApplicationCreate,
  BackendApplicationStatus,
  BackendApplicationUpdate,
  BackendAssessment,
  BackendAuditLog,
  BackendConsent,
  BackendConsentCreate,
  BackendConsentPreferences,
  BackendConsentPreferencesUpdate,
  BackendFairnessAuditRequest,
  BackendFairnessAuditResponse,
  BackendFinancialSignal,
  BackendFinancialSignalCreate,
  BackendGlobalSHAPResponse,
  BackendModelVersion,
  BackendPortfolioAnalytics,
  BackendSectorRiskItem,
  BackendUnderwriterReview,
  BackendUnderwriterReviewCreate,
  PortfolioAnalyticsQueryParams,
} from '@/lib/api/types';
import {
  AssessmentConsentError,
  AssessmentNotFoundError,
  generateAssessmentForApplication,
} from './assessmentService';
import {
  DemoAuthError,
  authenticateDemoUser,
  getDemoUserFromToken,
  logoutDemoSession,
  registerDemoApplicant,
} from './auth';
import {
  acknowledgeOperationalAlertRecord,
  activateModelVersionRecord,
  createApplicantProfileRecord,
  createApplicationRecord,
  grantConsentRecord,
  recordFinancialSignalObservation,
  recordStudentEvidenceObservation,
  resolveOperationalAlertRecord,
  revokeConsentRecord,
  saveReviewDecisionRecord,
  saveThinFileDeclarationRecord,
  updateApplicantProfileRecord,
  updateApplicationRecord,
  updateApplicationStatusRecord,
  updateConsentPreferencesRecord,
  upsertStudentProfileRecord,
} from './mutations';
import {
  getActiveConsentsByApplication,
  getActiveSessionUser,
  getApplicantProfileById,
  getApplicantProfileByUserId,
  getApplicationById,
  getApplications,
  getApplicationsByApplicant,
  getAssessmentById,
  getAssessmentsByApplication,
  getAuditLogs,
  getConsentPreferencesByUser,
  getFinancialSignalsByApplication,
  getLatestAssessmentByApplication,
  getModelVersions,
  getOperationalAlerts,
  getReviewsByApplication,
  getReviewsByReviewer,
  getLatestFinancialSignalByProfile,
  getLatestStudentEvidenceByProfile,
  getLatestThinFileDeclarationByProfile,
  getStudentEvidenceByApplication,
  getStudentProfileByProfileId,
  getThinFileDeclaration,
} from './selectors';
import { computePortfolioAnalytics } from './analyticsService';
import { canonicalDemoData } from './canonicalDemoData';
import { resetDemoState } from './storage';
import { ensureSimulatedTelemetryForApplication } from './telemetrySimulator';

export class CredoraDemoClient {
  private token: string | null = null;

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  clearToken(): void {
    this.token = null;
  }

  private getCurrentActorId(): string | null {
    if (this.token && this.token.startsWith('credora-demo-session-')) {
      return this.token.slice('credora-demo-session-'.length);
    }
    return getActiveSessionUser()?.id ?? null;
  }

  // =========================================================================
  // 1. DEMO AUTHENTICATION & IDENTITY
  // =========================================================================

  async login(credentials: LoginRequest): Promise<TokenResponse> {
    try {
      const resp = authenticateDemoUser(credentials.email, credentials.password);
      this.setToken(resp.access_token);
      return resp;
    } catch (err) {
      if (err instanceof DemoAuthError) {
        throw new ApiError(err.message, err.status, { detail: err.message });
      }
      throw err;
    }
  }

  async getMe(): Promise<UserResponse> {
    try {
      return getDemoUserFromToken(this.token);
    } catch (err) {
      if (err instanceof DemoAuthError) {
        throw new ApiError(err.message, err.status, { detail: err.message });
      }
      throw err;
    }
  }

  async register(
    data: UserCreateRequest & { name?: string; applicantSegment?: 'STUDENT' | 'GIG_WORKER' }
  ): Promise<UserResponse> {
    try {
      return registerDemoApplicant({
        name: data.name,
        email: data.email,
        password: data.password,
        applicantSegment: data.applicantSegment,
      });
    } catch (err) {
      if (err instanceof DemoAuthError) {
        throw new ApiError(err.message, err.status, { detail: err.message });
      }
      throw err;
    }
  }

  logout(): void {
    this.clearToken();
    logoutDemoSession();
  }

  // =========================================================================
  // 2. APPLICANT PROFILES
  // =========================================================================

  async createApplicant(data: BackendApplicantProfileCreate): Promise<BackendApplicantProfile> {
    const actorId = this.getCurrentActorId();
    const userId = data.user_id || actorId || undefined;
    if (userId) {
      const existing = getApplicantProfileByUserId(userId);
      if (existing) return existing;
    }
    return createApplicantProfileRecord(
      {
        ...data,
        user_id: userId,
        gig_work_type: data.gig_work_type || data.work_type || 'GIG_WORKER',
        years_working:
          data.years_working !== undefined
            ? data.years_working
            : data.experience_months
            ? Number((data.experience_months / 12).toFixed(1))
            : undefined,
        business_or_loan_purpose:
          data.business_or_loan_purpose || data.preferred_loan_purpose,
        average_working_days:
          data.average_working_days !== undefined
            ? data.average_working_days
            : data.average_working_days_per_week
            ? Math.min(31, Math.round(data.average_working_days_per_week * 4.33))
            : undefined,
      },
      actorId
    );
  }

  async getApplicantProfile(profileId: string): Promise<BackendApplicantProfile> {
    const profile = getApplicantProfileById(profileId);
    if (!profile) {
      throw new ApiError('Applicant profile not found', 404, { detail: 'Applicant profile not found' });
    }
    return profile;
  }

  async getApplicantByUserId(userId: string): Promise<BackendApplicantProfile> {
    const profile = getApplicantProfileByUserId(userId);
    if (!profile) {
      throw new ApiError('Applicant profile not found', 404, { detail: 'Applicant profile not found' });
    }
    return profile;
  }

  async updateApplicantProfile(
    profileId: string,
    data: BackendApplicantProfileUpdate | Partial<BackendApplicantProfileCreate>
  ): Promise<BackendApplicantProfile> {
    try {
      return updateApplicantProfileRecord(profileId, data, this.getCurrentActorId());
    } catch {
      throw new ApiError('Applicant profile not found', 404, { detail: 'Applicant profile not found' });
    }
  }

  // =========================================================================
  // 2B. STUDENT PROFILES, EVIDENCE & THIN-FILE DECLARATIONS
  // =========================================================================

  async getStudentProfile(profileId: string): Promise<StudentProfileDetails | null> {
    return getStudentProfileByProfileId(profileId);
  }

  async upsertStudentProfile(details: StudentProfileDetails): Promise<StudentProfileDetails> {
    return upsertStudentProfileRecord(details, this.getCurrentActorId());
  }

  async recordStudentEvidence(
    evidence: Omit<StudentFinancialEvidence, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<StudentFinancialEvidence> {
    return recordStudentEvidenceObservation(evidence, this.getCurrentActorId());
  }

  async getStudentEvidence(applicationId: string): Promise<StudentFinancialEvidence | null> {
    return getStudentEvidenceByApplication(applicationId);
  }

  async getLatestStudentEvidenceByProfile(
    profileId: string
  ): Promise<StudentFinancialEvidence | null> {
    return getLatestStudentEvidenceByProfile(profileId);
  }

  async getLatestThinFileDeclarationByProfile(
    profileId: string
  ): Promise<ThinFileDeclaration | null> {
    return getLatestThinFileDeclarationByProfile(profileId);
  }

  async getLatestFinancialSignalByProfile(
    profileId: string
  ): Promise<BackendFinancialSignal | null> {
    return getLatestFinancialSignalByProfile(profileId);
  }

  async saveThinFileDeclaration(
    declaration: Omit<ThinFileDeclaration, 'id' | 'declaredAt'>
  ): Promise<ThinFileDeclaration> {
    return saveThinFileDeclarationRecord(declaration, this.getCurrentActorId());
  }

  async getThinFileDeclaration(applicationOrProfileId: string): Promise<ThinFileDeclaration | null> {
    return getThinFileDeclaration(applicationOrProfileId);
  }

  // =========================================================================
  // 3. CREDIT APPLICATIONS
  // =========================================================================

  async getApplications(params?: {
    skip?: number;
    limit?: number;
    status?: string;
    applicant_profile_id?: string;
  }): Promise<BackendApplication[]> {
    const all = getApplications({
      status: params?.status,
      applicantProfileId: params?.applicant_profile_id,
    });
    const skip = params?.skip ?? 0;
    const limit = params?.limit ?? all.length;
    return all.slice(skip, skip + limit);
  }

  async createApplication(data: BackendApplicationCreate): Promise<BackendApplication> {
    return createApplicationRecord(data, this.getCurrentActorId());
  }

  async getApplicationById(applicationId: string): Promise<BackendApplication> {
    const app = getApplicationById(applicationId);
    if (!app) {
      throw new ApiError('Application not found', 404, { detail: 'Application not found' });
    }
    return app;
  }

  async getApplicationsByApplicant(applicantProfileId: string): Promise<BackendApplication[]> {
    return getApplicationsByApplicant(applicantProfileId);
  }

  async updateApplicationStatus(
    applicationId: string,
    status: string,
    note?: string
  ): Promise<BackendApplication> {
    try {
      return updateApplicationStatusRecord(
        applicationId,
        status as BackendApplicationStatus,
        this.getCurrentActorId(),
        note
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid status transition';
      throw new ApiError(msg, 400, { detail: msg }, 'VALIDATION_ERROR', msg);
    }
  }

  async updateApplication(
    applicationId: string,
    data: BackendApplicationUpdate
  ): Promise<BackendApplication> {
    return updateApplicationRecord(applicationId, data, this.getCurrentActorId(), 'APPLICANT');
  }

  // =========================================================================
  // 4. CREDIT ASSESSMENTS (Deterministic Rule-Based Engine)
  // =========================================================================

  async triggerAssessment(applicationId: string): Promise<BackendAssessment> {
    try {
      return generateAssessmentForApplication({
        applicationId,
        actorId: this.getCurrentActorId(),
        actorRole: 'APPLICANT',
      });
    } catch (err) {
      if (err instanceof AssessmentConsentError) {
        throw new ApiError(err.message, 403, { detail: err.message }, 'FORBIDDEN', err.message);
      }
      if (err instanceof AssessmentNotFoundError) {
        throw new ApiError(err.message, 404, { detail: err.message }, 'NOT_FOUND', err.message);
      }
      throw err;
    }
  }

  async getAssessmentById(assessmentId: string): Promise<BackendAssessment> {
    const asmt = getAssessmentById(assessmentId);
    if (!asmt) {
      throw new ApiError('Assessment not found', 404, { detail: 'Assessment not found' });
    }
    return asmt;
  }

  async getLatestAssessmentByApplication(applicationId: string): Promise<BackendAssessment> {
    const asmt = getLatestAssessmentByApplication(applicationId);
    if (!asmt) {
      throw new ApiError('Assessment not found', 404, { detail: 'Assessment not found' });
    }
    return asmt;
  }

  async getAssessmentsByApplication(applicationId: string): Promise<BackendAssessment[]> {
    return getAssessmentsByApplication(applicationId);
  }

  async triggerAssessmentAdapted(applicationId: string): Promise<CreditAssessmentResult> {
    const raw = await this.triggerAssessment(applicationId);
    return adaptAssessment(raw);
  }

  // =========================================================================
  // 5. FINANCIAL SIGNALS & TELEMETRY
  // =========================================================================

  async recordFinancialSignals(
    applicationId: string,
    signals: BackendFinancialSignalCreate
  ): Promise<BackendFinancialSignal> {
    const actorId = this.getCurrentActorId();
    const app = getApplicationById(applicationId);
    const profileId = signals.applicant_profile_id || app?.applicant_profile_id || 'PROF-DEMO';
    const profile = getApplicantProfileById(profileId);

    const primaryPlatform =
      (signals.signal_metadata?.primary_platform as string | undefined) ||
      profile?.primary_income_source ||
      'Swiggy Delivery Partner';
    const avgMonthly = Number(signals.average_income ?? profile?.declared_monthly_income ?? 36000);
    const vol = Number(signals.income_volatility ?? 0.25);
    const lowestMonthly = Math.max(0, Math.round(avgMonthly * (1 - vol)));
    const recoveryDays = Number(signals.signal_metadata?.typical_recovery_days ?? 12);
    const workDaysPerWeek = Number(profile?.average_working_days_per_week ?? 6);

    const telemetry = ensureSimulatedTelemetryForApplication(
      {
        applicationId,
        applicantProfileId: profileId,
        platforms: [primaryPlatform],
        averageMonthlyIncome: avgMonthly,
        lowestMonthIncome: lowestMonthly,
        workDaysPerWeek,
        typicalRecoveryDays: recoveryDays,
      },
      { actorId }
    );

    const telemetrySeries = signals.telemetry_series ?? {
      observed_days: telemetry.observedDays,
      active_signal_groups: telemetry.activeSignalGroups,
      weekly_payouts: telemetry.weeklyPayouts.map((p) => ({
        cycle_index: p.cycleIndex,
        payout_timestamp: p.payoutTimestamp,
        net_amount: p.netAmount,
        gross_amount: p.grossAmount,
        active_days: p.activeDays,
      })),
    };

    return recordFinancialSignalObservation(
      applicationId,
      {
        ...signals,
        applicant_profile_id: profileId,
        active_days: signals.active_days ?? telemetry.activeDays,
        telemetry_series: telemetrySeries,
        measurement_period_start:
          signals.measurement_period_start ?? telemetry.observedPeriodStart,
        measurement_period_end:
          signals.measurement_period_end ?? telemetry.observedPeriodEnd,
      },
      actorId
    );
  }

  async getFinancialSignals(applicationId: string): Promise<BackendFinancialSignal[]> {
    return getFinancialSignalsByApplication(applicationId);
  }

  // =========================================================================
  // 6. CONSENTS
  // =========================================================================

  async createConsent(data: BackendConsentCreate): Promise<BackendConsent> {
    return grantConsentRecord(data, this.getCurrentActorId());
  }

  async getActiveConsentsByApplication(applicationId: string): Promise<BackendConsent[]> {
    return getActiveConsentsByApplication(applicationId);
  }

  async revokeConsent(consentId: string): Promise<BackendConsent> {
    return revokeConsentRecord(consentId, this.getCurrentActorId());
  }

  async getConsentPreferences(userId?: string): Promise<BackendConsentPreferences> {
    const targetUserId = userId || this.getCurrentActorId();
    if (!targetUserId) {
      throw new ApiError('Unauthorized', 401, { detail: 'No active demo user' });
    }
    return getConsentPreferencesByUser(targetUserId);
  }

  async updateConsentPreferences(
    preferences: BackendConsentPreferencesUpdate,
    userId?: string
  ): Promise<BackendConsentPreferences> {
    const targetUserId = userId || this.getCurrentActorId();
    if (!targetUserId) {
      throw new ApiError('Unauthorized', 401, { detail: 'No active demo user' });
    }
    return updateConsentPreferencesRecord(targetUserId, preferences, this.getCurrentActorId());
  }

  async revokeConsentPreference(
    preferenceKey: string,
    userId?: string
  ): Promise<BackendConsentPreferences> {
    return this.updateConsentPreferences({ [preferenceKey]: false }, userId);
  }

  // =========================================================================
  // 7. UNDERWRITER REVIEWS & ADMIN READS (Full Reviewer Workflows in M6)
  // =========================================================================

  async createReview(
    applicationId: string,
    review: BackendUnderwriterReviewCreate
  ): Promise<BackendUnderwriterReview> {
    return saveReviewDecisionRecord(applicationId, review, this.getCurrentActorId());
  }

  async getReviewsByApplication(applicationId: string): Promise<BackendUnderwriterReview[]> {
    return getReviewsByApplication(applicationId);
  }

  async getReviewsByReviewer(reviewerId: string): Promise<BackendUnderwriterReview[]> {
    return getReviewsByReviewer(reviewerId);
  }

  async getModelVersions(): Promise<BackendModelVersion[]> {
    return getModelVersions();
  }

  async activateModelVersion(id: string): Promise<BackendModelVersion> {
    try {
      return activateModelVersionRecord(id, this.getCurrentActorId());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Model version not found';
      throw new ApiError(msg, 404, { detail: msg }, 'NOT_FOUND', msg);
    }
  }

  async runFairnessAudit(
    id: string,
    data?: BackendFairnessAuditRequest
  ): Promise<BackendFairnessAuditResponse> {
    const model = getModelVersions().find((m) => m.id === id) ?? getModelVersions()[0];
    const subgroupField = data?.subgroup_field || 'gig_sectors';
    const category = canonicalDemoData.mlInsights.fairness.categories.find(
      (c) => c.id === subgroupField
    );

    if (!category) {
      return {
        model_version_id: model.id,
        model_name: model.model_name,
        version: model.version,
        evaluation_timestamp: new Date().toISOString(),
        subgroup_field: subgroupField,
        threshold: data?.threshold ?? 0.5,
        sample_count: 0,
        subgroups: {},
        demographic_parity_ratio: null,
        equal_opportunity_difference: null,
        limitations_disclaimer:
          'DEMONSTRATION ONLY: No synthetic fairness cohort data exists for the requested subgroup key.',
        audit_notes: [
          `Unknown subgroup_field '${subgroupField}'; available keys: ${canonicalDemoData.mlInsights.fairness.categories.map((c) => c.id).join(', ')}.`,
        ],
      };
    }

    const subgroups: BackendFairnessAuditResponse['subgroups'] = {};
    for (const sg of category.subgroups) {
      subgroups[sg.name] = {
        subgroup_name: sg.name,
        sample_count: sg.sampleCount,
        positive_actual_count: Math.round(sg.sampleCount * (sg.favorableRate / 100)),
        negative_actual_count: Math.round(sg.sampleCount * (sg.selectionRate / 100)),
        empirical_default_rate: Number((sg.selectionRate / 100).toFixed(3)),
        favorable_prediction_rate: Number((sg.favorableRate / 100).toFixed(3)),
        true_positive_rate: Number((sg.truePositiveRate / 100).toFixed(3)),
        false_positive_rate: Number((sg.falsePositiveRate / 100).toFixed(3)),
        precision: 0.91,
      };
    }

    return {
      model_version_id: model.id,
      model_name: model.model_name,
      version: model.version,
      evaluation_timestamp: new Date().toISOString(),
      subgroup_field: subgroupField,
      threshold: data?.threshold ?? 0.5,
      sample_count: category.subgroups.reduce((acc, s) => acc + s.sampleCount, 0),
      subgroups,
      demographic_parity_ratio: category.dpr,
      equal_opportunity_difference: category.eod,
      limitations_disclaimer:
        'DEMONSTRATION ONLY: Illustrative synthetic subgroup metrics for CREDORA prototype review. Not a live ML fairness audit.',
      audit_notes: [
        'Computed over synthetic Indian gig-worker demonstration cohort.',
        'Rule-based scoring rubrics are not production lending models.',
      ],
    };
  }

  async getGlobalSHAP(modelVersionId: string): Promise<BackendGlobalSHAPResponse> {
    const model = getModelVersions().find((m) => m.id === modelVersionId) ?? getModelVersions()[0];
    return {
      model_version_id: model.id,
      model_version: model.version,
      model_name: model.model_name,
      evaluated_at: new Date().toISOString(),
      sample_count: 1673,
      dataset_source: 'CREDORA Synthetic Gig-Worker Demo Cohort',
      features: [
        { feature_name: 'income_consistency', mean_abs_shap: 0.34, mean_shap: 0.22, rank: 1 },
        { feature_name: 'income_volatility', mean_abs_shap: 0.29, mean_shap: -0.14, rank: 2 },
        { feature_name: 'payout_regularity', mean_abs_shap: 0.21, mean_shap: 0.18, rank: 3 },
        { feature_name: 'obligation_to_income', mean_abs_shap: 0.16, mean_shap: -0.11, rank: 4 },
      ],
    };
  }

  async getAuditLogs(params?: {
    skip?: number;
    limit?: number;
    action?: string;
    entity_type?: string;
    entity_id?: string;
    user_id?: string;
    application_id?: string;
  }): Promise<BackendAuditLog[]> {
    return getAuditLogs({
      skip: params?.skip,
      limit: params?.limit,
      action: params?.action,
      entityType: params?.entity_type,
      entityId: params?.entity_id,
      userId: params?.user_id,
      applicationId: params?.application_id,
    });
  }

  async getAuditLogsAdapted(params?: {
    skip?: number;
    limit?: number;
    action?: string;
    entity_type?: string;
    entity_id?: string;
    user_id?: string;
    application_id?: string;
  }): Promise<AuditLogEntry[]> {
    const raw = await this.getAuditLogs(params);
    return raw.map(adaptAuditLog);
  }

  async getPortfolioAnalytics(
    params?: PortfolioAnalyticsQueryParams
  ): Promise<BackendPortfolioAnalytics> {
    return computePortfolioAnalytics(params);
  }

  async getSectorRisk(): Promise<BackendSectorRiskItem[]> {
    return computePortfolioAnalytics().sector_risk;
  }

  async getPortfolioAnalyticsAdapted(
    params?: PortfolioAnalyticsQueryParams
  ): Promise<AdaptedPortfolioAnalytics> {
    const raw = await this.getPortfolioAnalytics(params);
    return adaptPortfolioAnalytics(raw);
  }

  async getSectorRiskAdapted(): Promise<AdaptedSectorRisk[]> {
    const raw = await this.getSectorRisk();
    return adaptSectorRisk(raw);
  }

  async getOperationalAlerts(params?: { status?: string }): Promise<OperationalAlert[]> {
    return getOperationalAlerts(params?.status).map(adaptOperationalAlert);
  }

  async getOperationalAlert(id: string): Promise<OperationalAlert> {
    const found = getOperationalAlerts().find((a) => a.id === id);
    if (!found) throw new ApiError('Alert not found', 404);
    return adaptOperationalAlert(found);
  }

  async acknowledgeOperationalAlert(id: string): Promise<OperationalAlert> {
    return adaptOperationalAlert(acknowledgeOperationalAlertRecord(id, this.getCurrentActorId()));
  }

  async resolveOperationalAlert(id: string): Promise<OperationalAlert> {
    return adaptOperationalAlert(resolveOperationalAlertRecord(id, this.getCurrentActorId()));
  }

  // --- Demo Store Reset (preserves auth tokens & unrelated browser storage) ---

  async resetDemoData(actorId?: string | null): Promise<{
    reset: true;
    users: number;
    profiles: number;
    applications: number;
    assessments: number;
    lastResetAt: string | null;
  }> {
    const nextState = resetDemoState(actorId ?? this.getCurrentActorId());
    return {
      reset: true,
      users: nextState.users.length,
      profiles: nextState.applicantProfiles.length,
      applications: nextState.applications.length,
      assessments: nextState.assessments.length,
      lastResetAt: nextState.metadata.lastResetAt,
    };
  }
}
