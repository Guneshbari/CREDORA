import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const repoRoot = process.cwd();
const outDir = path.join(os.tmpdir(), 'credora-verify-multi-segment');
fs.rmSync(outDir, { recursive: true, force: true });

const files = [
  'types/index.ts',
  'lib/validation/index.ts',
  'lib/auth/accessControl.ts',
  'lib/api/errors.ts',
  'lib/api/types.ts',
  'lib/api/adapters.ts',
  'lib/api/index.ts',
  'lib/demo/types.ts',
  'lib/demo/audit.ts',
  'lib/demo/auth.ts',
  'lib/demo/multiSegmentSeed.ts',
  'lib/demo/seedData.ts',
  'lib/demo/storage.ts',
  'lib/demo/hydration.ts',
  'lib/demo/selectors.ts',
  'lib/demo/mutations.ts',
  'lib/demo/scoringConfig.ts',
  'lib/demo/telemetrySimulator.ts',
  'lib/demo/financialMetrics.ts',
  'lib/demo/scoringEngine.ts',
  'lib/demo/assessmentService.ts',
  'lib/demo/analyticsService.ts',
  'lib/demo/canonicalDemoData.ts',
  'lib/demo/demoClient.ts',
].map((f) => path.join(repoRoot, f));

const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.CommonJS,
  moduleResolution: ts.ModuleResolutionKind.Node10,
  esModuleInterop: true,
  strict: true,
  skipLibCheck: true,
  outDir,
  rootDir: repoRoot,
  baseUrl: repoRoot,
  paths: { '@/*': ['./*'] },
});

const emitResult = program.emit();
assert.equal(emitResult.emitSkipped, false, 'TypeScript emit should succeed');

const require = createRequire(import.meta.url);
const Module = require('node:module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (request.startsWith('@/')) {
    request = path.join(outDir, request.slice(2));
  } else if (!request.startsWith('.') && !request.startsWith('/') && !request.startsWith('node:')) {
    const localPkg = path.join(repoRoot, 'node_modules', request);
    if (fs.existsSync(localPkg)) {
      request = localPkg;
    }
  }
  return origResolve.call(this, request, parent, ...rest);
};

const storeMap = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => { storeMap.set(k, String(v)); },
    removeItem: (k) => { storeMap.delete(k); },
    clear: () => { storeMap.clear(); },
  },
};

const { api, ApiError } = require(path.join(outDir, 'lib/api/index.js'));
const storageMod = require(path.join(outDir, 'lib/demo/storage.js'));
const hydrationMod = require(path.join(outDir, 'lib/demo/hydration.js'));
const selectorsMod = require(path.join(outDir, 'lib/demo/selectors.js'));
const engineMod = require(path.join(outDir, 'lib/demo/scoringEngine.js'));
const validationMod = require(path.join(outDir, 'lib/validation/index.js'));
const typesMod = require(path.join(outDir, 'lib/demo/types.js'));
const assessmentSvcMod = require(path.join(outDir, 'lib/demo/assessmentService.js'));
const adaptersMod = require(path.join(outDir, 'lib/api/adapters.js'));

// 1. Idempotent v1 -> v2 migration preserves existing records & classifies gig/informal workers properly
const v1Seed = {
  metadata: {
    schemaVersion: 1,
    initializedAt: '2026-09-01T00:00:00.000Z',
    lastUpdatedAt: '2026-09-01T00:00:00.000Z',
    lastResetAt: null,
    demoNotice: 'v1',
    seedRecordCounts: { users: 1, profiles: 2, applications: 1 },
  },
  users: [
    {
      id: 'USR-CUSTOM',
      email: 'custom.vendor@example.com',
      name: 'Custom Vendor',
      role: 'APPLICANT',
      city: 'Surat',
      passphraseVerifier: 'demo-v1-0000',
      isActive: true,
      isDemo: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    },
  ],
  activeSessionUserId: null,
  applicantProfiles: [
    {
      id: 'PROF-CUSTOM-1',
      user_id: 'USR-CUSTOM',
      full_name: 'Custom Vendor',
      work_type: 'INFORMAL_VENDOR',
      created_at: '2026-09-01T00:00:00.000Z',
      updated_at: '2026-09-01T00:00:00.000Z',
    },
  ],
  applications: [
    {
      id: 'APP-CUSTOM-1',
      applicant_profile_id: 'PROF-CUSTOM-1',
      requested_loan_amount: 12000,
      status: 'SUBMITTED',
      created_at: '2026-09-01T00:00:00.000Z',
      updated_at: '2026-09-01T00:00:00.000Z',
    },
  ],
  consents: [],
  consentPreferences: {},
  financialSignals: [],
  telemetryRecords: [],
  assessments: [],
  reviews: [],
  operationalAlerts: [],
  modelVersions: [],
  auditLogs: [],
};

storeMap.set(typesMod.DEMO_STORAGE_KEY, JSON.stringify(v1Seed));
storageMod.clearMemoryDemoStateForTesting();
const migrated1 = storageMod.readDemoState();
assert.equal(migrated1.metadata.schemaVersion, 2);
assert.ok(migrated1.applications.some((a) => a.id === 'APP-CUSTOM-1'), 'Existing v1 app preserved');
assert.equal(
  selectorsMod.getApplicantSegmentByProfileId('PROF-CUSTOM-1'),
  'GIG_WORKER',
  'INFORMAL_VENDOR must never be misclassified as STUDENT'
);
const migrated2 = storageMod.readDemoState();
assert.equal(migrated2.applications.length, migrated1.applications.length, 'Migration must be idempotent');
console.log('PASS 1: v1 -> v2 migration preserves records & is idempotent');

// Reset to canonical v2 state
storageMod.resetDemoState();

