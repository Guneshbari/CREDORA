// CREDORA Persistent Demo Storage Layer
// SSR-safe, versioned browser localStorage abstraction with schema validation,
// corruption recovery, and deterministic seed initialization.

import { appendAuditEventToState } from './audit';
import { createMultiSegmentSeedBundle } from './multiSegmentSeed';
import { createCanonicalSeedState } from './seedData';
import {
  DEMO_SCHEMA_VERSION,
  DEMO_STORAGE_KEY,
  type CredoraDemoState,
} from './types';

let memoryFallbackState: CredoraDemoState | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidDemoState(value: unknown): value is CredoraDemoState {
  if (!isRecord(value)) return false;
  if (!isRecord(value.metadata)) return false;
  if (typeof value.metadata.schemaVersion !== 'number') return false;

  const requiredArrays: (keyof CredoraDemoState)[] = [
    'users',
    'applicantProfiles',
    'applications',
    'consents',
    'financialSignals',
    'telemetryRecords',
    'assessments',
    'reviews',
    'operationalAlerts',
    'modelVersions',
    'auditLogs',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(value[key])) return false;
  }

  if (!isRecord(value.consentPreferences)) return false;
  if (value.activeSessionUserId !== null && typeof value.activeSessionUserId !== 'string') {
    return false;
  }

  return true;
}

export function migrateDemoState(raw: unknown): CredoraDemoState {
  if (!isValidDemoState(raw)) {
    return createCanonicalSeedState();
  }

  if (raw.metadata.schemaVersion === DEMO_SCHEMA_VERSION) {
    return raw;
  }

  // Future schema migrations can transform older valid versions here.
  if (raw.metadata.schemaVersion === 1) {
    const ext = createMultiSegmentSeedBundle();
    const existingUserIds = new Set(raw.users.map((u) => u.id));
    const existingProfileIds = new Set(raw.applicantProfiles.map((p) => p.id));
    const existingAppIds = new Set(raw.applications.map((a) => a.id));
    const existingConsentIds = new Set(raw.consents.map((c) => c.id));
    const existingSignalIds = new Set(raw.financialSignals.map((s) => s.id));
    const existingAssessmentIds = new Set(raw.assessments.map((a) => a.id));

    const migratedProfiles = raw.applicantProfiles.map((p) => ({
      ...p,
      applicant_segment:
        p.applicant_segment ?? (p.work_type === 'STUDENT' ? ('STUDENT' as const) : ('GIG_WORKER' as const)),
    }));
    const migratedUsers = raw.users.map((u) => ({
      ...u,
      applicantSegment:
        u.applicantSegment ?? (u.role === 'APPLICANT' ? ('GIG_WORKER' as const) : undefined),
    }));
    const migratedAssessments = raw.assessments.map((a) => ({
      ...a,
      applicantSegment: a.applicantSegment ?? ('GIG_WORKER' as const),
    }));

    const existingStudentProfiles = isRecord(raw.studentProfiles) ? raw.studentProfiles : {};
    const existingStudentEvidence = Array.isArray(raw.studentEvidenceRecords)
      ? raw.studentEvidenceRecords
      : [];
    const existingThinFile = isRecord(raw.thinFileDeclarations) ? raw.thinFileDeclarations : {};
    const existingEvidenceIds = new Set(existingStudentEvidence.map((e) => e.id));

    return {
      ...raw,
      metadata: {
        ...raw.metadata,
        schemaVersion: DEMO_SCHEMA_VERSION,
        lastUpdatedAt: new Date().toISOString(),
      },
      users: [...migratedUsers, ...ext.users.filter((u) => !existingUserIds.has(u.id))],
      applicantProfiles: [
        ...migratedProfiles,
        ...ext.applicantProfiles.filter((p) => !existingProfileIds.has(p.id)),
      ],
      studentProfiles: { ...ext.studentProfiles, ...existingStudentProfiles },
      studentEvidenceRecords: [
        ...existingStudentEvidence,
        ...ext.studentEvidenceRecords.filter((e) => !existingEvidenceIds.has(e.id)),
      ],
      thinFileDeclarations: { ...ext.thinFileDeclarations, ...existingThinFile },
      applications: [
        ...raw.applications,
        ...ext.applications.filter((a) => !existingAppIds.has(a.id)),
      ],
      consents: [...raw.consents, ...ext.consents.filter((c) => !existingConsentIds.has(c.id))],
      consentPreferences: { ...ext.consentPreferences, ...raw.consentPreferences },
      financialSignals: [
        ...raw.financialSignals,
        ...ext.financialSignals.filter((s) => !existingSignalIds.has(s.id)),
      ],
      assessments: [
        ...migratedAssessments,
        ...ext.assessments.filter((a) => !existingAssessmentIds.has(a.id)),
      ],
    };
  }

  // For unknown or incompatible versions, restore the canonical seed state safely.
  return createCanonicalSeedState();
}

function getBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readDemoState(): CredoraDemoState {
  const storage = getBrowserStorage();

  if (!storage) {
    if (!memoryFallbackState) {
      memoryFallbackState = createCanonicalSeedState();
    }
    return memoryFallbackState;
  }

  try {
    const rawText = storage.getItem(DEMO_STORAGE_KEY);
    if (!rawText) {
      const seeded = createCanonicalSeedState();
      writeDemoState(seeded);
      return seeded;
    }

    const parsed: unknown = JSON.parse(rawText);
    const validated = migrateDemoState(parsed);

    // Only write back if migration/recovery replaced invalid or outdated data
    if (!isValidDemoState(parsed) || parsed.metadata.schemaVersion !== DEMO_SCHEMA_VERSION) {
      writeDemoState(validated);
    }

    memoryFallbackState = validated;
    return validated;
  } catch {
    const recovered = createCanonicalSeedState();
    writeDemoState(recovered);
    return recovered;
  }
}

export function writeDemoState(nextState: CredoraDemoState): CredoraDemoState {
  const nowIso = new Date().toISOString();
  const stampedState: CredoraDemoState = {
    ...nextState,
    metadata: {
      ...nextState.metadata,
      schemaVersion: DEMO_SCHEMA_VERSION,
      lastUpdatedAt: nowIso,
    },
  };

  memoryFallbackState = stampedState;

  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(stampedState));
    } catch {
      // Gracefully degrade to in-memory state if storage quota is exceeded or blocked
    }
  }

  return stampedState;
}

export function updateDemoState(
  updater: (current: CredoraDemoState) => CredoraDemoState
): CredoraDemoState {
  const current = readDemoState();
  const updated = updater(current);
  return writeDemoState(updated);
}

export function resetDemoState(actorId: string | null = null): CredoraDemoState {
  const nowIso = new Date().toISOString();
  const fresh = createCanonicalSeedState(nowIso);
  fresh.metadata.lastResetAt = nowIso;

  const withAudit = appendAuditEventToState(
    fresh,
    {
      action: 'DEMO_STATE_RESET',
      entityType: 'DEMO_STORE',
      entityId: DEMO_STORAGE_KEY,
      userId: actorId,
      actorRole: actorId ? 'USER' : 'SYSTEM',
      outcome: 'SUCCESS',
      metadata: { schema_version: DEMO_SCHEMA_VERSION },
    },
    nowIso
  );

  return writeDemoState(withAudit);
}

export function clearMemoryDemoStateForTesting(): void {
  memoryFallbackState = null;
}
