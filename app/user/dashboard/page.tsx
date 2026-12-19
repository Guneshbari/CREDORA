'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  PlusCircle,
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  Zap,
  ChevronRight,
  AlertCircle,
  RefreshCw,
  Clock,
  FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageTransition } from '@/components/motion/PageTransition';
import { StaggerList, StaggerItem } from '@/components/motion/StaggerList';
import { MetricCard } from '@/components/shared/MetricCard';
import { CreditScoreCard } from '@/components/shared/CreditScoreCard';
import { AIInsightCard } from '@/components/shared/AIInsightCard';
import { CashflowVolatilityChart, type CashflowDataPoint } from '@/components/shared/CashflowVolatilityChart';
import { ApplicationCard } from '@/components/shared/ApplicationCard';
import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/components/auth/AuthContext';
import {
  api,
  adaptApplication,
  adaptAssessment,
  adaptBorrowerProfile,
  ApiError,
  type BackendApplicantProfile,
  type BackendApplication,
} from '@/lib/api';
import type {
  BorrowerProfile,
  CreditApplication,
  CreditAssessmentResult,
  StudentFinancialEvidence,
  StudentProfileDetails,
} from '@/types';

export default function UserDashboardPage() {
  const { user, isLoading: authLoading } = useAuth();

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<BorrowerProfile | null>(null);
  const [applications, setApplications] = useState<CreditApplication[]>([]);
  const [latestAssessment, setLatestAssessment] = useState<CreditAssessmentResult | null>(null);
  const [rawProfileData, setRawProfileData] = useState<BackendApplicantProfile | null>(null);
  const [cashflowSeries, setCashflowSeries] = useState<CashflowDataPoint[] | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfileDetails | null>(null);
  const [studentEvidence, setStudentEvidence] = useState<StudentFinancialEvidence | null>(null);

  const fetchDashboardData = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    setError(null);

    try {
      // 1. Retrieve Applicant Profile for current user
      let rawProfile: BackendApplicantProfile | null = null;
      try {
        rawProfile = await api.getApplicantByUserId(user.id);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          rawProfile = null;
        } else {
          throw err;
        }
      }

      setRawProfileData(rawProfile);

      if (!rawProfile) {
        // No applicant profile yet
        setProfile({
          id: user.id,
          fullName: user.name || 'Applicant',
          phone: '',
          email: user.email,
          city: 'National (All India)',
          verifiedAadhaar: false,
          verifiedPAN: false,
          connectedAccountsCount: 0,
          memberSince: new Date().toISOString(),
        });
        setApplications([]);
        setLatestAssessment(null);
        setIsLoading(false);
        return;
      }

      // Profile exists
      const adaptedProf = adaptBorrowerProfile(rawProfile, user.email);
      setProfile(adaptedProf);

      // 2. Retrieve Applications for this profile
      let rawApps: BackendApplication[] = [];
      try {
        rawApps = await api.getApplicationsByApplicant(rawProfile.id);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          rawApps = [];
        } else {
          throw err;
        }
      }

      // Sort newest first
      rawApps.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      // 3. Retrieve Latest Assessment & segment-specific evidence if an application exists
      let assessmentResult: CreditAssessmentResult | null = null;
      const isStudentProfile =
        rawProfile.applicant_segment === 'STUDENT' || rawProfile.work_type === 'STUDENT';

      if (isStudentProfile) {
        const stuProf = await api.getStudentProfile(rawProfile.id).catch(() => null);
        setStudentProfile(stuProf);
      } else {
        setStudentProfile(null);
      }

      if (rawApps.length > 0) {
        const latestApp = rawApps[0];
        try {
          const rawAssessment = await api.getLatestAssessmentByApplication(latestApp.id);
          assessmentResult = adaptAssessment(rawAssessment, adaptedProf.fullName);
        } catch {
          assessmentResult = null;
        }

        if (isStudentProfile || assessmentResult?.applicantSegment === 'STUDENT') {
          const stuEvd = await api.getStudentEvidence(latestApp.id).catch(() => null);
          setStudentEvidence(stuEvd);
          setCashflowSeries(null);
        } else {
          setStudentEvidence(null);
          try {
            const signals = await api.getFinancialSignals(latestApp.id);
            const latestSig = signals.length > 0 ? signals[signals.length - 1] : null;
            const ts = latestSig?.telemetry_series;
            if (ts && Array.isArray(ts.weekly_payouts) && ts.weekly_payouts.length > 0) {
              const weeklyObl = Math.round(Number(latestSig?.existing_obligation || 0) / 4);
              const pts: CashflowDataPoint[] = ts.weekly_payouts.map(
                (p: { cycle_index?: number; net_amount?: number }, idx: number) => ({
                  week: `W${p.cycle_index || idx + 1}`,
                  inflow: Number(p.net_amount || 0),
                  obligations: weeklyObl,
                })
              );
              setCashflowSeries(pts);
            } else {
              setCashflowSeries(null);
            }
          } catch {
            setCashflowSeries(null);
          }
        }
      } else {
        setStudentEvidence(null);
        setCashflowSeries(null);
      }

      const adaptedApps = rawApps.map((a, idx) =>
        adaptApplication(a, rawProfile, idx === 0 ? assessmentResult : null)
      );

      setApplications(adaptedApps);
      setLatestAssessment(assessmentResult);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.userMessage : 'Failed to load dashboard data.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (!authLoading && user) {
        void fetchDashboardData();
      } else if (!authLoading && !user) {
        setIsLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [authLoading, user, fetchDashboardData]);

  // Loading State
  if (authLoading || isLoading) {
    return (
      <div className="py-24 text-center space-y-4 max-w-md mx-auto">
        <div className="size-10 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto" />
        <h2 className="text-base font-semibold text-foreground">Loading your dashboard...</h2>
        <p className="text-xs text-foreground-muted">Fetching verified application records from CREDORA.</p>
      </div>
    );
  }

  // Error State
  if (error) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4">
        <Card className="p-6 border-red-500/30 bg-red-500/5 space-y-4 text-center">
          <AlertCircle className="size-10 text-red-500 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Unable to Load Dashboard</h2>
            <p className="text-xs text-foreground-secondary">{error}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchDashboardData()}
            className="gap-1.5 rounded-full text-xs mx-auto"
          >
            <RefreshCw className="size-3.5" /> Try Again
          </Button>
        </Card>
      </div>
    );
  }

  const displayName = profile?.fullName || user?.name || 'Applicant';
  const displayCity = profile?.city || 'India';
  const isStudent =
    rawProfileData?.applicant_segment === 'STUDENT' ||
    rawProfileData?.work_type === 'STUDENT' ||
    latestAssessment?.applicantSegment === 'STUDENT';
  const workType = isStudent
    ? 'Student Thin-File Pathway'
    : rawProfileData?.work_type || 'Gig Worker Partner';
  const expMonths = isStudent
    ? studentProfile?.courseOrProgramme || 'Academic Profile'
    : rawProfileData?.experience_months
    ? `${rawProfileData.experience_months} mos`
    : 'Active';

  const dynamicInsight = latestAssessment
    ? latestAssessment.isInsufficientEvidence
      ? isStudent
        ? 'Evaluation paused: additional student enrolment or declared financial evidence is needed before a score can be computed.'
        : 'Evaluation paused: minimum observation window is not yet met for deterministic risk scoring.'
      : latestAssessment.riskLevel === 'LOWER_ESTIMATED RISK'
      ? isStudent
        ? 'Your declared academic continuity and available support records indicate strong coverage relative to monthly outflows (demo rubric).'
        : 'Your observed payout cadence and recovery pattern indicate resilient cashflow stability (demo rubric).'
      : latestAssessment.riskLevel === 'MODERATE_ESTIMATED RISK'
      ? isStudent
        ? 'Your declared student evidence supports an active evaluation with moderate margin relative to expenses (demo rubric).'
        : 'Observed earnings show manageable variability; maintaining steady payouts and obligations can improve your standing (demo rubric).'
      : isStudent
      ? 'Current declared outflows exceed available recurring resources. Review support streams or expense details (demo rubric).'
      : 'Elevated earnings volatility or higher obligation ratios are driving higher estimated risk under the demo rubric.'
    : '';
  const dynamicInsightDetail = latestAssessment
    ? isStudent
      ? 'Missing traditional credit history, zero earned income, and institution name are never penalized in the student thin-file rule rubric.'
      : 'CREDORA evaluates deterministic cashflow consistency, payout regularity, and obligation ratio over synthetic demo observations.'
    : '';

  return (
    <PageTransition className="space-y-6 sm:space-y-8 w-full pb-12">
      {/* 1. WELCOME & QUICK ACTION BAR */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
              Welcome back, {displayName}
            </h1>
            <Badge variant="secondary" className="text-xs py-0.5 px-2">
              Verified Account
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-foreground-secondary">
            <span>{workType} ({expMonths})</span>
            <span>•</span>
            <span>{displayCity}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Link href="/user/applications/new">
            <Button variant="default" className="gap-2 font-semibold px-5 rounded-full cursor-pointer text-xs sm:text-sm">
              <PlusCircle className="size-4" />
              <span>New Assessment</span>
            </Button>
          </Link>
          {latestAssessment && (
            <Link href={`/user/results/${applications[0]?.id || latestAssessment.applicantId || latestAssessment.id}`}>
              <Button variant="secondary" className="gap-1.5 text-xs sm:text-sm rounded-full cursor-pointer">
                <span>Full Report</span>
                <ArrowRight className="size-3.5" />
              </Button>
            </Link>
          )}
        </div>
      </section>

      {/* 2. HERO ASSESSMENT SCORE & CONTEXTUAL AI CARD OR EMPTY STATE */}
      {latestAssessment ? (
        <>
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7">
              <CreditScoreCard assessment={latestAssessment} />
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between gap-4">
              <AIInsightCard
                title={isStudent ? 'Student Assessment Summary (Demo)' : 'Cashflow Assessment Summary (Demo)'}
                insight={dynamicInsight}
                detail={dynamicInsightDetail}
                actionLabel="View Methodology"
              />

              <Card variant="elevated" className="space-y-2.5 p-5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <ShieldCheck className="size-4 text-foreground-secondary" />
                    <span>{isStudent ? 'Evidence Coverage' : 'Alternative Data Health'}</span>
                  </span>
                  <span className="font-semibold text-foreground font-mono">
                    {isStudent && latestAssessment.evidenceCoveragePct != null
                      ? `${latestAssessment.evidenceCoveragePct}% Covered`
                      : latestAssessment.modelConfidence != null
                      ? `${latestAssessment.modelConfidence}% Confidence`
                      : 'N/A'}
                  </span>
                </div>
                <p className="text-sm text-foreground-secondary leading-relaxed">
                  {isStudent
                    ? 'Self-declared / synthetic student evidence: academic enrolment, scholarship/stipend/family support, and monthly expenses. Missing bureau history is treated neutrally.'
                    : 'Synthetic demo observations: payout cycles, active work cadence, and declared monthly obligations.'}
                </p>
              </Card>
            </div>
          </section>

          {/* 3. SEGMENT-SPECIFIC METRICS */}
          {isStudent ? (
            <section className="space-y-3">
              <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
                Student Profile &amp; Declared Evidence Summary
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4 space-y-1 bg-surface border-border">
                  <span className="text-xs text-foreground-secondary block">Institution</span>
                  <div className="text-sm font-bold text-foreground">
                    {studentProfile?.institutionName || 'Not provided'}
                  </div>
                  <span className="text-xs text-foreground-muted">
                    {studentProfile ? studentProfile.enrolmentStatus.replace(/_/g, ' ') : 'Pending'}
                  </span>
                </Card>
                <Card className="p-4 space-y-1 bg-surface border-border">
                  <span className="text-xs text-foreground-secondary block">Scholarship / Stipend</span>
                  <div className="text-sm font-bold font-mono text-foreground">
                    {studentEvidence
                      ? studentEvidence.scholarshipAvailability === 'AVAILABLE' && studentEvidence.scholarshipAmount != null
                        ? `${formatCurrency(studentEvidence.scholarshipAmount)} (${studentEvidence.scholarshipFrequency})`
                        : studentEvidence.stipendAvailability === 'AVAILABLE' && studentEvidence.stipendAmount != null
                        ? `${formatCurrency(studentEvidence.stipendAmount)} (${studentEvidence.stipendFrequency})`
                        : 'Unavailable / None'
                      : 'Unavailable'}
                  </div>
                  <span className="text-xs text-foreground-muted">Self-declared / Demo</span>
                </Card>
                <Card className="p-4 space-y-1 bg-surface border-border">
                  <span className="text-xs text-foreground-secondary block">Family Support (External)</span>
                  <div className="text-sm font-bold font-mono text-foreground">
                    {studentEvidence?.familySupportAvailability === 'AVAILABLE' && studentEvidence.familySupportAmount != null
                      ? `${formatCurrency(studentEvidence.familySupportAmount)} (${studentEvidence.familySupportFrequency})`
                      : studentEvidence?.familySupportAvailability || 'Unavailable'}
                  </div>
                  <span className="text-xs text-foreground-muted">Zero earned income is neutral</span>
                </Card>
                <Card className="p-4 space-y-1 bg-surface border-border">
                  <span className="text-xs text-foreground-secondary block">Optional Liquid Buffer</span>
                  <div className="text-sm font-bold font-mono text-foreground">
                    {studentEvidence?.liquidBufferAmount != null
                      ? formatCurrency(studentEvidence.liquidBufferAmount)
                      : 'Unavailable (Neutral)'}
                  </div>
                  <span className="text-xs text-foreground-muted">Not penalized if absent</span>
                </Card>
              </div>
            </section>
          ) : (
            <>
              {latestAssessment.volatilityProfile && (
                <section className="space-y-3">
                  <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
                    Financial Standing &amp; Volatility Signals
                  </h2>

                  <StaggerList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <StaggerItem>
                      <MetricCard
                        title="Average Weekly Inflow"
                        value={latestAssessment.volatilityProfile.averageWeeklyInflow}
                        format={formatCurrency}
                        pillLabel={
                          latestAssessment.volatilityProfile.averageWeeklyInflow > 0
                            ? 'Observed (Demo)'
                            : 'Unavailable'
                        }
                        pillVariant="secondary"
                        subtext="Derived from payout series"
                        icon={TrendingUp}
                      />
                    </StaggerItem>

                    <StaggerItem>
                      <MetricCard
                        title="Payout Regularity"
                        value={latestAssessment.volatilityProfile.repaymentHistoryRate}
                        suffix="%"
                        pillLabel={
                          latestAssessment.volatilityProfile.repaymentHistoryRate >= 75
                            ? 'Regular'
                            : latestAssessment.volatilityProfile.repaymentHistoryRate > 0
                            ? 'Intermittent'
                            : 'Unavailable'
                        }
                        pillVariant="secondary"
                        subtext="Observed positive payout cycles"
                        icon={ShieldCheck}
                      />
                    </StaggerItem>

                    <StaggerItem>
                      <MetricCard
                        title="Dip Recovery Rate"
                        value={
                          latestAssessment.volatilityProfile.recoveryRateAfterLowIncome != null
                            ? Math.round(latestAssessment.volatilityProfile.recoveryRateAfterLowIncome * 100)
                            : null
                        }
                        emptyText="N/A"
                        suffix={
                          latestAssessment.volatilityProfile.recoveryRateAfterLowIncome != null ? '%' : ''
                        }
                        pillLabel={
                          latestAssessment.volatilityProfile.recoveryRateAfterLowIncome == null
                            ? 'No Dips Observed'
                            : latestAssessment.volatilityProfile.recoveryRateAfterLowIncome === 0
                            ? '0% Recovered'
                            : 'Post-dip Rebound'
                        }
                        pillVariant="secondary"
                        subtext="Computed from weekly payouts"
                        icon={Zap}
                      />
                    </StaggerItem>

                    <StaggerItem>
                      <MetricCard
                        title="Monthly Obligations"
                        value={latestAssessment.volatilityProfile.existingObligationsMonthly}
                        format={formatCurrency}
                        pillLabel={
                          latestAssessment.debtToIncome != null
                            ? `${Math.round(latestAssessment.debtToIncome * 100)}% of Inflow`
                            : 'Declared'
                        }
                        pillVariant="outline"
                        subtext="Declared monthly fixed load"
                      />
                    </StaggerItem>
                  </StaggerList>
                </section>
              )}

              {/* 4. CASHFLOW VOLATILITY TRACKING CHART */}
              {latestAssessment.volatilityProfile && cashflowSeries && cashflowSeries.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
                      Weekly Inflow Rhythm &amp; Rebound Curve
                    </h2>
                    <span className="text-xs sm:text-sm text-foreground-secondary font-medium">
                      Synthetic Demo Telemetry
                    </span>
                  </div>

                  <CashflowVolatilityChart
                    data={cashflowSeries}
                    recoveryRate={
                      latestAssessment.volatilityProfile.recoveryRateAfterLowIncome != null
                        ? Math.round(latestAssessment.volatilityProfile.recoveryRateAfterLowIncome * 100)
                        : null
                    }
                    title="Weekly Platform Cashflow Consistency (Demo)"
                  />
                </section>
              )}
            </>
          )}
        </>
      ) : applications.length > 0 ? (
        // Application submitted but pending assessment
        <Card className="p-8 text-center space-y-4 bg-surface border-border">
          <Clock className="size-10 text-primary mx-auto animate-pulse" />
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-semibold text-foreground">Assessment in Progress</h2>
            <p className="text-sm text-foreground-secondary max-w-md mx-auto leading-relaxed">
              Your application has been received and telemetry ingestion is active. You can review your application tracking status below.
            </p>
          </div>
          <Link href={`/user/applications/${applications[0].id}`}>
            <Button variant="outline" size="sm" className="rounded-full gap-1.5 text-xs sm:text-sm">
              View Application Status <ArrowRight className="size-3.5" />
            </Button>
          </Link>
        </Card>
      ) : (
        // Clean Empty State
        <Card className="p-10 text-center space-y-5 bg-surface border-dashed border-border max-w-2xl mx-auto my-6">
          <div className="size-12 rounded-2xl bg-surface-highlight border border-border flex items-center justify-center mx-auto text-foreground">
            <FileText className="size-6 opacity-75" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-semibold text-foreground tracking-tight">
              No Credit Evaluations Yet
            </h2>
            <p className="text-sm text-foreground-secondary max-w-md mx-auto leading-relaxed">
              {isStudent
                ? 'Launch your first evaluation with student academic and support details to generate an explainable thin-file assessment.'
                : 'Launch your first evaluation to review gig income streams, cashflow consistency, and generate an explainable assessment dossier.'}
            </p>
          </div>
          <Link href="/user/applications/new">
            <Button variant="default" className="gap-2 font-semibold px-6 rounded-full cursor-pointer text-xs sm:text-sm">
              <PlusCircle className="size-4" />
              <span>Start New Evaluation</span>
            </Button>
          </Link>
        </Card>
      )}

      {/* 5. RECENT APPLICATIONS & RECOMMENDATIONS */}
      {applications.length > 0 && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Recent Applications List */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
                Recent Evaluations ({applications.length})
              </h2>
              <Link
                href="/user/applications"
                className="text-xs sm:text-sm text-foreground-secondary hover:text-foreground font-semibold underline-offset-4 hover:underline"
              >
                View all →
              </Link>
            </div>

            <div className="space-y-3">
              {applications.slice(0, 3).map((app) => (
                <ApplicationCard key={app.id} application={app} />
              ))}
            </div>
          </div>

          {/* Actionable Recommendations Card */}
          <div className="lg:col-span-5 space-y-4">
            <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
              Actionable Recommendations
            </h2>

            <Card className="space-y-4 p-6 bg-surface border-border">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles className="size-4 opacity-75" />
                <span>How to strengthen your evaluation</span>
              </div>

              <ul className="space-y-3 text-sm text-foreground-secondary">
                {(latestAssessment?.actionableRecommendations || (isStudent
                  ? [
                      'Keep declared education enrolment and support details up to date.',
                      'Optional: declare a liquid buffer or prior repayment experience to increase evidence coverage.',
                    ]
                  : [
                      'Maintain consistent weekly active gig order volumes.',
                      'Keep recurring platform payout records up to date.',
                      'Maintain balanced monthly fixed obligations relative to observed inflows.',
                    ])).map((rec, i) => (
                  <li key={i} className="flex items-start gap-2.5 leading-relaxed">
                    <span className="size-5 rounded-full bg-surface-highlight border border-border text-foreground flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-3 border-t border-border flex items-center justify-between">
                <span className="text-xs text-foreground-secondary">
                  Updated automatically on data ingestion
                </span>
                <Link href="/user/profile">
                  <span className="text-xs sm:text-sm text-foreground-secondary hover:text-foreground font-semibold flex items-center gap-1">
                    Manage Feeds <ChevronRight className="size-3.5" />
                  </span>
                </Link>
              </div>
            </Card>
          </div>
        </section>
      )}
    </PageTransition>
  );
}
