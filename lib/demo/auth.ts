// CREDORA Demonstration Authentication Helper
// Provides local demo-only credential verification without storing plaintext passwords.
// NOTE: This is a demonstration mechanism only—not production authentication or security.

import type { TokenResponse, UserResponse } from '@/types';
import {
  createApplicantProfileRecord,
  registerDemoUser,
  setActiveSessionUser,
} from './mutations';
import {
  getActiveSessionUser,
  getApplicantProfileByUserId,
  getDemoUserByEmail,
  getDemoUserById,
} from './selectors';
import type { DemoUserRecord } from './types';

/**
 * Computes a deterministic, non-cryptographic demo verifier string so plaintext
 * passphrases are never persisted in localStorage.
 */
export function computeDemoPassphraseVerifier(email: string, passphrase: string): string {
  const input = `credora-demo:${email.trim().toLowerCase()}:${passphrase}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `demo-v1-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function toUserResponse(user: DemoUserRecord): UserResponse {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    is_active: user.isActive,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
  };
}

export function authenticateDemoUser(email: string, passphrase: string): TokenResponse {
  const cleanEmail = email.trim().toLowerCase();
  const user = getDemoUserByEmail(cleanEmail);

  if (!user || !user.isActive) {
    throw new DemoAuthError(401, 'Invalid email or password. Please check your credentials.');
  }

  const expected = computeDemoPassphraseVerifier(cleanEmail, passphrase);
  if (user.passphraseVerifier !== expected) {
    throw new DemoAuthError(401, 'Invalid email or password. Please check your credentials.');
  }

  setActiveSessionUser(user.id);

  return {
    access_token: `credora-demo-session-${user.id}`,
    token_type: 'demo',
    expires_in: 86400,
    user_id: user.id,
    email: user.email,
    role: user.role,
  };
}

export function getDemoUserFromToken(token?: string | null): UserResponse {
  if (token && token.startsWith('credora-demo-session-')) {
    const userId = token.slice('credora-demo-session-'.length);
    const found = getDemoUserById(userId);
    if (found && found.isActive) {
      return toUserResponse(found);
    }
  }

  const active = getActiveSessionUser();
  if (active && active.isActive) {
    return toUserResponse(active);
  }

  throw new DemoAuthError(401, 'Demo session expired or not found.');
}

export function registerDemoApplicant(input: {
  name?: string;
  email: string;
  password: string;
  city?: string;
  applicantSegment?: 'STUDENT' | 'GIG_WORKER';
}): UserResponse {
  const cleanEmail = input.email.trim().toLowerCase();
  const existing = getDemoUserByEmail(cleanEmail);
  if (existing) {
    throw new DemoAuthError(
      409,
      'An account with this email address already exists. Please sign in.'
    );
  }

  const displayName =
    input.name?.trim() ||
    cleanEmail
      .split('@')[0]
      .split(/[._-]/)
      .filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(' ') ||
    'Demo Applicant';

  const verifier = computeDemoPassphraseVerifier(cleanEmail, input.password);
  const user = registerDemoUser({
    name: displayName,
    email: cleanEmail,
    passphraseVerifier: verifier,
    city: input.city,
  });

  // Ensure new applicant has a linked profile immediately with explicit segment
  const segment = input.applicantSegment === 'STUDENT' ? 'STUDENT' : 'GIG_WORKER';
  if (!getApplicantProfileByUserId(user.id)) {
    createApplicantProfileRecord(
      {
        user_id: user.id,
        applicant_segment: segment,
        full_name: displayName,
        city: user.city,
        gig_work_type: segment === 'STUDENT' ? 'STUDENT' : 'GIG_WORKER',
        work_type: segment === 'STUDENT' ? 'STUDENT' : 'GIG_WORKER',
      },
      user.id
    );
  }

  return toUserResponse(user);
}

export function logoutDemoSession(): void {
  setActiveSessionUser(null);
}

export class DemoAuthError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DemoAuthError';
    this.status = status;
  }
}