// 2. Seeded Student Personas: Ananya (Scholarship+Stipend), Meera (Family only, 0 earned), Kabir (Insufficient)
await api.login({ email: 'ananya.iyer@example.com', password: 'Password123!' });
const ananyaAsmt = await api.getLatestAssessmentByApplication('APP-9501');
assert.equal(ananyaAsmt.risk_level, 'LOWER');
assert.ok((ananyaAsmt.score ?? 0) >= 720);

const meeraAsmt = await api.getLatestAssessmentByApplication('APP-9503');
assert.notEqual(meeraAsmt.score, null, 'Student with family support and ₹0 earned income is still eligible');

const kabirAsmt = await api.getLatestAssessmentByApplication('APP-9504');
assert.equal(kabirAsmt.score, null, 'Insufficient student evidence must return null score');
assert.equal(kabirAsmt.risk_level, 'INSUFFICIENT');
console.log('PASS 2: Seeded student personas (scholarship, family-only, insufficient-evidence)');

// 3. Student scoring rules: thin-file neutrality, missing buffer neutrality, institution prestige neutrality
const baseStuProfile = {
  applicantProfileId: 'PROF-TEST',
  institutionName: 'State College A',
  institutionType: 'COLLEGE',
  courseOrProgramme: 'B.Sc Physics',
  fieldOfStudy: 'Physics',
  academicYearOrSemester: 'Year 2',
  expectedGraduationMonthYear: 'May 2027',
  enrolmentStatus: 'FULL_TIME',
  scholarshipStatus: 'ACTIVE',
  internshipStatus: 'NONE',
  partTimeStatus: 'NONE',
  city: 'Jaipur',
};
const baseEvd = {
  id: 'SEVD-T',
  applicationId: 'APP-T',
  applicantProfileId: 'PROF-TEST',
  scholarshipAmount: 48000,
  scholarshipFrequency: 'ANNUAL',
  scholarshipDurationMonths: 12,
  scholarshipSource: 'Merit',
  scholarshipProvenance: 'SELF_DECLARED',
  scholarshipAvailability: 'AVAILABLE',
  stipendAmount: null,
  stipendFrequency: 'NONE',
  stipendDurationMonths: null,
  stipendSource: null,
  stipendProvenance: 'SELF_DECLARED',
  stipendAvailability: 'NOT_APPLICABLE',
  partTimeAmount: null,
  partTimeFrequency: 'NONE',
  partTimeSource: null,
  partTimeProvenance: 'SELF_DECLARED',
  partTimeAvailability: 'NOT_APPLICABLE',
  internshipAmount: null,
  internshipFrequency: 'NONE',
  internshipSource: null,
  internshipProvenance: 'SELF_DECLARED',
  internshipAvailability: 'NOT_APPLICABLE',
  familySupportAmount: 8000,
  familySupportFrequency: 'MONTHLY',
  familySupportProvenance: 'SELF_DECLARED',
  familySupportAvailability: 'AVAILABLE',
  otherSupportAmount: null,
  otherSupportFrequency: 'NONE',
  otherSupportCategory: null,
  otherSupportProvenance: 'SELF_DECLARED',
  otherSupportAvailability: 'NOT_APPLICABLE',
  educationExpensesMonthly: 3000,
  livingExpensesMonthly: 5000,
  existingObligationsMonthly: 0,
  liquidBufferAmount: null,
  transactionEvidenceStatus: 'UNAVAILABLE',
  createdAt: '2026-09-20T00:00:00Z',
  updatedAt: '2026-09-20T00:00:00Z',
};

const outNoCredit = engineMod.computeStudentDeterministicAssessment({
  studentProfile: baseStuProfile,
  evidence: baseEvd,
  thinFileDeclaration: {
    id: 'TF-1',
    applicantProfileId: 'PROF-TEST',
    thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
    hasPriorCreditAccounts: false,
    creditHistoryDurationMonths: 0,
    priorRepaymentExperience: 'NONE',
    evidenceSource: 'SELF_DECLARED',
    availabilityStatus: 'AVAILABLE',
    declaredAt: '2026-09-20T00:00:00Z',
  },
  hasActiveConsent: true,
});
const outPrestigeChanged = engineMod.computeStudentDeterministicAssessment({
  studentProfile: { ...baseStuProfile, institutionName: 'IIT Premier Demo', city: 'Mumbai' },
  evidence: baseEvd,
  thinFileDeclaration: {
    id: 'TF-2',
    applicantProfileId: 'PROF-TEST',
    thinFileStatus: 'HAS_CREDIT_HISTORY',
    hasPriorCreditAccounts: true,
    creditHistoryDurationMonths: 24,
    priorRepaymentExperience: 'NONE',
    evidenceSource: 'SELF_DECLARED',
    availabilityStatus: 'AVAILABLE',
    declaredAt: '2026-09-20T00:00:00Z',
  },
  hasActiveConsent: true,
});
assert.equal(
  outNoCredit.score,
  outPrestigeChanged.score,
  'Institution name, city, and absence of bureau history must not change score'
);
const bufFactor = outNoCredit.factorEvaluations.find((f) => f.id === 'student_financial_buffer');
assert.equal(bufFactor.evidenceStatus, 'UNAVAILABLE');
assert.equal(bufFactor.contribution, 0);
console.log('PASS 3: Student neutrality (thin-file, missing buffer, institution/city)');

