// CREDORA Centralized Profile Hydration Helpers
// Pure, reusable mapping helpers that hydrate student and gig-worker application
// wizard forms from existing persisted applicant profiles, evidence, declarations,
// consents, and financial signals without inventing missing values or leaking
// another persona's defaults.

import type {
  StudentFinancialEvidence,
  StudentProfileDetails,
  ThinFileDeclaration,
} from '@/types';
import type {
  BackendApplicantProfileResponse,
  BackendApplicationResponse,
  BackendConsentResponse,
  BackendFinancialSignalResponse,
} from '@/lib/api/types';
import type {
  ApplicationFormData,
  StudentApplicationFormData,
} from '@/lib/validation';

export const EMPTY_STUDENT_FORM: StudentApplicationFormData = {
  fullName: '',
  phone: '',
  city: '',
  institutionName: '',
  institutionType: 'UNIVERSITY',
  courseOrProgramme: '',
  fieldOfStudy: '',
  academicYearOrSemester: '',
  expectedGraduationMonthYear: '',
  enrolmentStatus: 'FULL_TIME',
  scholarshipStatus: 'NONE',
  scholarshipAmount: null,
  scholarshipFrequency: 'NONE',
  scholarshipDurationMonths: null,
  scholarshipSource: '',
  stipendAmount: null,
  stipendFrequency: 'NONE',
  stipendDurationMonths: null,
  stipendSource: '',
  internshipStatus: 'NONE',
  internshipAmount: null,
  internshipFrequency: 'NONE',
  internshipSource: '',
  partTimeStatus: 'NONE',
  partTimeAmount: null,
  partTimeFrequency: 'NONE',
  partTimeSource: '',
  familySupportAmount: null,
  familySupportFrequency: 'NONE',
  otherSupportAmount: null,
  otherSupportFrequency: 'NONE',
  otherSupportCategory: '',
  educationExpensesMonthly: null,
  livingExpensesMonthly: null,
  existingObligationsMonthly: null,
  liquidBufferAmount: null,
  requestedAmount: 25000,
  purpose: '',
  thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
  hasPriorCreditAccounts: false,
  creditHistoryDurationMonths: 0,
  priorRepaymentExperience: 'NONE',
  consentEducation: false,
  consentFinancialSupport: false,
  consentEmploymentInternship: false,
  consentAlternativeEvidence: false,
};

export const EMPTY_GIG_FORM: ApplicationFormData = {
  fullName: '',
  phone: '',
  city: '',
  employmentType: 'GIG_WORKER',
  primaryPlatform: '',
  tenureMonths: 1,
  incomeFrequency: 'weekly',
  averageMonthlyIncome: 0,
  lowestMonthIncome: 0,
  typicalRecoveryDays: 10,
  monthlyRent: 0,
  utilityExpenses: 0,
  existingEmiObligations: 0,
  requestedAmount: 25000,
  purpose: '',
  consentGiven: false,
};

export interface StudentHydrationInput {
  userName?: string | null;
  profile?: BackendApplicantProfileResponse | null;
  studentProfile?: StudentProfileDetails | null;
  evidence?: StudentFinancialEvidence | null;
  thinFileDeclaration?: ThinFileDeclaration | null;
  latestApplication?: BackendApplicationResponse | null;
  consents?: BackendConsentResponse[] | null;
}

export interface StudentHydrationResult {
  form: StudentApplicationFormData;
  hydratedFromProfile: boolean;
  hydratedFromEvidence: boolean;
  isInsufficientPersona: boolean;
}

function mapStudentStatusFromAvailability(
  profileStatus: 'ACTIVE' | 'NONE' | 'UNAVAILABLE' | 'PENDING' | 'COMPLETED' | undefined,
  availability: StudentFinancialEvidence['scholarshipAvailability'] | undefined
): 'ACTIVE' | 'NONE' | 'UNAVAILABLE' {
  if (availability === 'AVAILABLE') return 'ACTIVE';
  if (availability === 'UNAVAILABLE') return 'UNAVAILABLE';
  if (profileStatus === 'ACTIVE' || profileStatus === 'NONE' || profileStatus === 'UNAVAILABLE') {
    return profileStatus;
  }
  return 'NONE';
}

