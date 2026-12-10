import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const repoRoot = process.cwd();
const outDir = path.join(os.tmpdir(), 'credora-verify-edge-cases');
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

const storageMod = require(path.join(outDir, 'lib/demo/storage.js'));
const typesMod = require(path.join(outDir, 'lib/demo/types.js'));
const metricsMod = require(path.join(outDir, 'lib/demo/financialMetrics.js'));
const engineMod = require(path.join(outDir, 'lib/demo/scoringEngine.js'));
const analyticsMod = require(path.join(outDir, 'lib/demo/analyticsService.js'));
const validationMod = require(path.join(outDir, 'lib/validation/index.js'));
const { normalizeUserRole } = require(path.join(outDir, 'types/index.js'));

// 1. Malformed & outdated storage recovery
storeMap.set(typesMod.DEMO_STORAGE_KEY, '{not-valid-json');
storageMod.clearMemoryDemoStateForTesting();
const recovered = storageMod.readDemoState();
assert.equal(recovered.metadata.schemaVersion, typesMod.DEMO_SCHEMA_VERSION);
assert.equal(recovered.applications.length, 14);

storeMap.set(typesMod.DEMO_STORAGE_KEY, JSON.stringify({ metadata: { schemaVersion: 999 } }));
storageMod.clearMemoryDemoStateForTesting();
const migrated = storageMod.readDemoState();
assert.equal(migrated.applications.length, 14);
console.log('PASS 1: Malformed & outdated storage recovery');

// 2. Empty dataset portfolio analytics safety
const emptyState = storageMod.readDemoState();
emptyState.applications = [];
storageMod.writeDemoState(emptyState);
const emptyAnalytics = analyticsMod.computePortfolioAnalytics();
assert.equal(emptyAnalytics.total_applications, 0);
assert.equal(emptyAnalytics.average_credit_score, null);
assert.equal(emptyAnalytics.assessment_completion_rate, 0);
assert.equal(emptyAnalytics.sector_risk.length, 0);
storageMod.resetDemoState();
console.log('PASS 2: Empty dataset portfolio analytics handled safely');

// 3. Missing metrics & insufficient evidence
const nullMetrics = metricsMod.calculateFinancialMetrics({
  telemetry: null,
  signal: null,
  declaredMonthlyObligation: null,
});
assert.equal(nullMetrics.totalObservedIncome, 0);
assert.equal(nullMetrics.incomeConsistency, null);
assert.equal(nullMetrics.obligationToIncomeRatio, null);

const insufficientOut = engineMod.computeDeterministicAssessment({
  metrics: nullMetrics,
  tenureMonths: null,
  hasActiveConsent: true,
});
assert.equal(insufficientOut.eligibilityStatus, 'INSUFFICIENT_EVIDENCE');
assert.equal(insufficientOut.score, null);
assert.equal(insufficientOut.riskLevel, 'INSUFFICIENT');
console.log('PASS 3: Missing metrics & insufficient-evidence separation');

// 4. Zod validation rejects invalid application & review inputs
const badApp = validationMod.ApplicationFormSchema.safeParse({
  fullName: 'A',
  phone: '12345',
  city: '',
  employmentType: 'GIG_WORKER',
  primaryPlatform: '',
  tenureMonths: 0,
  incomeFrequency: 'weekly',
  averageMonthlyIncome: 100,
  lowestMonthIncome: -5,
  typicalRecoveryDays: 0,
  monthlyRent: -1,
  utilityExpenses: 0,
  existingEmiObligations: 0,
  requestedAmount: 100,
  purpose: 'x',
  consentGiven: false,
});
assert.equal(badApp.success, false);

const badReview = validationMod.UnderwriterReviewSchema.safeParse({
  action: 'RECORD_OUTCOME',
  decisionNotes: 'too short',
});
assert.equal(badReview.success, false);
console.log('PASS 4: Zod schemas reject invalid application and review inputs');

// 5. Role normalization checks
assert.equal(normalizeUserRole('applicant'), 'APPLICANT');
assert.equal(normalizeUserRole('reviewer'), 'REVIEWER');
assert.equal(normalizeUserRole('admin'), 'ADMIN');
assert.equal(normalizeUserRole('unknown'), null);
console.log('PASS 5: Role normalization & RBAC helpers');

fs.rmSync(outDir, { recursive: true, force: true });