// 4. Student end-to-end creation, consent revocation, and reviewer decision visibility
const reg = await api.register({ name: 'Siddharth Rao', email: 'siddharth.rao@example.com', password: 'Password123!', applicantSegment: 'STUDENT' });
await api.login({ email: 'siddharth.rao@example.com', password: 'Password123!' });
const sProf = await api.getApplicantByUserId(reg.id);
await api.upsertStudentProfile({
  applicantProfileId: sProf.id,
  institutionName: 'Bengaluru Science College (Demo)',
  institutionType: 'COLLEGE',
  courseOrProgramme: 'B.Sc Data Science',
  fieldOfStudy: 'Data Science',
  academicYearOrSemester: 'Year 2',
  expectedGraduationMonthYear: 'May 2027',
  enrolmentStatus: 'FULL_TIME',
  scholarshipStatus: 'ACTIVE',
  internshipStatus: 'NONE',
  partTimeStatus: 'NONE',
  city: 'Bengaluru',
});
const sApp = await api.createApplication({
  applicant_profile_id: sProf.id,
  requested_loan_amount: 25000,
  loan_purpose: 'Laptop Upgrade',
  preferred_repayment_period: 12,
});
const sConsent = await api.createConsent({
  application_id: sApp.id,
  applicant_profile_id: sProf.id,
  data_source: 'EDUCATION',
  purpose: 'Student evaluation demo',
  granted: true,
});
await api.recordStudentEvidence({ ...baseEvd, applicationId: sApp.id, applicantProfileId: sProf.id });
const sAsmt = await api.triggerAssessment(sApp.id);
assert.ok(sAsmt.score >= 300 && sAsmt.score <= 850);

// Revoke consent -> blocks regeneration
await api.revokeConsent(sConsent.id);
await assert.rejects(
  () => api.triggerAssessment(sApp.id),
  (err) => err instanceof ApiError && err.status === 403
);

// Reviewer inspects student dossier & records outcome
await api.login({ email: 'reviewer@credora.internal', password: 'Password123!' });
const analytics = await api.getPortfolioAnalyticsAdapted();
assert.ok(analytics.segmentBreakdown.student_applicants >= 5);
assert.ok(analytics.segmentBreakdown.gig_worker_applicants >= 6);
await api.createReview(sApp.id, {
  reviewer_id: 'UW-402',
  outcome: 'REVIEWED',
  notes: 'Student scholarship and enrolment evidence reviewed cleanly.',
});
await api.updateApplicationStatus(sApp.id, 'COMPLETED');
storageMod.clearMemoryDemoStateForTesting();
assert.equal((await api.getApplicationById(sApp.id)).status, 'COMPLETED');
console.log('PASS 4: Student intake, consent revocation, reviewer dossier, decision & segmented analytics');

// 5. Student Zod validation rejects negative amounts
const badStu = validationMod.StudentApplicationFormSchema.safeParse({
  fullName: 'A',
  phone: '123',
  city: '',
  institutionName: '',
  institutionType: 'UNIVERSITY',
  courseOrProgramme: '',
  fieldOfStudy: '',
  academicYearOrSemester: '',
  expectedGraduationMonthYear: '',
  enrolmentStatus: 'FULL_TIME',
  scholarshipStatus: 'NONE',
  scholarshipAmount: -100,
  scholarshipFrequency: 'NONE',
  scholarshipDurationMonths: null,
  stipendAmount: null,
  stipendFrequency: 'NONE',
  stipendDurationMonths: null,
  internshipStatus: 'NONE',
  internshipAmount: null,
  internshipFrequency: 'NONE',
  partTimeStatus: 'NONE',
  partTimeAmount: null,
  partTimeFrequency: 'NONE',
  familySupportAmount: null,
  familySupportFrequency: 'NONE',
  otherSupportAmount: null,
  otherSupportFrequency: 'NONE',
  educationExpensesMonthly: -50,
  livingExpensesMonthly: null,
  existingObligationsMonthly: null,
  liquidBufferAmount: null,
  requestedAmount: 100,
  purpose: 'x',
  thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
  hasPriorCreditAccounts: false,
  creditHistoryDurationMonths: 0,
  priorRepaymentExperience: 'NONE',
  consentEducation: false,
  consentFinancialSupport: false,
  consentEmploymentInternship: false,
  consentAlternativeEvidence: false,
});
assert.equal(badStu.success, false);
console.log('PASS 5: Student Zod validation rejects invalid/negative inputs');

// 6. M1 Regression: Expense coverage ignores non-AVAILABLE stale amounts & zero earned income stays neutral
const staleEvd = {
  ...baseEvd,
  scholarshipAvailability: 'UNAVAILABLE',
  scholarshipAmount: 240000, // stale amount MUST be ignored
  familySupportAvailability: 'AVAILABLE',
  familySupportAmount: 4000,
  familySupportFrequency: 'MONTHLY',
  internshipAvailability: 'NOT_APPLICABLE',
  internshipAmount: 50000, // stale amount MUST be ignored
  partTimeAvailability: 'PENDING_VERIFICATION',
  partTimeAmount: 30000, // pending amount MUST be ignored
  educationExpensesMonthly: 3000,
  livingExpensesMonthly: 5000,
  existingObligationsMonthly: 0,
};
const outStaleIgnored = engineMod.computeStudentDeterministicAssessment({
  studentProfile: baseStuProfile,
  evidence: staleEvd,
  thinFileDeclaration: null,
  hasActiveConsent: true,
});
const covStale = outStaleIgnored.factorEvaluations.find((f) => f.id === 'student_expense_coverage');
assert.equal(covStale.numericValue, 0.5, 'Only AVAILABLE ₹4,000 family support should count against ₹8,000 outflow');
const earnNeutral = outStaleIgnored.factorEvaluations.find((f) => f.id === 'student_earnings_continuity');
assert.equal(earnNeutral.contribution, 0, 'Zero/unavailable earned income must not be negative');
assert.equal(earnNeutral.evidenceStatus, 'NEUTRAL');