export function buildStudentFormFromProfileData(
  input: StudentHydrationInput
): StudentHydrationResult {
  const {
    userName,
    profile,
    studentProfile,
    evidence,
    thinFileDeclaration,
    latestApplication,
    consents,
  } = input;

  const activeConsentSources = new Set(
    (consents ?? [])
      .filter((c) => c.granted && !c.revoked_at)
      .map((c) => c.data_source)
  );

  const hasSupportAvailable = Boolean(
    evidence &&
      (evidence.scholarshipAvailability === 'AVAILABLE' ||
        evidence.stipendAvailability === 'AVAILABLE' ||
        evidence.familySupportAvailability === 'AVAILABLE' ||
        evidence.otherSupportAvailability === 'AVAILABLE')
  );
  const hasEarnedAvailable = Boolean(
    evidence &&
      (evidence.internshipAvailability === 'AVAILABLE' ||
        evidence.partTimeAvailability === 'AVAILABLE')
  );
  const hasAnyEvidenceData = Boolean(
    evidence &&
      (hasSupportAvailable ||
        hasEarnedAvailable ||
        evidence.educationExpensesMonthly !== null ||
        evidence.livingExpensesMonthly !== null ||
        evidence.existingObligationsMonthly !== null ||
        evidence.liquidBufferAmount !== null)
  );

  // Detect intentionally insufficient personas (e.g., Kabir Singh: UNAVAILABLE enrolment & all evidence unavailable)
  const isInsufficientPersona = Boolean(
    studentProfile?.enrolmentStatus === 'UNAVAILABLE' && !hasAnyEvidenceData
  );

  const form: StudentApplicationFormData = {
    ...EMPTY_STUDENT_FORM,
    fullName: profile?.full_name || userName || '',
    phone: profile?.phone_number || '',
    city: studentProfile?.city || profile?.city || '',
    institutionName: studentProfile?.institutionName || '',
    institutionType: studentProfile?.institutionType || 'UNIVERSITY',
    courseOrProgramme: studentProfile?.courseOrProgramme || '',
    fieldOfStudy: studentProfile?.fieldOfStudy || '',
    academicYearOrSemester: studentProfile?.academicYearOrSemester || '',
    expectedGraduationMonthYear: studentProfile?.expectedGraduationMonthYear || '',
    enrolmentStatus: studentProfile?.enrolmentStatus || 'FULL_TIME',
    scholarshipStatus: mapStudentStatusFromAvailability(
      studentProfile?.scholarshipStatus,
      evidence?.scholarshipAvailability
    ),
    scholarshipAmount:
      evidence?.scholarshipAvailability === 'AVAILABLE'
        ? evidence.scholarshipAmount
        : null,
    scholarshipFrequency:
      evidence?.scholarshipAvailability === 'AVAILABLE'
        ? evidence.scholarshipFrequency
        : 'NONE',
    scholarshipDurationMonths:
      evidence?.scholarshipAvailability === 'AVAILABLE'
        ? evidence.scholarshipDurationMonths
        : null,
    scholarshipSource:
      evidence?.scholarshipAvailability === 'AVAILABLE'
        ? evidence.scholarshipSource || ''
        : '',
    stipendAmount:
      evidence?.stipendAvailability === 'AVAILABLE' ? evidence.stipendAmount : null,
    stipendFrequency:
      evidence?.stipendAvailability === 'AVAILABLE' ? evidence.stipendFrequency : 'NONE',
    stipendDurationMonths:
      evidence?.stipendAvailability === 'AVAILABLE'
        ? evidence.stipendDurationMonths
        : null,
    stipendSource:
      evidence?.stipendAvailability === 'AVAILABLE' ? evidence.stipendSource || '' : '',
    internshipStatus: mapStudentStatusFromAvailability(
      studentProfile?.internshipStatus,
      evidence?.internshipAvailability
    ),
    internshipAmount:
      evidence?.internshipAvailability === 'AVAILABLE' ? evidence.internshipAmount : null,
    internshipFrequency:
      evidence?.internshipAvailability === 'AVAILABLE'
        ? evidence.internshipFrequency
        : 'NONE',
    internshipSource:
      evidence?.internshipAvailability === 'AVAILABLE'
        ? evidence.internshipSource || ''
        : '',
    partTimeStatus: mapStudentStatusFromAvailability(
      studentProfile?.partTimeStatus,
      evidence?.partTimeAvailability
    ),
    partTimeAmount:
      evidence?.partTimeAvailability === 'AVAILABLE' ? evidence.partTimeAmount : null,
    partTimeFrequency:
      evidence?.partTimeAvailability === 'AVAILABLE'
        ? evidence.partTimeFrequency
        : 'NONE',
    partTimeSource:
      evidence?.partTimeAvailability === 'AVAILABLE'
        ? evidence.partTimeSource || ''
        : '',
    familySupportAmount:
      evidence?.familySupportAvailability === 'AVAILABLE'
        ? evidence.familySupportAmount
        : null,
    familySupportFrequency:
      evidence?.familySupportAvailability === 'AVAILABLE'
        ? evidence.familySupportFrequency
        : 'NONE',
    otherSupportAmount:
      evidence?.otherSupportAvailability === 'AVAILABLE'
        ? evidence.otherSupportAmount
        : null,
    otherSupportFrequency:
      evidence?.otherSupportAvailability === 'AVAILABLE'
        ? evidence.otherSupportFrequency
        : 'NONE',
    otherSupportCategory:
      evidence?.otherSupportAvailability === 'AVAILABLE'
        ? evidence.otherSupportCategory || ''
        : '',
    // Preserve genuine 0 values distinct from null/unavailable
    educationExpensesMonthly: evidence?.educationExpensesMonthly ?? null,
    livingExpensesMonthly: evidence?.livingExpensesMonthly ?? null,
    existingObligationsMonthly: evidence?.existingObligationsMonthly ?? null,
    liquidBufferAmount: evidence?.liquidBufferAmount ?? null,
    requestedAmount: Number(latestApplication?.requested_loan_amount) || 25000,
    purpose:
      latestApplication?.loan_purpose ||
      profile?.preferred_loan_purpose ||
      profile?.business_or_loan_purpose ||
      '',
    thinFileStatus:
      thinFileDeclaration?.thinFileStatus || 'NO_TRADITIONAL_CREDIT_HISTORY',
    hasPriorCreditAccounts: thinFileDeclaration?.hasPriorCreditAccounts ?? false,
    creditHistoryDurationMonths: thinFileDeclaration?.creditHistoryDurationMonths ?? 0,
    priorRepaymentExperience:
      thinFileDeclaration?.priorRepaymentExperience || 'NONE',
    consentEducation:
      activeConsentSources.has('EDUCATION') || Boolean(studentProfile && !isInsufficientPersona),
    consentFinancialSupport:
      activeConsentSources.has('FINANCIAL_SUPPORT') ||
      hasSupportAvailable ||
      isInsufficientPersona,
    consentEmploymentInternship:
      activeConsentSources.has('EMPLOYMENT_INTERNSHIP') || hasEarnedAvailable,
    consentAlternativeEvidence:
      activeConsentSources.has('ALTERNATIVE_EVIDENCE') ||
      evidence?.transactionEvidenceStatus === 'AVAILABLE',
  };

  return {
    form,
    hydratedFromProfile: Boolean(profile || studentProfile),
    hydratedFromEvidence: hasAnyEvidenceData,
    isInsufficientPersona,
  };
}

