import React from 'react';
import type { CreditAssessmentResult } from '@/types';
import { MotionCard } from '@/components/motion/MotionCard';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { RiskBadge } from '@/components/shared/RiskBadge';
import { Sparkles, Activity, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CreditScoreCardProps {
  assessment: CreditAssessmentResult;
  className?: string;
  onClick?: () => void;
}

export function CreditScoreCard({
  assessment,
  className,
  onClick,
}: CreditScoreCardProps) {
  const isInsufficient = assessment.score === null || Boolean(assessment.isInsufficientEvidence);
  const isStudent = assessment.applicantSegment === 'STUDENT';

  return (
    <MotionCard
      variant="elevated"
      className={cn('space-y-6 relative overflow-hidden group', className)}
      onClick={onClick}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground-secondary font-semibold uppercase tracking-wider">
            <Sparkles className="size-3.5 text-foreground" />
            <span>{isStudent ? 'Student Thin-File Evaluation' : 'Alternative Credit Evaluation'}</span>
            {assessment.thinFileStatus && (
              <span className="px-2 py-0.5 rounded-full bg-surface-highlight border border-border text-[10px] font-mono text-foreground">
                {assessment.thinFileStatus.replace(/_/g, ' ')}
              </span>
            )}
            {assessment.modelName && (
              <span className="font-mono text-xs text-foreground-secondary lowercase">
                • {assessment.modelName}{assessment.modelVersion ? ` v${assessment.modelVersion}` : ''}
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
            Your CREDORA Assessment
          </h2>
        </div>

        <RiskBadge riskLevel={assessment.riskLevel} />
      </div>

      {/* Hero Score Display */}
      {isInsufficient ? (
        <div className="space-y-2 py-1">
          <div className="flex items-baseline gap-3">
            <span className="text-4xl sm:text-5xl font-black text-foreground tracking-tight font-mono">
              UNRATED
            </span>
            <span className="text-base sm:text-lg text-foreground-secondary font-medium">
              No Score Generated
            </span>
          </div>
          <p className="text-sm text-foreground-secondary leading-relaxed max-w-xl">
            {isStudent
              ? 'Submitted student education and financial support evidence is insufficient for a rule-based demo score. Scores are never fabricated without minimum required evidence.'
              : 'Alternative telemetry is insufficient to safely synthesize a reliable credit score. Under CREDORA model governance, scores are not fabricated without sufficient cashflow history.'}
          </p>
        </div>
      ) : (
        <div className="flex items-baseline gap-3">
          <span className="text-5xl sm:text-6xl font-black text-foreground tracking-tight font-mono">
            <AnimatedNumber value={assessment.score!} />
          </span>
          <span className="text-2xl text-foreground-secondary font-mono font-medium">
            / {assessment.maxScore || 850}
          </span>
        </div>
      )}

      {/* Secondary Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-border">
        <div>
          <span className="text-xs sm:text-sm text-foreground-secondary block">
            Estimated Repayment Risk
          </span>
          <span className="text-sm sm:text-base font-bold text-foreground font-mono mt-0.5 block">
            {assessment.estimatedRepaymentDifficulty !== null
              ? `${assessment.estimatedRepaymentDifficulty}% Difficulty`
              : 'Uncalculated (N/A)'}
          </span>
        </div>

        <div>
          <span className="text-xs sm:text-sm text-foreground-secondary block flex items-center gap-1">
            <ShieldCheck className="size-3.5 text-foreground-secondary" />{' '}
            {isStudent ? 'Evidence Coverage' : 'Data Confidence'}
          </span>
          <span className="text-sm sm:text-base font-bold text-foreground font-mono mt-0.5 block">
            {isStudent
              ? assessment.evidenceCoveragePct !== null && assessment.evidenceCoveragePct !== undefined
                ? `${assessment.evidenceCoveragePct}% Categories Supplied`
                : 'N/A'
              : assessment.modelConfidence !== null &&
                assessment.modelConfidence !== undefined &&
                assessment.modelConfidence > 0
              ? `${assessment.modelConfidence}% High Confidence`
              : 'N/A (Insufficient telemetry)'}
          </span>
        </div>

        <div className="col-span-2 sm:col-span-1">
          <span className="text-xs sm:text-sm text-foreground-secondary block flex items-center gap-1">
            <Activity className="size-3.5 text-foreground-secondary" />{' '}
            {isStudent ? 'Assessment Pathway' : 'Shock Recovery'}
          </span>
          <span className="text-sm sm:text-base font-bold text-foreground font-mono mt-0.5 block">
            {isStudent
              ? 'Student Rule Rubric (Demo)'
              : isInsufficient || assessment.volatilityProfile?.recoveryRateAfterLowIncome == null
              ? 'Uncalculated (N/A)'
              : `${Math.round(assessment.volatilityProfile.recoveryRateAfterLowIncome * 100)}% Rebound Rate`}
          </span>
        </div>
      </div>
    </MotionCard>
  );
}