const noAvailResourcesEvd = {
  ...baseEvd,
  scholarshipAvailability: 'UNAVAILABLE',
  scholarshipAmount: 120000,
  familySupportAvailability: 'UNAVAILABLE',
  familySupportAmount: 10000,
  stipendAvailability: 'NOT_APPLICABLE',
  stipendAmount: 5000,
  internshipAvailability: 'NOT_APPLICABLE',
  internshipAmount: null,
  partTimeAvailability: 'UNAVAILABLE',
  partTimeAmount: 0,
  otherSupportAvailability: 'NOT_APPLICABLE',
  otherSupportAmount: null,
  educationExpensesMonthly: 4000,
  livingExpensesMonthly: 4000,
  existingObligationsMonthly: 1000,
};
const outNoAvail = engineMod.computeStudentDeterministicAssessment({
  studentProfile: baseStuProfile,
  evidence: noAvailResourcesEvd,
  thinFileDeclaration: null,
  hasActiveConsent: true,
});
const covUnavail = outNoAvail.factorEvaluations.find((f) => f.id === 'student_expense_coverage');
assert.equal(covUnavail.evidenceStatus, 'UNAVAILABLE', 'No AVAILABLE resources must be UNAVAILABLE, not negative');
assert.equal(covUnavail.contribution, 0);
console.log('PASS 6: Student expense coverage ignores stale non-AVAILABLE amounts & keeps missing evidence neutral');