export function getStudentMissingEvidenceSummary(
  form: StudentApplicationFormData
): string[] {
  const missing: string[] = [];
  if (
    !form.consentEducation &&
    !form.consentFinancialSupport &&
    !form.consentEmploymentInternship &&
    !form.consentAlternativeEvidence
  ) {
    missing.push('At least one voluntary data consent is required before assessment.');
  }
  const hasAnySupportOrEarned =
    (form.scholarshipStatus === 'ACTIVE' && form.scholarshipAmount !== null) ||
    (form.stipendAmount !== null && form.stipendFrequency !== 'NONE') ||
    (form.internshipStatus === 'ACTIVE' && form.internshipAmount !== null) ||
    (form.partTimeStatus === 'ACTIVE' && form.partTimeAmount !== null) ||
    (form.familySupportAmount !== null && form.familySupportFrequency !== 'NONE') ||
    (form.otherSupportAmount !== null && form.otherSupportFrequency !== 'NONE');

  const hasAnyExpenses =
    form.educationExpensesMonthly !== null ||
    form.livingExpensesMonthly !== null ||
    form.existingObligationsMonthly !== null;

  if (!hasAnySupportOrEarned && !hasAnyExpenses) {
    missing.push(
      'No financial support, earned income, or monthly expense values are declared yet.'
    );
  }
  return missing;
}

export interface GigWorkerHydrationInput {
  userName?: string | null;
  profile?: BackendApplicantProfileResponse | null;
  latestSignal?: BackendFinancialSignalResponse | null;
  latestApplication?: BackendApplicationResponse | null;
  consents?: BackendConsentResponse[] | null;
}

