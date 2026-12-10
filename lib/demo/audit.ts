// CREDORA Demo Audit Event Utility
// Records state mutations with sanitized metadata. Never stores credentials or tokens.

import type { BackendAuditLogResponse } from '@/lib/api/types';
import type { CredoraDemoState, RecordAuditEventInput } from './types';

const SENSITIVE_KEYS = new Set([
  'password',
  'demopassword',
  'token',
  'access_token',
  'secret',
  'authorization',
]);

function sanitizeMetadata(
  metadata?: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object') return null;

  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      continue;
    }
    clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

export function createAuditLogEntry(
  input: RecordAuditEventInput,
  sequenceIndex: number,
  timestamp: string = new Date().toISOString()
): BackendAuditLogResponse {
  const cleanMeta = sanitizeMetadata({
    ...(input.metadata || {}),
    is_demo: true,
  });

  return {
    id: `AUD-${timestamp.slice(0, 10).replace(/-/g, '')}-${String(sequenceIndex).padStart(4, '0')}`,
    created_at: timestamp,
    timestamp,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    user_id: input.userId ?? null,
    application_id: input.applicationId ?? null,
    actor_role: input.actorRole ?? null,
    outcome: input.outcome ?? 'SUCCESS',
    metadata: cleanMeta,
  };
}

export function appendAuditEventToState(
  state: CredoraDemoState,
  input: RecordAuditEventInput,
  timestamp: string = new Date().toISOString()
): CredoraDemoState {
  const nextEntry = createAuditLogEntry(input, state.auditLogs.length + 1, timestamp);
  return {
    ...state,
    auditLogs: [nextEntry, ...state.auditLogs],
  };
}
