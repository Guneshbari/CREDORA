// CREDORA Centralized Role & Segment Access Control Policy
// Application-level demo access control (NOT production server-side security).
// Resolves role and applicant segment strictly from the authoritative persisted
// profile, never from URL query parameters, client state, or form inputs.

import { normalizeUserRole, type ApplicantSegment, type UserRole } from '@/types';
import type { BackendApplicantProfileResponse } from '@/lib/api/types';

export type SegmentResolutionStatus =
  | 'RESOLVED'
  | 'NOT_APPLICABLE'
  | 'MISSING'
  | 'CONFLICT'
  | 'INVALID';

export interface SegmentResolution {
  segment: ApplicantSegment | null;
  status: SegmentResolutionStatus;
  reason?: string;
}

export interface AccessContext {
  isAuthenticated: boolean;
  userId: string | null;
  role: UserRole | null;
  profileId: string | null;
  applicantSegment: ApplicantSegment | null;
  segmentStatus: SegmentResolutionStatus;
  segmentReason?: string;
  canAccessAdminPortal: boolean;
  canAccessApplicantPortal: boolean;
  canAccessStudentFeatures: boolean;
  canAccessGigWorkerFeatures: boolean;
}

export interface RouteAccessDecision {
  allowed: boolean;
  redirectTo?: string;
  reason?: string;
}

const GIG_WORK_TYPES = new Set([
  'GIG_WORKER',
  'FREELANCER',
  'INFORMAL_VENDOR',
  'DAILY_WAGE',
]);

const VALID_SEGMENTS = new Set<string>(['STUDENT', 'GIG_WORKER']);

export function resolveSegmentFromProfile(
  profile?: Pick<BackendApplicantProfileResponse, 'applicant_segment' | 'work_type'> | null,
  hasStudentProfile: boolean = false
): SegmentResolution {
  if (!profile) {
    if (hasStudentProfile) {
      return { segment: 'STUDENT', status: 'RESOLVED' };
    }
    return {
      segment: null,
      status: 'MISSING',
      reason: 'No applicant profile record found for this account.',
    };
  }

  const rawSeg =
    typeof profile.applicant_segment === 'string' && profile.applicant_segment.trim()
      ? profile.applicant_segment.trim().toUpperCase()
      : null;

  const rawWorkType =
    typeof profile.work_type === 'string' && profile.work_type.trim()
      ? profile.work_type.trim().toUpperCase()
      : null;

  if (rawSeg && !VALID_SEGMENTS.has(rawSeg)) {
    return {
      segment: null,
      status: 'INVALID',
      reason: `Unrecognized applicant_segment value '${profile.applicant_segment}'.`,
    };
  }

  const inferredFromWorkType: ApplicantSegment | null =
    rawWorkType === 'STUDENT'
      ? 'STUDENT'
      : rawWorkType && GIG_WORK_TYPES.has(rawWorkType)
      ? 'GIG_WORKER'
      : null;

  if (rawSeg && inferredFromWorkType && rawSeg !== inferredFromWorkType) {
    return {
      segment: null,
      status: 'CONFLICT',
      reason: `Conflicting profile segment metadata: applicant_segment='${rawSeg}' conflicts with work_type='${rawWorkType}'.`,
    };
  }

  if (rawSeg === 'STUDENT') {
    return { segment: 'STUDENT', status: 'RESOLVED' };
  }

  if (rawSeg === 'GIG_WORKER') {
    if (hasStudentProfile) {
      return {
        segment: null,
        status: 'CONFLICT',
        reason: 'Conflicting profile records: GIG_WORKER profile also has a student academic profile.',
      };
    }
    return { segment: 'GIG_WORKER', status: 'RESOLVED' };
  }

  if (inferredFromWorkType === 'STUDENT') {
    return { segment: 'STUDENT', status: 'RESOLVED' };
  }

  if (inferredFromWorkType === 'GIG_WORKER') {
    if (hasStudentProfile) {
      return {
        segment: null,
        status: 'CONFLICT',
        reason: 'Conflicting profile records: work_type indicates gig worker but student academic profile exists.',
      };
    }
    return { segment: 'GIG_WORKER', status: 'RESOLVED' };
  }

  if (hasStudentProfile) {
    return { segment: 'STUDENT', status: 'RESOLVED' };
  }

  return {
    segment: null,
    status: 'MISSING',
    reason: 'Applicant profile does not declare a valid STUDENT or GIG_WORKER segment.',
  };
}

