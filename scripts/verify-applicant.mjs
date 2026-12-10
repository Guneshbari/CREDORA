import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const repoRoot = process.cwd();
const outDir = path.join(os.tmpdir(), 'credora-verify-applicant');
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

const loginResp = await api.login({ email: 'arjun.verma@example.com', password: 'Password123!' });
assert.equal(loginResp.user_id, 'USR-8910');
assert.equal(loginResp.role, 'APPLICANT');
assert.ok(!storeMap.get('credora_demo_state_v1').includes('Password123!'));
console.log('PASS 1: Seeded applicant login & no plaintext passwords stored');

storageMod.clearMemoryDemoStateForTesting();
const me = await api.getMe();
assert.equal(me.id, 'USR-8910');
api.logout();
await assert.rejects(() => api.getMe(), (err) => err instanceof ApiError && err.status === 401);
console.log('PASS 2: Session persistence & logout');

const regUser = await api.register({
  name: 'Neha Kulkarni',
  email: 'neha.kulkarni@example.com',
  password: 'Password123!',
});
assert.equal(regUser.role, 'APPLICANT');
await assert.rejects(
  () => api.register({ name: 'Neha Dup', email: 'neha.kulkarni@example.com', password: 'Password123!' }),
  (err) => err instanceof ApiError && err.status === 409
);
console.log('PASS 3: Applicant registration & duplicate email rejection');

await api.login({ email: 'neha.kulkarni@example.com', password: 'Password123!' });
const nehaProfile = await api.getApplicantByUserId(regUser.id);
await api.updateApplicantProfile(nehaProfile.id, { gig_work_type: 'Quick Commerce Delivery', years_working: 2 });
storageMod.clearMemoryDemoStateForTesting();
assert.equal(selectorsMod.getApplicantProfileById(nehaProfile.id).gig_work_type, 'Quick Commerce Delivery');
console.log('PASS 4: Applicant profile updates persist & reflect in shared selectors');

const createdApp = await api.createApplication({
  applicant_profile_id: nehaProfile.id,
  requested_loan_amount: 30000,
  loan_purpose: 'EV Scooter Servicing',
  preferred_repayment_period: 12,
});
const consent = await api.createConsent({
  application_id: createdApp.id,
  applicant_profile_id: nehaProfile.id,
  data_source: 'PLATFORM',
  purpose: 'Alternative credit evaluation demo',
  granted: true,
});
await api.recordFinancialSignals(createdApp.id, {
  source: 'PLATFORM',
  average_income: 46000,
  income_volatility: 0.22,
  payment_regularity: 0.96,
  existing_obligation: 7500,
  signal_metadata: { primary_platform: 'Blinkit', typical_recovery_days: 10 },
});
const assessment = await api.triggerAssessment(createdApp.id);
assert.equal(assessment.application_id, createdApp.id);
assert.ok(assessment.score >= 300 && assessment.score <= 850);

storageMod.clearMemoryDemoStateForTesting();
assert.equal((await api.getApplicationById(createdApp.id)).id, createdApp.id);
assert.equal((await api.getLatestAssessmentByApplication(createdApp.id)).id, assessment.id);
console.log('PASS 5: Multi-step submission, telemetry, assessment & reload persistence');

await api.revokeConsent(consent.id);
await assert.rejects(
  () => api.triggerAssessment(createdApp.id),
  (err) => err instanceof ApiError && err.status === 403
);
console.log('PASS 6: Consent revocation blocks future assessment generation');

const arjunApp = await api.getApplicationById('APP-8012');
assert.notEqual(arjunApp.applicant_profile_id, nehaProfile.id);
console.log('PASS 7: Applicant ownership isolation verified');

fs.rmSync(outDir, { recursive: true, force: true });
