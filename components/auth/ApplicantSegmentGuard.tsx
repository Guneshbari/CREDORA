'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldAlert, Sparkles } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAuth } from './AuthContext';
import type { ApplicantSegment } from '@/types';

interface ApplicantSegmentGuardProps {
  allowedSegment: ApplicantSegment;
  children: React.ReactNode;
}

export function ApplicantSegmentGuard({
  allowedSegment,
  children,
}: ApplicantSegmentGuardProps) {
  const { isLoading, isAuthenticated, accessContext } = useAuth();

  if (isLoading) {
    return (
      <div className="flex-1 min-h-[40vh] flex items-center justify-center">
        <div className="flex items-center gap-2 text-xs font-mono text-foreground-muted">
          <Sparkles className="size-4 animate-spin text-foreground" />
          <span>Verifying segment access...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  const allowed =
    allowedSegment === 'STUDENT'
      ? accessContext.canAccessStudentFeatures
      : accessContext.canAccessGigWorkerFeatures;

  if (!allowed) {
    const isConflict =
      accessContext.segmentStatus === 'CONFLICT' ||
      accessContext.segmentStatus === 'INVALID';
    return (
      <div className="max-w-lg mx-auto py-16 px-4">
        <Card className="p-6 bg-surface border border-border space-y-4 text-center">
          <ShieldAlert className="size-8 text-risk-higher mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              {isConflict ? 'Profile Segment Conflict Detected' : 'Segment Access Restricted'}
            </h2>
            <p className="text-xs text-foreground-secondary leading-relaxed">
              {accessContext.segmentReason ||
                `This workspace section is reserved for ${
                  allowedSegment === 'STUDENT' ? 'Student (Thin-File)' : 'Gig & Platform Worker'
                } accounts.`}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Link href="/user/dashboard">
              <Button variant="default" size="sm" className="rounded-full text-xs">
                Return to Dashboard
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
