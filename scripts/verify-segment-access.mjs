import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const repoRoot = process.cwd();
const outDir = path.join(os.tmpdir(), 'credora-verify-segment-access');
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
    const repoPkg = path.join(repoRoot, 'node_modules', request);
    if (fs.existsSync(repoPkg)) {
      request = repoPkg;
    }
  }
  return origResolve.call(this, request, parent, ...rest);
};

// Mock browser localStorage in Node
const storeMap = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
  setItem: (k, v) => storeMap.set(k, String(v)),
  removeItem: (k) => storeMap.delete(k),
  clear: () => storeMap.clear(),
  key: (i) => Array.from(storeMap.keys())[i] ?? null,
  get length() {
    return storeMap.size;
  },
};

const accessMod = require(path.join(outDir, 'lib/auth/accessControl.js'));
const { CredoraDemoClient } = require(path.join(outDir, 'lib/demo/demoClient.js'));
const storageMod = require(path.join(outDir, 'lib/demo/storage.js'));
const hydrationMod = require(path.join(outDir, 'lib/demo/hydration.js'));

const api = new CredoraDemoClient();
storageMod.resetDemoState();

// 1. Segment resolution unit checks (valid, conflict, invalid, missing)
assert.deepEqual(
  accessMod.resolveSegmentFromProfile({ applicant_segment: 'STUDENT', work_type: 'STUDENT' }),
  { segment: 'STUDENT', status: 'RESOLVED' }
);
assert.deepEqual(
  accessMod.resolveSegmentFromProfile({ applicant_segment: 'GIG_WORKER', work_type: 'FREELANCER' }),
  { segment: 'GIG_WORKER', status: 'RESOLVED' }
);
assert.equal(
  accessMod.resolveSegmentFromProfile({ applicant_segment: 'STUDENT', work_type: 'GIG_WORKER' }).status,
  'CONFLICT'
);
assert.equal(
  accessMod.resolveSegmentFromProfile({ applicant_segment: 'GIG_WORKER', work_type: 'STUDENT' }).status,
  'CONFLICT'
);
assert.equal(
  accessMod.resolveSegmentFromProfile({ applicant_segment: 'GIG_WORKER', work_type: 'GIG_WORKER' }, true).status,
  'CONFLICT'
);
assert.equal(
  accessMod.resolveSegmentFromProfile({ applicant_segment: 'CORPORATE', work_type: 'OTHER' }).status,
  'INVALID'
);
assert.equal(accessMod.resolveSegmentFromProfile(null, false).status, 'MISSING');
console.log('PASS 1: resolveSegmentFromProfile handles valid, conflict, invalid & missing cases');

// 2. Route access matrix checks
const unauthCtx = accessMod.getAuthenticatedAccessContext({ user: null });
assert.equal(accessMod.evaluateRouteAccess('/', unauthCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/login', unauthCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/user/dashboard', unauthCtx).allowed, false);
assert.ok(accessMod.evaluateRouteAccess('/user/dashboard', unauthCtx).redirectTo.startsWith('/login?role=applicant'));
assert.equal(accessMod.evaluateRouteAccess('/admin/dashboard', unauthCtx).allowed, false);
assert.ok(accessMod.evaluateRouteAccess('/admin/dashboard', unauthCtx).redirectTo.startsWith('/login?role=reviewer'));

const stuCtx = accessMod.getAuthenticatedAccessContext({
  user: { id: 'USR-9501', role: 'APPLICANT' },
  profile: { id: 'PROF-9501', applicant_segment: 'STUDENT', work_type: 'STUDENT' },
  hasStudentProfile: true,
});
assert.equal(stuCtx.canAccessStudentFeatures, true);
assert.equal(stuCtx.canAccessGigWorkerFeatures, false);
assert.equal(stuCtx.canAccessAdminPortal, false);
assert.equal(accessMod.evaluateRouteAccess('/user/dashboard', stuCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/user/student/intake', stuCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/user/gig/telemetry', stuCtx).allowed, false);
assert.equal(accessMod.evaluateRouteAccess('/admin/dashboard', stuCtx).allowed, false);

const gigCtx = accessMod.getAuthenticatedAccessContext({
  user: { id: 'USR-8910', role: 'APPLICANT' },
  profile: { id: 'PROF-8910', applicant_segment: 'GIG_WORKER', work_type: 'GIG_WORKER' },
  hasStudentProfile: false,
});
assert.equal(gigCtx.canAccessGigWorkerFeatures, true);
assert.equal(gigCtx.canAccessStudentFeatures, false);
assert.equal(gigCtx.canAccessAdminPortal, false);
assert.equal(accessMod.evaluateRouteAccess('/user/dashboard', gigCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/user/gig/telemetry', gigCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/user/student/intake', gigCtx).allowed, false);
assert.equal(accessMod.evaluateRouteAccess('/admin/applications', gigCtx).allowed, false);