// 7. M1 Regression: Fingerprints invalidate on meaningful changes & deduplicate on identical normalized inputs
const stuFpBase = assessmentSvcMod.buildStudentInputFingerprint({
  application: { id: 'APP-F1', applicant_profile_id: 'PROF-F1', requested_loan_amount: 25000, loan_purpose: 'Laptop', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-F1', applicant_segment: 'STUDENT', work_type: 'STUDENT' },
  studentProfile: baseStuProfile,
  studentEvidence: baseEvd,
  thinFileDeclaration: {
    id: 'TF-F1', applicantProfileId: 'PROF-F1', thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
    hasPriorCreditAccounts: false, creditHistoryDurationMonths: 0, priorRepaymentExperience: 'NONE',
    evidenceSource: 'SELF_DECLARED', availabilityStatus: 'AVAILABLE',
  },
  consentIds: ['CNS-2', 'CNS-1'],
  hasActiveConsent: true,
  modelVersion: 'demo-student-v1.0',
});
const stuFpSame = assessmentSvcMod.buildStudentInputFingerprint({
  application: { id: 'APP-F1', applicant_profile_id: 'PROF-F1', requested_loan_amount: '25000', loan_purpose: ' Laptop ', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-F1', applicant_segment: 'STUDENT', work_type: 'STUDENT' },
  studentProfile: { ...baseStuProfile },
  studentEvidence: { ...baseEvd },
  thinFileDeclaration: {
    id: 'TF-F1', applicantProfileId: 'PROF-F1', thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
    hasPriorCreditAccounts: false, creditHistoryDurationMonths: 0, priorRepaymentExperience: 'NONE',
    evidenceSource: 'SELF_DECLARED', availabilityStatus: 'AVAILABLE',
  },
  consentIds: ['CNS-1', 'CNS-2'],
  hasActiveConsent: true,
  modelVersion: 'demo-student-v1.0',
});
assert.equal(stuFpBase, stuFpSame, 'Equivalent normalized student inputs must share identical fingerprint');

const stuFpProfChanged = assessmentSvcMod.buildStudentInputFingerprint({
  application: { id: 'APP-F1', applicant_profile_id: 'PROF-F1', requested_loan_amount: 25000, loan_purpose: 'Laptop', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-F1', applicant_segment: 'STUDENT', work_type: 'STUDENT' },
  studentProfile: { ...baseStuProfile, enrolmentStatus: 'PART_TIME' },
  studentEvidence: baseEvd,
  thinFileDeclaration: {
    id: 'TF-F1', applicantProfileId: 'PROF-F1', thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
    hasPriorCreditAccounts: false, creditHistoryDurationMonths: 0, priorRepaymentExperience: 'NONE',
    evidenceSource: 'SELF_DECLARED', availabilityStatus: 'AVAILABLE',
  },
  consentIds: ['CNS-1', 'CNS-2'],
  hasActiveConsent: true,
  modelVersion: 'demo-student-v1.0',
});
assert.notEqual(stuFpBase, stuFpProfChanged, 'Student profile change must invalidate fingerprint');

const stuFpEvdChanged = assessmentSvcMod.buildStudentInputFingerprint({
  application: { id: 'APP-F1', applicant_profile_id: 'PROF-F1', requested_loan_amount: 25000, loan_purpose: 'Laptop', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-F1', applicant_segment: 'STUDENT', work_type: 'STUDENT' },
  studentProfile: baseStuProfile,
  studentEvidence: { ...baseEvd, familySupportAmount: 12000 },
  thinFileDeclaration: {
    id: 'TF-F1', applicantProfileId: 'PROF-F1', thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
    hasPriorCreditAccounts: false, creditHistoryDurationMonths: 0, priorRepaymentExperience: 'NONE',
    evidenceSource: 'SELF_DECLARED', availabilityStatus: 'AVAILABLE',
  },
  consentIds: ['CNS-1', 'CNS-2'],
  hasActiveConsent: true,
  modelVersion: 'demo-student-v1.0',
});
assert.notEqual(stuFpBase, stuFpEvdChanged, 'Student evidence change must invalidate fingerprint');

const stuFpDeclChanged = assessmentSvcMod.buildStudentInputFingerprint({
  application: { id: 'APP-F1', applicant_profile_id: 'PROF-F1', requested_loan_amount: 25000, loan_purpose: 'Laptop', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-F1', applicant_segment: 'STUDENT', work_type: 'STUDENT' },
  studentProfile: baseStuProfile,
  studentEvidence: baseEvd,
  thinFileDeclaration: {
    id: 'TF-F1', applicantProfileId: 'PROF-F1', thinFileStatus: 'LIMITED_CREDIT_HISTORY',
    hasPriorCreditAccounts: true, creditHistoryDurationMonths: 6, priorRepaymentExperience: 'ON_TIME',
    evidenceSource: 'SELF_DECLARED', availabilityStatus: 'AVAILABLE',
  },
  consentIds: ['CNS-1', 'CNS-2'],
  hasActiveConsent: true,
  modelVersion: 'demo-student-v1.0',
});
assert.notEqual(stuFpBase, stuFpDeclChanged, 'ThinFileDeclaration change must invalidate fingerprint');

// Gig-worker fingerprint checks
const gigTelBase = {
  id: 'TEL-1', observedDays: 90, activeDays: 60, workFrequencyPerWeek: 5,
  platforms: ['Swiggy'], activeSignalGroups: ['PLATFORM'],
  observedPeriodStart: '2026-06-01', observedPeriodEnd: '2026-08-30',
  weeklyPayouts: [{ cycleIndex: 1, payoutTimestamp: '2026-06-08T00:00:00Z', netAmount: 6000, grossAmount: 6900, activeDays: 5, platformName: 'Swiggy' }],
  dailyActivity: [{ date: '2026-06-01', hoursWorked: 8, isActive: true, netEarnings: 1200, grossEarnings: 1380, platformFee: 180 }],
};
const gigFpBase = assessmentSvcMod.buildGigInputFingerprint({
  application: { id: 'APP-G1', applicant_profile_id: 'PROF-G1', requested_loan_amount: 30000, loan_purpose: 'Bike', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-G1', applicant_segment: 'GIG_WORKER', work_type: 'GIG_WORKER', experience_months: 18, declared_monthly_income: 28000 },
  tenureMonths: 18,
  signal: { id: 'SIG-1', source: 'PLATFORM', average_income: 28000, existing_obligation: 4000 },
  telemetry: gigTelBase,
  consentIds: ['CNS-G1'],
  hasActiveConsent: true,
  modelVersion: 'demo-v1.0',
});
const gigFpAppChanged = assessmentSvcMod.buildGigInputFingerprint({
  application: { id: 'APP-G1', applicant_profile_id: 'PROF-G1', requested_loan_amount: 50000, loan_purpose: 'Bike', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-G1', applicant_segment: 'GIG_WORKER', work_type: 'GIG_WORKER', experience_months: 18, declared_monthly_income: 28000 },
  tenureMonths: 18,
  signal: { id: 'SIG-1', source: 'PLATFORM', average_income: 28000, existing_obligation: 4000 },
  telemetry: gigTelBase,
  consentIds: ['CNS-G1'],
  hasActiveConsent: true,
  modelVersion: 'demo-v1.0',
});
const gigFpTelChanged = assessmentSvcMod.buildGigInputFingerprint({
  application: { id: 'APP-G1', applicant_profile_id: 'PROF-G1', requested_loan_amount: 30000, loan_purpose: 'Bike', preferred_repayment_period: 12, status: 'SUBMITTED' },
  profile: { id: 'PROF-G1', applicant_segment: 'GIG_WORKER', work_type: 'GIG_WORKER', experience_months: 18, declared_monthly_income: 28000 },
  tenureMonths: 18,
  signal: { id: 'SIG-1', source: 'PLATFORM', average_income: 28000, existing_obligation: 4000 },
  telemetry: { ...gigTelBase, weeklyPayouts: [{ ...gigTelBase.weeklyPayouts[0], netAmount: 4200 }] },
  consentIds: ['CNS-G1'],
  hasActiveConsent: true,
  modelVersion: 'demo-v1.0',
});
assert.notEqual(gigFpBase, gigFpAppChanged, 'Gig application change must invalidate fingerprint');
assert.notEqual(gigFpBase, gigFpTelChanged, 'Gig telemetry value change must invalidate fingerprint');
console.log('PASS 7: Deterministic student & gig fingerprints invalidate on input edits and deduplicate identically');

// 8. M1 Regression: Adapters never fabricate gig platform, income, rating, Aadhaar, or PAN verification
const adaptedStu = adaptersMod.adaptAssessment({
  id: 'EVA-STU-T',
  application_id: 'APP-9501',
  model_version_id: 'MV-240',
  credit_score: 740,
  risk_level: 'LOWER',
  confidence: 0.85,
  explanation: { applicant_segment: 'STUDENT', thin_file_status: 'NO_TRADITIONAL_CREDIT_HISTORY' },
  assessed_at: '2026-09-20T00:00:00Z',
  created_at: '2026-09-20T00:00:00Z',
});
assert.deepEqual(adaptedStu.volatilityProfile.gigPlatformEarnings, []);
assert.equal(adaptedStu.volatilityProfile.averageWeeklyInflow, 0);
assert.equal(adaptedStu.volatilityProfile.repaymentHistoryRate, 0);
assert.equal(adaptedStu.volatilityProfile.existingObligationsMonthly, 0);

const adaptedProf = adaptersMod.adaptBorrowerProfile({
  id: 'PROF-T',
  user_id: 'USR-T',
  applicant_segment: 'STUDENT',
  full_name: 'Test Student',
  created_at: '2026-09-20T00:00:00Z',
  updated_at: '2026-09-20T00:00:00Z',
});
assert.equal(adaptedProf.verifiedAadhaar, false, 'Must never fabricate verifiedAadhaar=true');
assert.equal(adaptedProf.verifiedPAN, false, 'Must never fabricate verifiedPAN=true');
assert.equal(adaptedProf.connectedAccountsCount, 0);
console.log('PASS 8: Adapters never fabricate platform earnings, income, rating, Aadhaar, or PAN verification');

// 9. M2 Regression: Dynamic student profile edit persists & recalculation invalidates stale assessment
await api.login({ email: 'ananya.iyer@example.com', password: 'Password123!' });
const origAnanyaProf = await api.getStudentProfile('PROF-9501');
assert.ok(origAnanyaProf, 'Ananya student profile must exist');
const updatedAnanyaProf = await api.upsertStudentProfile({
  ...origAnanyaProf,
  enrolmentStatus: 'PART_TIME',
});
assert.equal(updatedAnanyaProf.enrolmentStatus, 'PART_TIME');
storageMod.clearMemoryDemoStateForTesting();
const reloadedAnanyaProf = await api.getStudentProfile('PROF-9501');
assert.equal(reloadedAnanyaProf.enrolmentStatus, 'PART_TIME', 'Student profile edit must persist after reload');

// Ensure re-triggering assessment computes a new assessment rather than returning stale cached score
const recalcAnanya = await api.triggerAssessment('APP-9501');
assert.equal(recalcAnanya.applicantSegment, 'STUDENT');
assert.ok(recalcAnanya.score !== null && recalcAnanya.score >= 300 && recalcAnanya.score <= 850);
// Restore original enrolment status
await api.upsertStudentProfile(origAnanyaProf);
console.log('PASS 9: Dynamic student profile editing persists & invalidates stale assessment');

// 10. M3 Regression: Fairness cohort keys return distinct datasets & unknown key returns empty
const fairGig = await api.runFairnessAudit('MV-240', { subgroup_field: 'gig_sectors' });
const fairGeo = await api.runFairnessAudit('MV-240', { subgroup_field: 'geography' });
const fairInc = await api.runFairnessAudit('MV-240', { subgroup_field: 'inclusion' });
const fairUnknown = await api.runFairnessAudit('MV-240', { subgroup_field: 'gig_work_type' });
assert.ok(Object.keys(fairGig.subgroups).includes('Delivery'));
assert.ok(Object.keys(fairGeo.subgroups).some((k) => k.includes('Tier 1')));
assert.ok(Object.keys(fairInc.subgroups).some((k) => k.includes('New-to-Credit')));
assert.notDeepEqual(Object.keys(fairGig.subgroups), Object.keys(fairGeo.subgroups));
assert.notDeepEqual(Object.keys(fairGeo.subgroups), Object.keys(fairInc.subgroups));
assert.equal(fairUnknown.sample_count, 0, 'Unknown subgroup key must not silently fall back to gig_sectors');
assert.deepEqual(fairUnknown.subgroups, {});
assert.equal(fairUnknown.demographic_parity_ratio, null);
console.log('PASS 10: Fairness cohort keys return distinct datasets & unknown key fails explicitly');

// 11. M3 Regression: Reset Demo Data restores both student & gig records cleanly and persists across reload
await api.login({ email: 'reviewer@credora.internal', password: 'Password123!' });
const beforeResetApps = await api.getApplications();
const tempApp = await api.createApplication({
  applicant_profile_id: 'PROF-9501',
  requested_loan_amount: 18000,
  loan_purpose: 'Temporary Reset Test',
  preferred_repayment_period: 6,
});
assert.equal((await api.getApplications()).length, beforeResetApps.length + 1);
const resetRes = await api.resetDemoData('UW-402');
assert.equal(resetRes.reset, true);
storageMod.clearMemoryDemoStateForTesting();
const afterResetApps = await api.getApplications();
assert.ok(!afterResetApps.some((a) => a.id === tempApp.id), 'Temporary app must be removed after reset');
assert.ok(afterResetApps.some((a) => a.id === 'APP-9501'), 'Student seed app must survive reset');
assert.ok(afterResetApps.some((a) => a.id === 'APP-8012'), 'Gig worker seed app must survive reset');
console.log('PASS 11: Reset Demo Data restores canonical student + gig state and persists across reload');

// 12. M4 Regression: Operational alert Acknowledge vs Resolve semantics & persistence
await api.login({ email: 'reviewer@credora.internal', password: 'Password123!' });
const openAlerts = await api.getOperationalAlerts({ status: 'OPEN' });
assert.ok(openAlerts.length > 0, 'Expected at least one seeded OPEN operational alert');
const targetAlert = openAlerts[0];
const acked = await api.acknowledgeOperationalAlert(targetAlert.id);
assert.equal(acked.status, 'ACKNOWLEDGED', 'Acknowledge must set status to ACKNOWLEDGED');
const resolved = await api.resolveOperationalAlert(targetAlert.id);
assert.equal(resolved.status, 'RESOLVED', 'Resolve must set status to RESOLVED, not ACKNOWLEDGED');
assert.ok(resolved.resolvedAt, 'Resolve must set resolvedAt timestamp');
storageMod.clearMemoryDemoStateForTesting();
const reloadedAlert = await api.getOperationalAlert(targetAlert.id);
assert.equal(reloadedAlert.status, 'RESOLVED', 'RESOLVED status must persist across reload');
const resolvedAgain = await api.resolveOperationalAlert(targetAlert.id);
assert.equal(resolvedAgain.status, 'RESOLVED', 'Repeated resolve must be idempotent');
console.log('PASS 12: Operational alert ACKNOWLEDGE vs RESOLVE semantics persist cleanly');

// 13. M4 Regression: Explicit signup segment persistence for both STUDENT and GIG_WORKER
const stuReg = await api.register({
  name: 'Kavya Nair',
  email: 'kavya.student@example.com',
  password: 'Password123!',
  applicantSegment: 'STUDENT',
});
const stuRegProf = await api.getApplicantByUserId(stuReg.id);
assert.equal(stuRegProf.applicant_segment, 'STUDENT', 'Student signup must persist STUDENT segment');
assert.equal(stuRegProf.work_type, 'STUDENT');

const gigReg = await api.register({
  name: 'Dev Patel',
  email: 'dev.gig@example.com',
  password: 'Password123!',
  applicantSegment: 'GIG_WORKER',
});
const gigRegProf = await api.getApplicantByUserId(gigReg.id);
assert.equal(gigRegProf.applicant_segment, 'GIG_WORKER', 'Gig signup must persist GIG_WORKER segment');
console.log('PASS 13: Signup segment selection persists for both STUDENT and GIG_WORKER');

// 14. M4 Regression: Reset preserves auth token/session, theme, and unrelated storage sentinel
storeMap.set('credora_auth_token', 'tok-keep-me');
storeMap.set('credora_auth_session', JSON.stringify({ id: 'UW-402', role: 'REVIEWER' }));
storeMap.set('credora-theme', 'light');
storeMap.set('unrelated_app_sentinel', 'do-not-delete');

await api.resetDemoData('UW-402');
storageMod.clearMemoryDemoStateForTesting();
assert.equal(storeMap.get('credora_auth_token'), 'tok-keep-me', 'Auth token must survive reset');
assert.equal(storeMap.get('credora_auth_session'), JSON.stringify({ id: 'UW-402', role: 'REVIEWER' }), 'Auth session must survive reset');
assert.equal(storeMap.get('credora-theme'), 'light', 'Theme setting must survive reset');
assert.equal(storeMap.get('unrelated_app_sentinel'), 'do-not-delete', 'Unrelated localStorage key must survive reset');
const postResetApps = await api.getApplications();
assert.ok(postResetApps.some((a) => a.id === 'APP-9501'), 'Student seed intact after reset');
assert.ok(postResetApps.some((a) => a.id === 'APP-8012'), 'Gig seed intact after reset');
await assert.rejects(() => api.getApplicantByUserId(stuReg.id), 'New signup user must be cleared by reset');
console.log('PASS 14: Reset preserves auth/theme/unrelated storage while restoring canonical dual-segment state');

// 15. All 11 seeded applicant profiles: complete hydration, linkage & intended outcomes
await api.resetDemoData('UW-402');
storageMod.clearMemoryDemoStateForTesting();
const seedState = storageMod.readDemoState();
const seededUsers = seedState.users.filter((u) => u.role === 'APPLICANT');
assert.equal(seededUsers.length, 11, 'Expected all 11 seeded applicant users (4 STUDENT + 7 GIG_WORKER)');

const studentUsers = seededUsers.filter((u) => u.applicantSegment === 'STUDENT');
const gigUsers = seededUsers.filter((u) => u.applicantSegment === 'GIG_WORKER');
assert.equal(studentUsers.length, 4, 'Expected 4 seeded STUDENT applicants');
assert.equal(gigUsers.length, 7, 'Expected 7 seeded GIG_WORKER applicants');

for (const u of studentUsers) {
  await api.login({ email: u.email, password: 'Password123!' });
  const prof = await api.getApplicantByUserId(u.id);
  const stuProf = await api.getStudentProfile(prof.id);
  const evd = await api.getLatestStudentEvidenceByProfile(prof.id);
  const decl = await api.getLatestThinFileDeclarationByProfile(prof.id);
  const apps = await api.getApplications({ applicant_profile_id: prof.id });
  assert.ok(apps.length >= 1, `${u.name} must have a seeded application`);
  const consents = await api.getActiveConsentsByApplication(apps[0].id);
  assert.ok(consents.length >= 1, `${u.name} must have active consent`);
  const hyd = hydrationMod.buildStudentFormFromProfileData({
    userName: u.name,
    profile: prof,
    studentProfile: stuProf,
    evidence: evd,
    thinFileDeclaration: decl,
    latestApplication: apps[0],
    consents,
  });
  assert.equal(hyd.form.fullName, u.name);
  assert.equal(hyd.form.phone, prof.phone_number);
  assert.ok(hyd.form.institutionName.length > 0, `${u.name} must hydrate institutionName`);

  const assess = await api.getLatestAssessmentByApplication(apps[0].id);
  if (u.name === 'Kabir Singh') {
    assert.equal(hyd.isInsufficientPersona, true, 'Kabir must be flagged as insufficient persona');
    assert.equal(assess.risk_level, 'INSUFFICIENT', 'Kabir must remain INSUFFICIENT');
  } else {
    assert.equal(hyd.hydratedFromEvidence, true, `${u.name} must hydrate declared evidence`);
    assert.ok(assess.credit_score !== null, `${u.name} must have a scored assessment`);
    assert.notEqual(assess.risk_level, 'INSUFFICIENT', `${u.name} must not be INSUFFICIENT`);
    if (u.name === 'Meera Nair') {
      assert.equal(hyd.form.partTimeAmount, null);
      assert.equal(hyd.form.internshipAmount, null);
      assert.equal(hyd.form.familySupportAmount, 15000, 'Meera family support must hydrate');
    }
  }
}

for (const u of gigUsers) {
  await api.login({ email: u.email, password: 'Password123!' });
  const prof = await api.getApplicantByUserId(u.id);
  const sig = await api.getLatestFinancialSignalByProfile(prof.id);
  const apps = await api.getApplications({ applicant_profile_id: prof.id });
  assert.ok(apps.length >= 1, `${u.name} must have a seeded application`);
  assert.ok(sig, `${u.name} must have a linked financial signal`);
  assert.ok(sig.telemetry_series, `${u.name} must have telemetry_series`);
  const hyd = hydrationMod.buildGigWorkerFormFromProfileData({
    userName: u.name,
    profile: prof,
    latestSignal: sig,
    latestApplication: apps[0],
    consents: await api.getActiveConsentsByApplication(apps[0].id),
  });
  assert.equal(hyd.form.fullName, u.name);
  assert.equal(hyd.form.phone, prof.phone_number, `${u.name} must NOT inherit Arjun's phone`);
  assert.ok(hyd.form.averageMonthlyIncome > 0, `${u.name} must hydrate averageMonthlyIncome`);
  if (u.name === 'Lakshmi Narayan') {
    assert.equal(sig.telemetry_series.observed_days, 14, 'Lakshmi must keep sparse 14-day window');
    const assess = await api.getLatestAssessmentByApplication(apps[0].id);
    assert.equal(assess.risk_level, 'INSUFFICIENT', 'Lakshmi must remain INSUFFICIENT');
  } else {
    assert.ok(sig.telemetry_series.observed_days >= 30, `${u.name} must have >= 30 observed days`);
    assert.ok(sig.telemetry_series.weekly_payouts.length >= 4, `${u.name} must have >= 4 weekly payouts`);
  }
}
console.log('PASS 15: All 11 seeded applicant profiles hydrate accurately and preserve intended outcomes');

// 16. Repeated evidence/signal submission upserts without duplicates & hydrated Ananya scores cleanly
await api.login({ email: 'ananya.iyer@example.com', password: 'Password123!' });
const ananyaProf = await api.getApplicantByUserId('USR-9501');
const ananyaHyd = hydrationMod.buildStudentFormFromProfileData({
  userName: 'Ananya Iyer',
  profile: ananyaProf,
  studentProfile: await api.getStudentProfile(ananyaProf.id),
  evidence: await api.getLatestStudentEvidenceByProfile(ananyaProf.id),
  thinFileDeclaration: await api.getLatestThinFileDeclarationByProfile(ananyaProf.id),
  latestApplication: (await api.getApplications({ applicant_profile_id: ananyaProf.id }))[0],
  consents: await api.getActiveConsentsByApplication('APP-9501'),
});
const freshAnanyaApp = await api.createApplication({
  applicant_profile_id: ananyaProf.id,
  requested_loan_amount: ananyaHyd.form.requestedAmount,
  loan_purpose: 'Hydrated Student Re-submission Test',
  preferred_repayment_period: 12,
});
await api.createConsent({
  application_id: freshAnanyaApp.id,
  applicant_profile_id: ananyaProf.id,
  data_source: 'EDUCATION',
  purpose: 'Student enrolment test',
  granted: true,
});
await api.createConsent({
  application_id: freshAnanyaApp.id,
  applicant_profile_id: ananyaProf.id,
  data_source: 'FINANCIAL_SUPPORT',
  purpose: 'Student support test',
  granted: true,
});
const evdPayload = {
  applicationId: freshAnanyaApp.id,
  applicantProfileId: ananyaProf.id,
  scholarshipAmount: ananyaHyd.form.scholarshipAmount,
  scholarshipFrequency: ananyaHyd.form.scholarshipFrequency,
  scholarshipDurationMonths: ananyaHyd.form.scholarshipDurationMonths,
  scholarshipSource: ananyaHyd.form.scholarshipSource || null,
  scholarshipProvenance: 'SYNTHETIC_DEMO',
  scholarshipAvailability: 'AVAILABLE',
  stipendAmount: ananyaHyd.form.stipendAmount,
  stipendFrequency: ananyaHyd.form.stipendFrequency,
  stipendDurationMonths: ananyaHyd.form.stipendDurationMonths,
  stipendSource: ananyaHyd.form.stipendSource || null,
  stipendProvenance: 'SYNTHETIC_DEMO',
  stipendAvailability: 'AVAILABLE',
  partTimeAmount: null,
  partTimeFrequency: 'NONE',
  partTimeSource: null,
  partTimeProvenance: 'SELF_DECLARED',
  partTimeAvailability: 'NOT_APPLICABLE',
  internshipAmount: null,
  internshipFrequency: 'NONE',
  internshipSource: null,
  internshipProvenance: 'SELF_DECLARED',
  internshipAvailability: 'NOT_APPLICABLE',
  familySupportAmount: ananyaHyd.form.familySupportAmount,
  familySupportFrequency: ananyaHyd.form.familySupportFrequency,
  familySupportProvenance: 'SYNTHETIC_DEMO',
  familySupportAvailability: 'AVAILABLE',
  otherSupportAmount: null,
  otherSupportFrequency: 'NONE',
  otherSupportCategory: null,
  otherSupportProvenance: 'SELF_DECLARED',
  otherSupportAvailability: 'NOT_APPLICABLE',
  educationExpensesMonthly: ananyaHyd.form.educationExpensesMonthly,
  livingExpensesMonthly: ananyaHyd.form.livingExpensesMonthly,
  existingObligationsMonthly: ananyaHyd.form.existingObligationsMonthly,
  liquidBufferAmount: ananyaHyd.form.liquidBufferAmount,
  transactionEvidenceStatus: 'AVAILABLE',
};
const evd1 = await api.recordStudentEvidence(evdPayload);
const evd2 = await api.recordStudentEvidence({ ...evdPayload, familySupportAmount: 9000 });
assert.equal(evd1.id, evd2.id, 'Repeated student evidence record on same app must upsert, not duplicate');
const evdRowsForFresh = storageMod.readDemoState().studentEvidenceRecords.filter((r) => r.applicationId === freshAnanyaApp.id);
assert.equal(evdRowsForFresh.length, 1, 'Exactly one student evidence record per applicationId');
await api.saveThinFileDeclaration({
  applicationId: freshAnanyaApp.id,
  applicantProfileId: ananyaProf.id,
  thinFileStatus: ananyaHyd.form.thinFileStatus,
  hasPriorCreditAccounts: ananyaHyd.form.hasPriorCreditAccounts,
  creditHistoryDurationMonths: ananyaHyd.form.creditHistoryDurationMonths,
  priorRepaymentExperience: ananyaHyd.form.priorRepaymentExperience,
  evidenceSource: 'SYNTHETIC_DEMO',
  availabilityStatus: 'AVAILABLE',
});
const freshAnanyaAssess = await api.triggerAssessment(freshAnanyaApp.id);
assert.ok(freshAnanyaAssess.credit_score !== null, 'Hydrated Ananya fresh app MUST produce a score, not UNRATED');
assert.notEqual(freshAnanyaAssess.risk_level, 'INSUFFICIENT', 'Hydrated Ananya fresh app must not be INSUFFICIENT');
assert.ok((freshAnanyaAssess.explanation?.evidence_coverage_pct ?? 0) >= 60, 'Hydrated Ananya coverage must exceed 17%');
console.log('PASS 16: Student evidence upsert deduplicates & hydrated Ananya fresh application scores cleanly');

fs.rmSync(outDir, { recursive: true, force: true });