export function getAuthenticatedAccessContext(params: {
  user?: { id: string; role?: UserRole | string | null } | null;
  profile?: BackendApplicantProfileResponse | null;
  hasStudentProfile?: boolean;
}): AccessContext {
  const { user, profile, hasStudentProfile = false } = params;
  if (!user) {
    return {
      isAuthenticated: false,
      userId: null,
      role: null,
      profileId: null,
      applicantSegment: null,
      segmentStatus: 'NOT_APPLICABLE',
      canAccessAdminPortal: false,
      canAccessApplicantPortal: false,
      canAccessStudentFeatures: false,
      canAccessGigWorkerFeatures: false,
    };
  }

  const role = normalizeUserRole(user.role ?? null);
  const isReviewerOrAdmin = role === 'REVIEWER' || role === 'ADMIN';
  const isApplicant = role === 'APPLICANT';

  if (isReviewerOrAdmin) {
    return {
      isAuthenticated: true,
      userId: user.id,
      role,
      profileId: null,
      applicantSegment: null,
      segmentStatus: 'NOT_APPLICABLE',
      canAccessAdminPortal: true,
      canAccessApplicantPortal: false,
      canAccessStudentFeatures: true,
      canAccessGigWorkerFeatures: true,
    };
  }

  if (isApplicant) {
    const seg = resolveSegmentFromProfile(profile, hasStudentProfile);
    return {
      isAuthenticated: true,
      userId: user.id,
      role,
      profileId: profile?.id ?? null,
      applicantSegment: seg.segment,
      segmentStatus: seg.status,
      segmentReason: seg.reason,
      canAccessAdminPortal: false,
      canAccessApplicantPortal: true,
      canAccessStudentFeatures: seg.status === 'RESOLVED' && seg.segment === 'STUDENT',
      canAccessGigWorkerFeatures: seg.status === 'RESOLVED' && seg.segment === 'GIG_WORKER',
    };
  }

  return {
    isAuthenticated: true,
    userId: user.id,
    role: null,
    profileId: null,
    applicantSegment: null,
    segmentStatus: 'INVALID',
    segmentReason: 'Account role is missing or unrecognized.',
    canAccessAdminPortal: false,
    canAccessApplicantPortal: false,
    canAccessStudentFeatures: false,
    canAccessGigWorkerFeatures: false,
  };
}

export const PUBLIC_ROUTES = ['/', '/login', '/signup', '/unauthorized'] as const;

export function evaluateRouteAccess(
  pathname: string,
  context: AccessContext
): RouteAccessDecision {
  const path = pathname.split('?')[0] || '/';

  if ((PUBLIC_ROUTES as readonly string[]).includes(path)) {
    return { allowed: true };
  }

  if (path.startsWith('/admin')) {
    if (!context.isAuthenticated) {
      return {
        allowed: false,
        redirectTo: `/login?role=reviewer&redirect=${encodeURIComponent(path)}`,
        reason: 'Authentication required for reviewer/admin portal.',
      };
    }
    if (!context.canAccessAdminPortal) {
      return {
        allowed: false,
        redirectTo: '/unauthorized?required=reviewer',
        reason: 'Applicant accounts cannot access reviewer/admin routes.',
      };
    }
    return { allowed: true };
  }

  if (path.startsWith('/user')) {
    if (!context.isAuthenticated) {
      return {
        allowed: false,
        redirectTo: `/login?role=applicant&redirect=${encodeURIComponent(path)}`,
        reason: 'Authentication required for applicant portal.',
      };
    }
    if (!context.canAccessApplicantPortal) {
      return {
        allowed: false,
        redirectTo: '/unauthorized?required=applicant',
        reason: 'Reviewer/admin accounts cannot access the applicant portal.',
      };
    }

    // Segment-specific route prefixes (if accessed directly)
    if (path.startsWith('/user/student') && !context.canAccessStudentFeatures) {
      return {
        allowed: false,
        redirectTo: '/unauthorized?required=student',
        reason: 'This route is restricted to STUDENT applicant accounts.',
      };
    }
    if (path.startsWith('/user/gig') && !context.canAccessGigWorkerFeatures) {
      return {
        allowed: false,
        redirectTo: '/unauthorized?required=gig_worker',
        reason: 'This route is restricted to GIG_WORKER applicant accounts.',
      };
    }

    return { allowed: true };
  }

  return { allowed: true };
}

export function assertSegmentCompatible(
  expectedSegment: ApplicantSegment,
  profile: Pick<BackendApplicantProfileResponse, 'id' | 'applicant_segment' | 'work_type'> | null,
  hasStudentProfile: boolean = false
): void {
  const resolution = resolveSegmentFromProfile(profile, hasStudentProfile);
  if (resolution.status !== 'RESOLVED' || resolution.segment !== expectedSegment) {
    const detail = resolution.reason || `Resolved segment '${resolution.segment ?? 'NONE'}'`;
    throw new Error(
      `Cross-segment action blocked for profile '${profile?.id ?? 'unknown'}': expected ${expectedSegment}. ${detail}`
    );
  }
}

export function getSegmentNavigationLabels(segment: ApplicantSegment | null) {
  if (segment === 'STUDENT') {
    return {
      workspaceTitle: 'Student Workspace',
      dashboardLabel: 'Student Dashboard',
      applicationsLabel: 'Student Applications',
      newApplicationLabel: 'New Student Application',
      reportLabel: 'Student Assessment Report',
      profileLabel: 'Academic & Support Profile',
      roleBadge: 'Student (Thin-File)',
    };
  }
  if (segment === 'GIG_WORKER') {
    return {
      workspaceTitle: 'Gig Worker Workspace',
      dashboardLabel: 'Earnings Dashboard',
      applicationsLabel: 'My Applications',
      newApplicationLabel: 'New Gig Application',
      reportLabel: 'Assessment Report',
      profileLabel: 'Work & Cashflow Profile',
      roleBadge: 'Gig & Platform Worker',
    };
  }
  return {
    workspaceTitle: 'Applicant Workspace',
    dashboardLabel: 'Applicant Dashboard',
    applicationsLabel: 'My Applications',
    newApplicationLabel: 'New Application',
    reportLabel: 'Assessment Report',
    profileLabel: 'Applicant Profile',
    roleBadge: 'Demo Applicant',
  };
}