const revCtx = accessMod.getAuthenticatedAccessContext({
  user: { id: 'UW-402', role: 'REVIEWER' },
});
assert.equal(revCtx.canAccessAdminPortal, true);
assert.equal(revCtx.canAccessStudentFeatures, true);
assert.equal(revCtx.canAccessGigWorkerFeatures, true);
assert.equal(revCtx.canAccessApplicantPortal, false);
assert.equal(accessMod.evaluateRouteAccess('/admin/dashboard', revCtx).allowed, true);
assert.equal(accessMod.evaluateRouteAccess('/user/dashboard', revCtx).allowed, false);
console.log('PASS 2: Route access matrix enforces role and segment boundaries');

// 3. All 11 seeded applicant accounts + Priya Sharma reviewer
const seedState = storageMod.readDemoState();
const applicants = seedState.users.filter((u) => u.role === 'APPLICANT');
assert.equal(applicants.length, 11);

for (const u of applicants) {
  await api.login({ email: u.email, password: 'Password123!' });
  const prof = await api.getApplicantByUserId(u.id);
  const stuProf = await api.getStudentProfile(prof.id).catch(() => null);
  const ctx = accessMod.getAuthenticatedAccessContext({
    user: { id: u.id, role: u.role },
    profile: prof,
    hasStudentProfile: Boolean(stuProf),
  });
  assert.equal(ctx.segmentStatus, 'RESOLVED', `${u.name} must resolve cleanly`);
  assert.equal(ctx.applicantSegment, u.applicantSegment, `${u.name} must match expected segment`);
  const labels = accessMod.getSegmentNavigationLabels(ctx.applicantSegment);
  if (u.applicantSegment === 'STUDENT') {
    assert.equal(labels.workspaceTitle, 'Student Workspace');
    await assert.rejects(
      () => api.recordFinancialSignals('APP-9501', { applicant_profile_id: prof.id, source: 'PLATFORM' }),
      /Cross-segment action blocked/
    );
  } else {
    assert.equal(labels.workspaceTitle, 'Gig Worker Workspace');
    await assert.rejects(
      () =>
        api.upsertStudentProfile({
          applicantProfileId: prof.id,
          institutionName: 'Blocked',
          institutionType: 'UNIVERSITY',
          courseOrProgramme: 'Blocked',
          fieldOfStudy: 'Blocked',
          academicYearOrSemester: '1',
          expectedGraduationMonthYear: '2027',
          enrolmentStatus: 'FULL_TIME',
          scholarshipStatus: 'NONE',
          internshipStatus: 'NONE',
          partTimeStatus: 'NONE',
          city: 'Test',
        }),
      /Cross-segment action blocked/
    );
  }
  api.logout();
}
console.log('PASS 3: All 11 seeded applicants resolve cleanly & block cross-segment mutations');

// 4. Account switching clears stale segment state & sample end-to-end workflow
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
const newStuApp = await api.createApplication({
  applicant_profile_id: ananyaProf.id,
  requested_loan_amount: ananyaHyd.form.requestedAmount,
  loan_purpose: 'Access-Control Sample Student Workflow',
  preferred_repayment_period: 12,
});
await api.createConsent({
  application_id: newStuApp.id,
  applicant_profile_id: ananyaProf.id,
  data_source: 'EDUCATION',
  purpose: 'Student enrolment verification',
  granted: true,
});
await api.createConsent({
  application_id: newStuApp.id,
  applicant_profile_id: ananyaProf.id,
  data_source: 'FINANCIAL_SUPPORT',
  purpose: 'Student support verification',
  granted: true,
});
await api.recordStudentEvidence({
  applicationId: newStuApp.id,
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
});
await api.saveThinFileDeclaration({
  applicationId: newStuApp.id,
  applicantProfileId: ananyaProf.id,
  thinFileStatus: ananyaHyd.form.thinFileStatus,
  hasPriorCreditAccounts: ananyaHyd.form.hasPriorCreditAccounts,
  creditHistoryDurationMonths: ananyaHyd.form.creditHistoryDurationMonths,
  priorRepaymentExperience: ananyaHyd.form.priorRepaymentExperience,
  evidenceSource: 'SYNTHETIC_DEMO',
  availabilityStatus: 'AVAILABLE',
});
const stuAssess = await api.triggerAssessment(newStuApp.id);
assert.ok(stuAssess.credit_score !== null);
assert.notEqual(stuAssess.risk_level, 'INSUFFICIENT');

// Switch to reviewer Priya Sharma -> must see BOTH student and gig worker applications
api.logout();
await api.login({ email: 'reviewer@credora.internal', password: 'Password123!' });
const allApps = await api.getApplications();
assert.ok(allApps.some((a) => a.id === newStuApp.id), 'Reviewer must see new STUDENT app');
assert.ok(allApps.some((a) => a.id === 'APP-8012'), 'Reviewer must see GIG_WORKER app');
console.log('PASS 4: Sample student workflow scores cleanly & reviewer sees both segments');

fs.rmSync(outDir, { recursive: true, force: true });
