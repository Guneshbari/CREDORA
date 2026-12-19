'use client';

import React, { use, useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Share2,
  Printer,
  TrendingUp,
  RefreshCw,
  FileQuestion,
  Info,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageTransition } from '@/components/motion/PageTransition';
import { CreditScoreCard } from '@/components/shared/CreditScoreCard';
import { AIInsightCard } from '@/components/shared/AIInsightCard';
import { FeatureContributionCard } from '@/components/shared/FeatureContributionCard';
import { CashflowVolatilityChart, type CashflowDataPoint } from '@/components/shared/CashflowVolatilityChart';
import { useAuth } from '@/components/auth/AuthContext';
import {
  api,
  adaptAssessment,
  ApiError,
  type BackendCreditAssessmentResponse,
} from '@/lib/api';
import type {
  CreditAssessmentResult,
  StudentFinancialEvidence,
  StudentProfileDetails,
} from '@/types';

interface ResultPageProps {
  params: Promise<{ id: string }>;
}

export default function CreditAssessmentResultPage({ params }: ResultPageProps) {
  const { id } = use(params);
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<CreditAssessmentResult | null>(null);
  const [cashflowSeries, setCashflowSeries] = useState<CashflowDataPoint[] | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfileDetails | null>(null);
  const [studentEvidence, setStudentEvidence] = useState<StudentFinancialEvidence | null>(null);
  const [shareCopied, setShareCopied] = useState<boolean>(false);

  const handleShareReport = useCallback(async () => {
    try {
      if (typeof window !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2500);
        return;
      }
    } catch {
      // Fallback to print dialog if clipboard API is unavailable
    }
    if (typeof window !== 'undefined') {
      window.print();
    }
  }, []);

  useEffect(() => {
    if (id === 'demo') {
      router.replace('/user/results');
    }
  }, [id, router]);

  const fetchAssessment = useCallback(async () => {
    if (id === 'demo' || !user) return;
    setIsLoading(true);
    setError(null);

    try {
      // 0. Enforce applicant data isolation
      const myProfile = await api.getApplicantByUserId(user.id).catch(() => null);

      let rawAssessment: BackendCreditAssessmentResponse | null = null;

      // 1. Primary: Fetch persisted assessment from local demo store
      try {
        rawAssessment = await api.getLatestAssessmentByApplication(id);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          try {
            rawAssessment = await api.getAssessmentById(id);
          } catch {
            rawAssessment = null;
          }
        } else {
          throw err;
        }
      }

      if (!rawAssessment) {
        setError('Assessment record not found');
        return;
      }

      const appId = rawAssessment.application_id || id;
      const appRecord = await api.getApplicationById(appId).catch(() => null);
      if (!myProfile || !appRecord || appRecord.applicant_profile_id !== myProfile.id) {
        setAssessment(null);
        setError('You do not have permission to view this assessment.');
        return;
      }

      const adapted = adaptAssessment(rawAssessment);
      setAssessment(adapted);

      if (adapted.applicantSegment === 'STUDENT') {
        const [stuProf, stuEvd] = await Promise.all([
          api.getStudentProfile(appRecord.applicant_profile_id).catch(() => null),
          api.getStudentEvidence(appId).catch(() => null),
        ]);
        setStudentProfile(stuProf);
        setStudentEvidence(stuEvd);
      } else {
        setStudentProfile(null);
        setStudentEvidence(null);
      }

      // 3. Fetch real telemetry series if available to populate verified inflow rhythm curve
      try {
        const appId = rawAssessment.application_id || id;
        const signals = await api.getFinancialSignals(appId);
        if (signals && signals.length > 0) {
          const latestSig = signals[signals.length - 1];
          const ts = latestSig.telemetry_series;
          if (ts && Array.isArray(ts.weekly_payouts) && ts.weekly_payouts.length > 0) {
            const weeklyObligation = Math.round(Number(latestSig.existing_obligation || 0) / 4);
            const pts: CashflowDataPoint[] = ts.weekly_payouts.map(
              (p: { cycle_index?: number; net_amount?: number }, idx: number) => ({
                week: `W${p.cycle_index || idx + 1}`,
                inflow: Number(p.net_amount || 0),
                obligations: weeklyObligation,
              })
            );
            setCashflowSeries(pts);
          }
        }
      } catch {
        // Non-blocking for assessment dossier
      }
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.userMessage : 'Failed to retrieve assessment dossier.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [id, user]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (!authLoading && user) {
        void fetchAssessment();
      } else if (!authLoading && !user) {
        setIsLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [authLoading, user, fetchAssessment]);

  if (isLoading) {
    return (
      <div className="py-24 text-center space-y-4 max-w-md mx-auto">
        <div className="size-10 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto" />
        <h2 className="text-base font-semibold text-foreground">Loading Assessment Dossier...</h2>
        <p className="text-xs text-foreground-muted">Retrieving verified volatility score, SHAP drivers, and policy checks.</p>
      </div>
    );
  }

  if (error || !assessment) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4">
        <Card className="p-8 border-border bg-surface space-y-4 text-center">
          <FileQuestion className="size-10 text-foreground-muted mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              {error === 'Assessment record not found' ? 'Assessment Dossier Not Found' : 'Unable to Load Assessment'}
            </h2>
            <p className="text-xs text-foreground-secondary">
              {error === 'Assessment record not found'
                ? `No assessment evaluation exists for identifier '${id}'. Please verify the application ID or trigger a new assessment.`
                : error}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link href="/user/applications">
              <Button variant="outline" size="sm" className="rounded-full text-xs">
                <ArrowLeft className="size-3.5 mr-1" /> My Applications
              </Button>
            </Link>
            {error !== 'Assessment record not found' && (
              <Button
                variant="default"
                size="sm"
                onClick={() => fetchAssessment()}
                className="rounded-full text-xs"
              >
                <RefreshCw className="size-3.5 mr-1" /> Retry
              </Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <PageTransition className="space-y-6 sm:space-y-8 w-full pb-16">
      {/* 1. TOP UTILITY BAR & BREADCRUMB */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="flex items-center gap-3">
          <Link href="/user/dashboard">
            <Button variant="outline" size="sm" className="rounded-full gap-1.5 text-xs sm:text-sm px-4 cursor-pointer">
              <ArrowLeft className="size-3.5" /> Back to Dashboard
            </Button>
          </Link>
          <h1 className="text-sm sm:text-base font-semibold text-foreground">
            Credit Assessment Dossier{' '}
            <span className="text-xs sm:text-sm text-foreground-secondary font-mono font-normal">
              ({id.substring(0, 8)}...)
            </span>
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.print()}
            className="rounded-full gap-1.5 text-xs sm:text-sm text-foreground-secondary hover:text-foreground px-3.5 cursor-pointer"
          >
            <Printer className="size-3.5" /> Print Dossier
          </Button>
          <Button
            variant="pillOutline"
            size="sm"
            onClick={() => void handleShareReport()}
            className="rounded-full gap-1.5 text-xs sm:text-sm px-3.5 cursor-pointer"
          >
            <Share2 className="size-3.5" /> {shareCopied ? 'Link Copied' : 'Share Report'}
          </Button>
        </div>
      </div>

      {/* 2. HERO ASSESSMENT SCORE DISPLAY */}
      <section className="space-y-2">
        <CreditScoreCard assessment={assessment} />
      </section>

      {/* 2.5 INSUFFICIENT EVIDENCE ALERT (MISSING SIGNALS) */}
      {(assessment.isInsufficientEvidence || (assessment.missingSignals && assessment.missingSignals.length > 0)) && (
        <section>
          <Card className="p-6 bg-surface border-amber-500/30 dark:border-amber-500/20 space-y-3.5">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-semibold text-sm sm:text-base">
              <AlertTriangle className="size-4 shrink-0" />
              <span>Evidence Threshold Not Met — Required Signals Missing</span>
            </div>
            <p className="text-sm text-foreground-secondary leading-relaxed">
              The volatility-aware credit risk model could not synthesize an alternative score because core telemetry signals are missing or below minimal observation requirements:
            </p>
            <ul className="space-y-2 text-sm text-foreground">
              {(assessment.missingSignals && assessment.missingSignals.length > 0
                ? assessment.missingSignals
                : assessment.applicantSegment === 'STUDENT'
                ? ['Completed student enrolment details', 'At least one declared support, earnings, or expense category']
                : ['Continuous 30-day cashflow observation window', 'Minimum 4 weekly payout cycles']
              ).map((sig, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="size-1.5 rounded-full bg-amber-500 mt-2 shrink-0" />
                  <span className="font-mono text-xs sm:text-sm">{sig}</span>
                </li>
              ))}
            </ul>
            <div className="pt-2 flex items-center gap-3">
              <Link href="/user/profile">
                <Button variant="outline" size="sm" className="rounded-full text-xs sm:text-sm">
                  Manage Connected Accounts
                </Button>
              </Link>
              <Link href="/user/applications/new">
                <Button variant="default" size="sm" className="rounded-full text-xs sm:text-sm">
                  Submit Updated Application
                </Button>
              </Link>
            </div>
          </Card>
        </section>
      )}

      {/* 3. CONTEXTUAL ASSESSMENT SUMMARY */}
      <section>
        <AIInsightCard
          title={
            assessment.applicantSegment === 'STUDENT'
              ? 'Student Thin-File Assessment Summary (Demo)'
              : 'Assessment Summary (Demo)'
          }
          insight={
            assessment.isInsufficientEvidence
              ? assessment.applicantSegment === 'STUDENT'
                ? 'Insufficient Evidence: Additional student enrolment or declared financial records are needed before computing an illustrative score.'
                : 'Insufficient Evidence: Observation duration is below the minimum threshold required for deterministic rule-based scoring.'
              : assessment.riskLevel === 'LOWER_ESTIMATED RISK'
              ? assessment.applicantSegment === 'STUDENT'
                ? `Score ${assessment.score ?? 'N/A'}: Declared academic continuity and available support records indicate lower estimated risk under the demo student rubric.`
                : `Score ${assessment.score ?? 'N/A'}: Observed payout regularity and balanced obligations indicate lower estimated risk under the demo rubric.`
              : assessment.riskLevel === 'MODERATE_ESTIMATED RISK'
              ? assessment.applicantSegment === 'STUDENT'
                ? `Score ${assessment.score ?? 'N/A'}: Available student records support an evaluation with moderate estimated risk under the demo rubric.`
                : `Score ${assessment.score ?? 'N/A'}: Earnings variability or obligations indicate moderate estimated risk under the demo rubric.`
              : assessment.applicantSegment === 'STUDENT'
              ? `Score ${assessment.score ?? 'N/A'}: Declared monthly outflows exceed available recurring resources, resulting in higher estimated risk under the demo rubric.`
              : `Score ${assessment.score ?? 'N/A'}: Elevated volatility or obligation ratio results in higher estimated risk under the demo rubric.`
          }
          detail={
            assessment.applicantSegment === 'STUDENT'
              ? 'Computed deterministically using illustrative student thin-file rules. Missing bureau history, zero earned income, and institution/city are never penalized.'
              : 'Computed deterministically using illustrative rule-based weights over synthetic observations. Not a trained ML model or bureau score.'
          }
          actionLabel="View Methodology"
        />
      </section>

      {/* 4. WHY THIS ASSESSMENT? (POSITIVE VS ATTENTION FACTORS) */}
      <section className="space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-foreground-secondary uppercase tracking-wider">
            <Sparkles className="size-3.5 opacity-70" />
            <span>Explainable Evaluation Drivers</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            Why this assessment?
          </h2>
          <p className="text-sm text-foreground-secondary">
            Clear, non-technical translation of the alternative indicators that contributed to your score.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Positive Factors */}
          <Card className="space-y-4 p-6 bg-surface border border-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4.5 text-foreground" />
                <h3 className="text-sm sm:text-base font-semibold text-foreground uppercase tracking-wider">
                  Key Positive Factors (Strengths)
                </h3>
              </div>
              <Badge variant="riskLower" className="text-xs">High Impact</Badge>
            </div>

            <ul className="space-y-3.5 text-sm text-foreground-secondary">
              {assessment.keyPositiveFactors.length > 0 ? (
                assessment.keyPositiveFactors.map((f) => (
                  <li key={f.id} className="space-y-1">
                    <div className="font-semibold text-foreground flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-foreground" />
                      <span>{f.title}</span>
                    </div>
                    <p className="text-foreground-secondary leading-relaxed pl-3 text-xs sm:text-sm">
                      {f.description}
                    </p>
                  </li>
                ))
              ) : (
                <li className="text-foreground-secondary italic text-sm">No positive factors flagged.</li>
              )}
            </ul>
          </Card>

          {/* Attention Factors */}
          <Card className="space-y-4 p-6 bg-surface border border-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4.5 text-foreground" />
                <h3 className="text-sm sm:text-base font-semibold text-foreground uppercase tracking-wider">
                  Attention Areas (To Improve)
                </h3>
              </div>
              <Badge variant="outline" className="text-xs">Monitored</Badge>
            </div>

            <ul className="space-y-3.5 text-sm text-foreground-secondary">
              {assessment.keyAttentionFactors.length > 0 ? (
                assessment.keyAttentionFactors.map((f) => (
                  <li key={f.id} className="space-y-1">
                    <div className="font-semibold text-foreground flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-foreground-secondary" />
                      <span>{f.title}</span>
                    </div>
                    <p className="text-foreground-secondary leading-relaxed pl-3 text-xs sm:text-sm">
                      {f.description}
                    </p>
                  </li>
                ))
              ) : (
                <li className="text-foreground-secondary italic text-sm">No critical attention factors identified.</li>
              )}
            </ul>
          </Card>
        </div>
      </section>

      {/* 5. EXPLAINABLE SHAP CONTRIBUTIONS */}
      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold text-foreground">
            Feature Contribution Analysis
          </h2>
          <p className="text-sm text-foreground-secondary">
            Mathematical impact of each telemetry feature on your synthesized score.
          </p>
        </div>

        <FeatureContributionCard contributions={assessment.featureContributions} />
      </section>

      {/* 6. SEGMENT-SPECIFIC EVIDENCE SUMMARY OR CASHFLOW VOLATILITY CHART */}
      {assessment.applicantSegment === 'STUDENT' ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
              Student Education &amp; Financial Support Evidence
            </h2>
            <span className="text-xs text-foreground-secondary font-mono">
              Self-Declared / Synthetic Demo
            </span>
          </div>
          <Card className="p-6 bg-surface border border-border space-y-4">
            {studentProfile && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-4 border-b border-border text-xs">
                <div>
                  <span className="text-foreground-secondary block">Institution</span>
                  <span className="font-semibold text-foreground">{studentProfile.institutionName}</span>
                </div>
                <div>
                  <span className="text-foreground-secondary block">Programme &amp; Year</span>
                  <span className="font-semibold text-foreground">
                    {studentProfile.courseOrProgramme} ({studentProfile.academicYearOrSemester})
                  </span>
                </div>
                <div>
                  <span className="text-foreground-secondary block">Enrolment Status</span>
                  <span className="font-mono font-semibold text-foreground">
                    {studentProfile.enrolmentStatus.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>
            )}
            {studentEvidence ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-foreground">Scholarship</span>
                    <Badge variant="outline" className="text-[10px]">{studentEvidence.scholarshipProvenance}</Badge>
                  </div>
                  <div className="font-mono text-foreground">
                    {studentEvidence.scholarshipAvailability === 'AVAILABLE' && studentEvidence.scholarshipAmount !== null
                      ? `₹${studentEvidence.scholarshipAmount.toLocaleString('en-IN')} (${studentEvidence.scholarshipFrequency})`
                      : studentEvidence.scholarshipAvailability}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-foreground">Stipend</span>
                    <Badge variant="outline" className="text-[10px]">{studentEvidence.stipendProvenance}</Badge>
                  </div>
                  <div className="font-mono text-foreground">
                    {studentEvidence.stipendAvailability === 'AVAILABLE' && studentEvidence.stipendAmount !== null
                      ? `₹${studentEvidence.stipendAmount.toLocaleString('en-IN')} (${studentEvidence.stipendFrequency})`
                      : studentEvidence.stipendAvailability}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-foreground">Internship / Part-Time</span>
                    <Badge variant="outline" className="text-[10px]">{studentEvidence.internshipProvenance}</Badge>
                  </div>
                  <div className="font-mono text-foreground">
                    {studentEvidence.internshipAvailability === 'AVAILABLE' || studentEvidence.partTimeAvailability === 'AVAILABLE'
                      ? `Internship: ${
                          studentEvidence.internshipAvailability === 'AVAILABLE' && studentEvidence.internshipAmount !== null
                            ? `₹${studentEvidence.internshipAmount.toLocaleString('en-IN')}`
                            : 'N/A'
                        } • Part-time: ${
                          studentEvidence.partTimeAvailability === 'AVAILABLE' && studentEvidence.partTimeAmount !== null
                            ? `₹${studentEvidence.partTimeAmount.toLocaleString('en-IN')}`
                            : 'N/A'
                        }`
                      : 'Not applicable / None'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-foreground">Family Support (External)</span>
                    <Badge variant="outline" className="text-[10px]">{studentEvidence.familySupportProvenance}</Badge>
                  </div>
                  <div className="font-mono text-foreground">
                    {studentEvidence.familySupportAvailability === 'AVAILABLE' && studentEvidence.familySupportAmount !== null
                      ? `₹${studentEvidence.familySupportAmount.toLocaleString('en-IN')} (${studentEvidence.familySupportFrequency})`
                      : studentEvidence.familySupportAvailability}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-1">
                  <span className="font-semibold text-foreground block">Monthly Expenses &amp; Obligations</span>
                  <div className="font-mono text-foreground">
                    Edu: {studentEvidence.educationExpensesMonthly !== null ? `₹${studentEvidence.educationExpensesMonthly.toLocaleString('en-IN')}` : 'N/A'} •
                    Living: {studentEvidence.livingExpensesMonthly !== null ? `₹${studentEvidence.livingExpensesMonthly.toLocaleString('en-IN')}` : 'N/A'} •
                    Oblig: {studentEvidence.existingObligationsMonthly !== null ? `₹${studentEvidence.existingObligationsMonthly.toLocaleString('en-IN')}` : 'N/A'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-1">
                  <span className="font-semibold text-foreground block">Optional Liquid Buffer</span>
                  <div className="font-mono text-foreground">
                    {studentEvidence.liquidBufferAmount !== null
                      ? `₹${studentEvidence.liquidBufferAmount.toLocaleString('en-IN')}`
                      : 'Unavailable (Neutral)'}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-foreground-secondary">No student evidence record attached.</p>
            )}
          </Card>
        </section>
      ) : (
        <>
          {!assessment.isInsufficientEvidence && assessment.volatilityProfile && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-foreground-secondary">
                  Weekly Inflow Rhythm & Rebound Curve
                </h2>
                <span className="text-xs sm:text-sm text-foreground-secondary font-medium">Simulated / Demo Telemetry</span>
              </div>

              <CashflowVolatilityChart
                data={cashflowSeries || undefined}
                recoveryRate={
                  assessment.volatilityProfile.recoveryRateAfterLowIncome != null
                    ? Math.round(assessment.volatilityProfile.recoveryRateAfterLowIncome * 100)
                    : null
                }
                title="Inflow Rhythm & Rebound Curve (Demo)"
              />
            </section>
          )}
          {assessment.isInsufficientEvidence && (
            <section className="p-6 rounded-2xl bg-surface border border-border text-center space-y-2">
              <TrendingUp className="size-6 text-foreground-secondary mx-auto" />
              <h3 className="text-sm font-semibold text-foreground">Cashflow Rhythm Curve Unavailable</h3>
              <p className="text-xs sm:text-sm text-foreground-secondary max-w-md mx-auto">
                Continuous cashflow and recovery trajectory tracking requires at least 30 days of observed platform inflow telemetry.
              </p>
            </section>
          )}
        </>
      )}

      {/* 7. STATUTORY DPDP & MODEL DISCLAIMER */}
      {assessment.disclaimer && (
        <section className="pt-4 border-t border-border">
          <div className="flex items-start gap-2.5 p-4 rounded-xl bg-surface border border-border text-xs sm:text-sm text-foreground-secondary">
            <Info className="size-4 shrink-0 mt-0.5 text-foreground-secondary" />
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground block">Model Governance & Statutory Disclaimer</span>
              <p className="leading-relaxed">{assessment.disclaimer}</p>
            </div>
          </div>
        </section>
      )}
    </PageTransition>
  );
}