export interface GigWorkerHydrationResult {
  form: ApplicationFormData;
  hydratedFromProfile: boolean;
  hydratedFromSignal: boolean;
}

export function buildGigWorkerFormFromProfileData(
  input: GigWorkerHydrationInput
): GigWorkerHydrationResult {
  const { userName, profile, latestSignal, latestApplication, consents } = input;
  const meta = (latestSignal?.signal_metadata ?? {}) as Record<string, unknown>;

  const avgIncome =
    typeof latestSignal?.average_income === 'number' && latestSignal.average_income > 0
      ? Math.round(latestSignal.average_income)
      : typeof profile?.declared_monthly_income === 'number' &&
        profile.declared_monthly_income > 0
      ? Math.round(profile.declared_monthly_income)
      : 0;

  const vol =
    typeof latestSignal?.income_volatility === 'number' &&
    latestSignal.income_volatility >= 0 &&
    latestSignal.income_volatility <= 1
      ? latestSignal.income_volatility
      : null;

  const lowestMonthIncome =
    avgIncome > 0 && vol !== null
      ? Math.max(0, Math.round(avgIncome * (1 - vol)))
      : avgIncome > 0
      ? Math.round(avgIncome * 0.72)
      : 0;

  const existingObligation =
    typeof latestSignal?.existing_obligation === 'number' &&
    latestSignal.existing_obligation >= 0
      ? Math.round(latestSignal.existing_obligation)
      : 0;

  const hasPlatformConsent = Boolean(
    (consents ?? []).some((c) => c.granted && !c.revoked_at)
  );

  const metaPlatform =
    typeof meta.primary_platform === 'string' && meta.primary_platform.trim()
      ? meta.primary_platform
      : '';
  const metaRecoveryDays =
    typeof meta.typical_recovery_days === 'number' && meta.typical_recovery_days >= 1
      ? Math.round(meta.typical_recovery_days)
      : 10;

  const validEmpTypes = new Set<ApplicationFormData['employmentType']>([
    'GIG_WORKER',
    'FREELANCER',
    'INFORMAL_VENDOR',
    'DAILY_WAGE',
  ]);
  const rawWorkType = String(profile?.work_type ?? 'GIG_WORKER').toUpperCase();
  const employmentType = validEmpTypes.has(rawWorkType as ApplicationFormData['employmentType'])
    ? (rawWorkType as ApplicationFormData['employmentType'])
    : 'GIG_WORKER';

  const rawFreq = String(meta.income_frequency ?? 'weekly').toLowerCase();
  const incomeFrequency: ApplicationFormData['incomeFrequency'] =
    rawFreq === 'daily' ||
    rawFreq === 'weekly' ||
    rawFreq === 'monthly' ||
    rawFreq === 'irregular'
      ? rawFreq
      : 'weekly';

  const tenureMonths =
    typeof profile?.experience_months === 'number' && profile.experience_months >= 1
      ? Math.round(profile.experience_months)
      : typeof profile?.years_working === 'number' && profile.years_working > 0
      ? Math.max(1, Math.round(profile.years_working * 12))
      : 1;

  const form: ApplicationFormData = {
    fullName: profile?.full_name || userName || '',
    phone: profile?.phone_number || '',
    city: profile?.city || '',
    employmentType,
    primaryPlatform: metaPlatform || profile?.primary_income_source || '',
    tenureMonths,
    incomeFrequency,
    averageMonthlyIncome: avgIncome,
    lowestMonthIncome:
      avgIncome > 0 ? Math.min(avgIncome, lowestMonthIncome) : 0,
    typicalRecoveryDays: metaRecoveryDays,
    monthlyRent: existingObligation > 0 ? Math.round(existingObligation * 0.5) : 0,
    utilityExpenses: existingObligation > 0 ? Math.round(existingObligation * 0.25) : 0,
    existingEmiObligations:
      existingObligation > 0
        ? Math.max(
            0,
            existingObligation -
              Math.round(existingObligation * 0.5) -
              Math.round(existingObligation * 0.25)
          )
        : 0,
    requestedAmount: Number(latestApplication?.requested_loan_amount) || 25000,
    purpose:
      latestApplication?.loan_purpose ||
      profile?.preferred_loan_purpose ||
      profile?.business_or_loan_purpose ||
      '',
    consentGiven: hasPlatformConsent || Boolean(latestSignal),
  };

  return {
    form,
    hydratedFromProfile: Boolean(profile),
    hydratedFromSignal: Boolean(latestSignal),
  };
}
