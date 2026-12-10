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
const selectorsMod = require(path.join(outDir, 'lib/demo/selectors.js'));
const engineMod = require(path.join(outDir, 'lib/demo/scoringEngine.js'));
const validationMod = require(path.join(outDir, 'lib/validation/index.js'));
const typesMod = require(path.join(outDir, 'lib/demo/types.js'));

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
const reg = await api.register({ name: 'Siddharth Rao', email: 'siddharth.rao@example.com', password: 'Password123!' });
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

fs.rmSync(outDir, { recursive: true, force: true });
