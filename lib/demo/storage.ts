// CREDORA Persistent Demo Storage Layer
// SSR-safe, versioned browser localStorage abstraction with schema validation,
// corruption recovery, and deterministic seed initialization.

import { appendAuditEventToState } from './audit';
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
  // For unknown or incompatible versions, restore the canonical seed state safely.
  if (raw.metadata.schemaVersion < DEMO_SCHEMA_VERSION) {
    return createCanonicalSeedState();
  }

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
