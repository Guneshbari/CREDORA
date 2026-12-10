import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const repoRoot = process.cwd();
const outDir = path.join(os.tmpdir(), 'credora-verify-reviewer');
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
const { normalizeUserRole } = require(path.join(outDir, 'types/index.js'));
const storageMod = require(path.join(outDir, 'lib/demo/storage.js'));

await api.login({ email: 'arjun.verma@example.com', password: 'Password123!' });
const arjunProf = await api.getApplicantByUserId('USR-8910');
const newApp = await api.createApplication({
  applicant_profile_id: arjunProf.id,
  requested_loan_amount: 28000,
  loan_purpose: 'EV Battery Swap Subscription',
  preferred_repayment_period: 12,
});
await api.createConsent({
  application_id: newApp.id,
  applicant_profile_id: arjunProf.id,
  data_source: 'PLATFORM',
  purpose: 'Reviewer queue integration test',
  granted: true,
});
await api.recordFinancialSignals(newApp.id, {
  source: 'PLATFORM',
  average_income: 52000,
  income_volatility: 0.24,
  payment_regularity: 0.96,
  existing_obligation: 8000,
  signal_metadata: { primary_platform: 'Swiggy', typical_recovery_days: 10 },
});
await api.triggerAssessment(newApp.id);
api.logout();

const revLogin = await api.login({ email: 'reviewer@credora.internal', password: 'Password123!' });
assert.equal(revLogin.role, 'REVIEWER');
assert.notEqual(normalizeUserRole('APPLICANT'), 'REVIEWER');
console.log('PASS 1: Seeded reviewer login & role separation');

const queue = await api.getApplications();
const foundInQueue = queue.find((a) => a.id === newApp.id);
assert.ok(foundInQueue);
assert.equal((await api.getApplicantProfile(foundInQueue.applicant_profile_id)).full_name, 'Arjun Verma');
assert.equal((await api.getActiveConsentsByApplication(newApp.id)).length, 1);
assert.equal((await api.getFinancialSignals(newApp.id)).length, 1);
assert.equal((await api.getAssessmentsByApplication(newApp.id)).length, 1);
console.log('PASS 2: Reviewer queue & full applicant dossier inspection');

await api.createReview(newApp.id, {
  reviewer_id: revLogin.user_id,
  outcome: 'REVIEWED',
  notes: 'Verified 90-day Swiggy telemetry and active DPDP consent. Approved for demo completion.',
});
await api.updateApplicationStatus(newApp.id, 'COMPLETED', 'Finalized by reviewer');

await assert.rejects(
  () => api.updateApplicationStatus(newApp.id, 'SUBMITTED'),
  (err) => err instanceof ApiError && err.status === 400
);

storageMod.clearMemoryDemoStateForTesting();
api.logout();
await api.login({ email: 'arjun.verma@example.com', password: 'Password123!' });
assert.equal((await api.getApplicationById(newApp.id)).status, 'COMPLETED');
assert.equal((await api.getReviewsByApplication(newApp.id))[0].outcome, 'REVIEWED');
console.log('PASS 3: Reviewer decision persists & reflects in applicant view');

const auditLogs = await api.getAuditLogsAdapted({ application_id: newApp.id });
assert.ok(auditLogs.some((l) => l.action === 'REVIEW_DECISION_RECORDED'));
assert.ok(auditLogs.some((l) => l.action === 'APPLICATION_STATUS_CHANGED'));

const analytics = await api.getPortfolioAnalyticsAdapted();
assert.equal(analytics.totalEvaluated, 15);
assert.ok(analytics.scoreDistribution.length === 5);
assert.ok(analytics.sectorRisk.length > 0);
console.log('PASS 4: Audit logs & dynamic portfolio analytics derived from store');

await api.activateModelVersion('MV-100');
storageMod.clearMemoryDemoStateForTesting();
assert.equal((await api.getModelVersions()).find((m) => m.id === 'MV-100').is_active, true);
assert.ok(Object.keys((await api.runFairnessAudit('MV-100', { subgroup_field: 'gig_sectors' })).subgroups).length > 0);
console.log('PASS 5: Model rubric activation & synthetic fairness audit');

fs.rmSync(outDir, { recursive: true, force: true });
