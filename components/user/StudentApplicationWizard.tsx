'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  GraduationCap,
  Info,
  Sparkles,
  User,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { api, ApiError, type BackendApplicantProfile, type BackendApplication } from '@/lib/api';
import {
  StudentApplicationFormSchema,
  normalizeToMonthlyAmount,
  type StudentApplicationFormData,
} from '@/lib/validation';
import {
  EMPTY_STUDENT_FORM,
  buildStudentFormFromProfileData,
  getStudentMissingEvidenceSummary,
} from '@/lib/demo/hydration';
import { useAuth } from '@/components/auth/AuthContext';
import type { SupportFrequency } from '@/types';

const STUDENT_STEPS = [
  { id: 1, label: 'Personal', icon: User },
  { id: 2, label: 'Institution', icon: GraduationCap },
  { id: 3, label: 'Support & Income', icon: Wallet },
  { id: 4, label: 'Expenses', icon: CreditCard },
  { id: 5, label: 'Thin-File & Consent', icon: FileCheck2 },
];

export function StudentApplicationWizard() {
  const router = useRouter();
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<StudentApplicationFormData>(() => ({
    ...EMPTY_STUDENT_FORM,
    fullName: user?.name || '',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isHydrating, setIsHydrating] = useState(false);
  const [hydrationNote, setHydrationNote] = useState<string | null>(null);
  const [isInsufficientPersona, setIsInsufficientPersona] = useState(false);
  const [createdApp, setCreatedApp] = useState<BackendApplication | null>(null);
  const [phase, setPhase] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [usedSyntheticFill, setUsedSyntheticFill] = useState(false);
  const inFlightRef = useRef(false);
  const hydratedForUserRef = useRef<string | null>(null);

  const loadStudentPersonaData = useCallback(async (userId: string, userName?: string | null) => {
    const profile = await api.getApplicantByUserId(userId).catch(() => null);
    if (!profile) {
      return buildStudentFormFromProfileData({ userName });
    }
    const [studentProfile, latestEvidence, latestDeclaration, apps] = await Promise.all([
      api.getStudentProfile(profile.id).catch(() => null),
      api.getLatestStudentEvidenceByProfile(profile.id).catch(() => null),
      api.getLatestThinFileDeclarationByProfile(profile.id).catch(() => null),
      api.getApplications({ applicant_profile_id: profile.id }).catch(() => []),
    ]);
    const sortedApps = [...apps].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    const latestApp = sortedApps[0] ?? null;
    const consents = latestApp
      ? await api.getActiveConsentsByApplication(latestApp.id).catch(() => [])
      : [];

    return buildStudentFormFromProfileData({
      userName,
      profile,
      studentProfile,
      evidence: latestEvidence,
      thinFileDeclaration: latestDeclaration,
      latestApplication: latestApp,
      consents,
    });
  }, []);

  useEffect(() => {
    if (!user?.id || hydratedForUserRef.current === user.id) return;
    let active = true;
    hydratedForUserRef.current = user.id;
    Promise.resolve().then(async () => {
      if (!active) return;
      setIsHydrating(true);
      try {
        const result = await loadStudentPersonaData(user.id, user.name);
        if (!active) return;
        setForm(result.form);
        setIsInsufficientPersona(result.isInsufficientPersona);
        if (result.hydratedFromEvidence) {
          setHydrationNote(
            'Pre-filled from your saved synthetic student profile and declared evidence. You can review or edit any field before submitting.'
          );
        } else if (result.isInsufficientPersona) {
          setHydrationNote(
            'This demo persona intentionally has unavailable enrolment and financial evidence. No missing values are fabricated; submitting will record an insufficient-evidence review.'
          );
        } else if (result.hydratedFromProfile) {
          setHydrationNote(
            'Pre-filled from your saved student profile. Add your support sources, expenses, and consent to complete an assessment.'
          );
        }
      } finally {
        if (active) setIsHydrating(false);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id, user?.name, loadStudentPersonaData]);

  const update = <K extends keyof StudentApplicationFormData>(
    key: K,
    value: StudentApplicationFormData[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key as string]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  };

  const handleFillSyntheticDemo = async () => {
    setErrors({});
    setSubmitError(null);
    if (user?.id) {
      const result = await loadStudentPersonaData(user.id, user.name);
      if (result.hydratedFromEvidence || result.isInsufficientPersona) {
        setUsedSyntheticFill(true);
        setForm(result.form);
        setIsInsufficientPersona(result.isInsufficientPersona);
        setHydrationNote(
          result.isInsufficientPersona
            ? 'Reloaded this demo persona’s authentic insufficient-evidence state (no missing evidence fabricated).'
            : 'Reloaded synthetic demonstration values for this student profile. Edit any field to test score sensitivity.'
        );
        return;
      }
    }
    setUsedSyntheticFill(true);
    setForm({
      ...EMPTY_STUDENT_FORM,
      fullName: user?.name || 'Ananya Iyer',
      phone: '9840112233',
      city: 'Chennai, Tamil Nadu',
      institutionName: 'Madras Institute of Applied Engineering (Demo)',
      institutionType: 'UNIVERSITY',
      courseOrProgramme: 'B.Tech Computer Science',
      fieldOfStudy: 'Computer Science',
      academicYearOrSemester: 'Year 3 / Semester 6',
      expectedGraduationMonthYear: 'May 2027',
      enrolmentStatus: 'FULL_TIME',
      scholarshipStatus: 'ACTIVE',
      scholarshipAmount: 60000,
      scholarshipFrequency: 'ANNUAL',
      scholarshipDurationMonths: 24,
      scholarshipSource: 'State Merit Engineering Scholarship (Demo)',
      stipendAmount: 12000,
      stipendFrequency: 'MONTHLY',
      stipendDurationMonths: 12,
      stipendSource: 'Lab Teaching Assistantship (Demo)',
      internshipStatus: 'NONE',
      internshipAmount: null,
      internshipFrequency: 'NONE',
      partTimeStatus: 'NONE',
      partTimeAmount: null,
      partTimeFrequency: 'NONE',
      familySupportAmount: 6000,
      familySupportFrequency: 'MONTHLY',
      educationExpensesMonthly: 4500,
      livingExpensesMonthly: 8500,
      existingObligationsMonthly: 1500,
      liquidBufferAmount: 25000,
      requestedAmount: 35000,
      purpose: 'Engineering Workstation Laptop & Semester Project Kit',
      thinFileStatus: 'NO_TRADITIONAL_CREDIT_HISTORY',
      hasPriorCreditAccounts: false,
      creditHistoryDurationMonths: 0,
      priorRepaymentExperience: 'NONE',
      consentEducation: true,
      consentFinancialSupport: true,
      consentEmploymentInternship: false,
      consentAlternativeEvidence: true,
    });
    setHydrationNote(
      'Filled with fictional synthetic demonstration data. Adjust any amount to observe dynamic scoring changes.'
    );
  };

  const validateStep = (s: number): boolean => {
    const fieldErrors: Record<string, string> = {};
    if (s === 1) {
      if (form.fullName.trim().length < 3) fieldErrors.fullName = 'Full name must be at least 3 characters';
      if (!/^[6-9]\d{9}$/.test(form.phone)) fieldErrors.phone = 'Enter a valid 10-digit Indian mobile number';
      if (form.city.trim().length < 2) fieldErrors.city = 'City is required';
    } else if (s === 2) {
      if (form.institutionName.trim().length < 2) fieldErrors.institutionName = 'Institution name is required';
      if (form.courseOrProgramme.trim().length < 2) fieldErrors.courseOrProgramme = 'Course or programme is required';
      if (form.fieldOfStudy.trim().length < 2) fieldErrors.fieldOfStudy = 'Field of study is required';
      if (form.academicYearOrSemester.trim().length < 1) fieldErrors.academicYearOrSemester = 'Academic year/semester is required';
      if (form.expectedGraduationMonthYear.trim().length < 4) fieldErrors.expectedGraduationMonthYear = 'Expected graduation is required';
    } else if (s === 4) {
      if (form.educationExpensesMonthly !== null && form.educationExpensesMonthly < 0) {
        fieldErrors.educationExpensesMonthly = 'Cannot be negative';
      }
      if (form.livingExpensesMonthly !== null && form.livingExpensesMonthly < 0) {
        fieldErrors.livingExpensesMonthly = 'Cannot be negative';
      }
      if (form.existingObligationsMonthly !== null && form.existingObligationsMonthly < 0) {
        fieldErrors.existingObligationsMonthly = 'Cannot be negative';
      }
    }
    setErrors(fieldErrors);
    return Object.keys(fieldErrors).length === 0;
  };

  const handleSubmit = async () => {
    if (inFlightRef.current) return;
    const parsed = StudentApplicationFormSchema.safeParse(form);
    if (!parsed.success) {
      const nextErr: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        if (i.path[0]) nextErr[String(i.path[0])] = i.message;
      });
      setErrors(nextErr);
      return;
    }
    if (!user) {
      setSubmitError('You must be signed in to submit an application.');
      return;
    }

    const missingSummary = getStudentMissingEvidenceSummary(form);
    if (!isInsufficientPersona && missingSummary.length > 0) {
      setSubmitError(
        `Before running an assessment, please resolve: ${missingSummary.join(' ')}`
      );
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      setPhase('1/4: Saving student profile...');
      let profile: BackendApplicantProfile;
      try {
        profile = await api.getApplicantByUserId(user.id);
        await api.updateApplicantProfile(profile.id, {
          applicant_segment: 'STUDENT',
          full_name: form.fullName,
          phone_number: form.phone,
          city: form.city,
          work_type: 'STUDENT',
          gig_work_type: `Student — ${form.courseOrProgramme}`,
          preferred_loan_purpose: form.purpose,
        });
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          profile = await api.createApplicant({
            applicant_segment: 'STUDENT',
            work_type: 'STUDENT',
            gig_work_type: `Student — ${form.courseOrProgramme}`,
            full_name: form.fullName,
            phone_number: form.phone,
            city: form.city,
            preferred_loan_purpose: form.purpose,
          });
        } else {
          throw err;
        }
      }

      await api.upsertStudentProfile({
        applicantProfileId: profile.id,
        institutionName: form.institutionName,
        institutionType: form.institutionType,
        courseOrProgramme: form.courseOrProgramme,
        fieldOfStudy: form.fieldOfStudy,
        academicYearOrSemester: form.academicYearOrSemester,
        expectedGraduationMonthYear: form.expectedGraduationMonthYear,
        enrolmentStatus: form.enrolmentStatus,
        scholarshipStatus: form.scholarshipStatus,
        internshipStatus: form.internshipStatus,
        partTimeStatus: form.partTimeStatus,
        city: form.city,
      });

      setPhase('2/4: Registering application & granular consents...');
      let activeApp = createdApp;
      if (!activeApp) {
        activeApp = await api.createApplication({
          applicant_profile_id: profile.id,
          requested_loan_amount: form.requestedAmount,
          loan_purpose: form.purpose,
          preferred_repayment_period: 12,
        });
        setCreatedApp(activeApp);
      }

      const grantConsentSafe = async (
        dataSource: 'EDUCATION' | 'FINANCIAL_SUPPORT' | 'EMPLOYMENT_INTERNSHIP' | 'ALTERNATIVE_EVIDENCE',
        purpose: string
      ) => {
        try {
          await api.createConsent({
            application_id: activeApp.id,
            applicant_profile_id: profile.id,
            data_source: dataSource,
            purpose,
            granted: true,
          });
        } catch (consentErr: unknown) {
          if (!(consentErr instanceof ApiError && consentErr.status === 409)) {
            throw consentErr;
          }
        }
      };

      if (form.consentEducation) {
        await grantConsentSafe(
          'EDUCATION',
          'Student enrolment and programme continuity demonstration'
        );
      }
      if (form.consentFinancialSupport) {
        await grantConsentSafe(
          'FINANCIAL_SUPPORT',
          'Scholarship, stipend, and declared external support demonstration'
        );
      }
      if (form.consentEmploymentInternship) {
        await grantConsentSafe(
          'EMPLOYMENT_INTERNSHIP',
          'Optional internship and part-time earnings demonstration'
        );
      }
      if (form.consentAlternativeEvidence) {
        await grantConsentSafe(
          'ALTERNATIVE_EVIDENCE',
          'Optional thin-file and liquidity buffer demonstration'
        );
      }

      setPhase('3/4: Recording student support & thin-file evidence...');
      const provenance = usedSyntheticFill ? 'SYNTHETIC_DEMO' : 'SELF_DECLARED';

      await api.recordStudentEvidence({
        applicationId: activeApp.id,
        applicantProfileId: profile.id,
        scholarshipAmount: form.scholarshipAmount,
        scholarshipFrequency: form.scholarshipFrequency,
        scholarshipDurationMonths: form.scholarshipDurationMonths,
        scholarshipSource: form.scholarshipSource || null,
        scholarshipProvenance: provenance,
        scholarshipAvailability:
          form.scholarshipStatus === 'ACTIVE' && form.scholarshipAmount !== null
            ? 'AVAILABLE'
            : form.scholarshipStatus === 'UNAVAILABLE'
            ? 'UNAVAILABLE'
            : 'NOT_APPLICABLE',
        stipendAmount: form.stipendAmount,
        stipendFrequency: form.stipendFrequency,
        stipendDurationMonths: form.stipendDurationMonths,
        stipendSource: form.stipendSource || null,
        stipendProvenance: provenance,
        stipendAvailability:
          form.stipendAmount !== null && form.stipendFrequency !== 'NONE'
            ? 'AVAILABLE'
            : 'NOT_APPLICABLE',
        partTimeAmount: form.partTimeAmount,
        partTimeFrequency: form.partTimeFrequency,
        partTimeSource: form.partTimeSource || null,
        partTimeProvenance: provenance,
        partTimeAvailability:
          form.partTimeStatus === 'ACTIVE' && form.partTimeAmount !== null
            ? 'AVAILABLE'
            : form.partTimeStatus === 'UNAVAILABLE'
            ? 'UNAVAILABLE'
            : 'NOT_APPLICABLE',
        internshipAmount: form.internshipAmount,
        internshipFrequency: form.internshipFrequency,
        internshipSource: form.internshipSource || null,
        internshipProvenance: provenance,
        internshipAvailability:
          form.internshipStatus === 'ACTIVE' && form.internshipAmount !== null
            ? 'AVAILABLE'
            : form.internshipStatus === 'UNAVAILABLE'
            ? 'UNAVAILABLE'
            : 'NOT_APPLICABLE',
        familySupportAmount: form.familySupportAmount,
        familySupportFrequency: form.familySupportFrequency,
        familySupportProvenance: provenance,
        familySupportAvailability:
          form.familySupportAmount !== null && form.familySupportFrequency !== 'NONE'
            ? 'AVAILABLE'
            : 'NOT_APPLICABLE',
        otherSupportAmount: form.otherSupportAmount,
        otherSupportFrequency: form.otherSupportFrequency,
        otherSupportCategory: form.otherSupportCategory || null,
        otherSupportProvenance: provenance,
        otherSupportAvailability:
          form.otherSupportAmount !== null && form.otherSupportFrequency !== 'NONE'
            ? 'AVAILABLE'
            : 'NOT_APPLICABLE',
        educationExpensesMonthly: form.educationExpensesMonthly,
        livingExpensesMonthly: form.livingExpensesMonthly,
        existingObligationsMonthly: form.existingObligationsMonthly,
        liquidBufferAmount: form.liquidBufferAmount,
        transactionEvidenceStatus: form.consentAlternativeEvidence ? 'AVAILABLE' : 'UNAVAILABLE',
      });

      await api.saveThinFileDeclaration({
        applicationId: activeApp.id,
        applicantProfileId: profile.id,
        thinFileStatus: form.thinFileStatus,
        hasPriorCreditAccounts: form.hasPriorCreditAccounts,
        creditHistoryDurationMonths: form.creditHistoryDurationMonths,
        priorRepaymentExperience: form.priorRepaymentExperience,
        evidenceSource: provenance,
        availabilityStatus: isInsufficientPersona ? 'UNAVAILABLE' : 'AVAILABLE',
      });

      // Verify persisted linkage before running assessment
      const [persistedEvidence, persistedDeclaration] = await Promise.all([
        api.getStudentEvidence(activeApp.id),
        api.getThinFileDeclaration(activeApp.id),
      ]);
      if (!persistedEvidence || !persistedDeclaration) {
        throw new Error('Required student evidence records could not be verified after saving.');
      }

      setPhase('4/4: Running deterministic student rule evaluation...');
      await api.triggerAssessment(activeApp.id);
      router.push(`/user/results/${activeApp.id}`);
    } catch (err: unknown) {
      inFlightRef.current = false;
      setIsSubmitting(false);
      setSubmitError(
        err instanceof ApiError
          ? err.userMessage
          : err instanceof Error
          ? err.message
          : 'Student application submission failed.'
      );
    }
  };

  const monthlyScholarship = normalizeToMonthlyAmount(form.scholarshipAmount, form.scholarshipFrequency);
  const monthlyStipend = normalizeToMonthlyAmount(form.stipendAmount, form.stipendFrequency);
  const monthlyInternship = normalizeToMonthlyAmount(form.internshipAmount, form.internshipFrequency);
  const monthlyPartTime = normalizeToMonthlyAmount(form.partTimeAmount, form.partTimeFrequency);
  const monthlyFamily = normalizeToMonthlyAmount(form.familySupportAmount, form.familySupportFrequency);
  const monthlyEarnedTotal = monthlyInternship + monthlyPartTime;
  const monthlySupportTotal = monthlyScholarship + monthlyStipend + monthlyFamily;

  if (isSubmitting) {
    return (
      <div className="max-w-xl mx-auto py-24 px-4 text-center space-y-6">
        <div className="size-16 rounded-2xl bg-surface-highlight border border-border flex items-center justify-center mx-auto text-foreground animate-pulse">
          <Sparkles className="size-8" />
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-bold text-foreground">Evaluating Student Thin-File Evidence</h2>
          <p className="text-sm text-foreground-secondary">{phase}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge variant="outline" className="text-xs font-mono">
          Student Thin-File Pathway • Step {step} of 5
        </Badge>
        <Button type="button" variant="outline" size="sm" onClick={() => void handleFillSyntheticDemo()} className="text-xs rounded-full">
          {isHydrating ? 'Loading Profile...' : 'Reload Synthetic Student Demo'}
        </Button>
      </div>

      {hydrationNote && (
        <div className="p-3.5 rounded-xl bg-surface-highlight border border-border flex items-start gap-2.5 text-xs text-foreground-secondary leading-relaxed">
          <Info className="size-4 shrink-0 mt-0.5 text-foreground" />
          <span>{hydrationNote}</span>
        </div>
      )}

      {usedSyntheticFill && (
        <div className="p-3 rounded-xl bg-surface-highlight border border-border text-xs text-foreground-secondary flex items-center gap-2">
          <Info className="size-4 shrink-0" />
          <span>Synthetic demonstration values populated. These are fictional records, not verified institutional data.</span>
        </div>
      )}

      {/* Progress */}
      <div className="grid grid-cols-5 gap-2">
        {STUDENT_STEPS.map((s) => {
          const active = s.id === step;
          const done = s.id < step;
          return (
            <div key={s.id} className="flex flex-col items-center gap-1 text-center">
              <div
                className={`size-8 rounded-full flex items-center justify-center text-xs font-bold border ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary'
                    : done
                    ? 'bg-surface-highlight text-foreground border-border-strong'
                    : 'bg-surface text-foreground-muted border-border'
                }`}
              >
                {done ? <CheckCircle2 className="size-4" /> : s.id}
              </div>
              <span className="text-[11px] text-foreground-secondary hidden sm:block">{s.label}</span>
            </div>
          );
        })}
      </div>

      {submitError && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
          {submitError}
        </div>
      )}

      <Card className="p-6 sm:p-8 bg-surface border border-border space-y-6">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-foreground">Personal Information</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Full Legal Name</label>
                <Input value={form.fullName} onChange={(e) => update('fullName', e.target.value)} placeholder="Enter full name" />
                {errors.fullName && <p className="text-xs text-red-500 mt-1">{errors.fullName}</p>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-foreground-secondary block mb-1">Mobile Number</label>
                  <Input value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="10-digit Indian mobile" maxLength={10} />
                  {errors.phone && <p className="text-xs text-red-500 mt-1">{errors.phone}</p>}
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground-secondary block mb-1">Student City</label>
                  <Input value={form.city} onChange={(e) => update('city', e.target.value)} placeholder="e.g. Chennai, Pune, Kochi" />
                  {errors.city && <p className="text-xs text-red-500 mt-1">{errors.city}</p>}
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <BookOpen className="size-4 text-foreground-secondary" />
              <h2 className="text-lg font-bold text-foreground">Student &amp; Institution Profile</h2>
            </div>
            <p className="text-xs text-foreground-secondary">
              Institution name and course are recorded for academic continuity context only—institution prestige does not affect scoring.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Institution Name</label>
                <Input value={form.institutionName} onChange={(e) => update('institutionName', e.target.value)} placeholder="College or University name" />
                {errors.institutionName && <p className="text-xs text-red-500 mt-1">{errors.institutionName}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Institution Type</label>
                <select
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  value={form.institutionType}
                  onChange={(e) => update('institutionType', e.target.value as StudentApplicationFormData['institutionType'])}
                >
                  <option value="UNIVERSITY">University</option>
                  <option value="COLLEGE">College</option>
                  <option value="POLYTECHNIC">Polytechnic</option>
                  <option value="VOCATIONAL">Vocational Institute</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Course / Programme</label>
                <Input value={form.courseOrProgramme} onChange={(e) => update('courseOrProgramme', e.target.value)} placeholder="e.g. B.Tech CSE, B.Com" />
                {errors.courseOrProgramme && <p className="text-xs text-red-500 mt-1">{errors.courseOrProgramme}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Field of Study</label>
                <Input value={form.fieldOfStudy} onChange={(e) => update('fieldOfStudy', e.target.value)} placeholder="e.g. Computer Science, Commerce" />
                {errors.fieldOfStudy && <p className="text-xs text-red-500 mt-1">{errors.fieldOfStudy}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Current Year / Semester</label>
                <Input value={form.academicYearOrSemester} onChange={(e) => update('academicYearOrSemester', e.target.value)} placeholder="e.g. Year 2 / Sem 4" />
                {errors.academicYearOrSemester && <p className="text-xs text-red-500 mt-1">{errors.academicYearOrSemester}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Expected Graduation</label>
                <Input value={form.expectedGraduationMonthYear} onChange={(e) => update('expectedGraduationMonthYear', e.target.value)} placeholder="e.g. May 2027" />
                {errors.expectedGraduationMonthYear && <p className="text-xs text-red-500 mt-1">{errors.expectedGraduationMonthYear}</p>}
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Enrolment Status</label>
                <select
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  value={form.enrolmentStatus}
                  onChange={(e) => update('enrolmentStatus', e.target.value as StudentApplicationFormData['enrolmentStatus'])}
                >
                  <option value="FULL_TIME">Full-Time Enrolled</option>
                  <option value="PART_TIME">Part-Time Enrolled</option>
                  <option value="CONTINUING">Continuing / Distance</option>
                  <option value="UNAVAILABLE">Unavailable</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-foreground">Support, Stipend &amp; Optional Earnings</h2>
            <p className="text-xs text-foreground-secondary">
              Earned income is optional—students supported by scholarships, stipends, or family support are never penalized for ₹0 earned income. Select &quot;None&quot; if not applicable.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Scholarship */}
              <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-2">
                <span className="text-xs font-bold text-foreground block">Scholarship (Optional)</span>
                <select
                  className="w-full h-9 rounded-lg border border-border bg-background px-2 text-xs"
                  value={form.scholarshipFrequency}
                  onChange={(e) => {
                    const freq = e.target.value as SupportFrequency;
                    update('scholarshipFrequency', freq);
                    update('scholarshipStatus', freq === 'NONE' ? 'NONE' : 'ACTIVE');
                  }}
                >
                  <option value="NONE">None / Not Applicable</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="SEMESTER">Per Semester (÷6 mo)</option>
                  <option value="ANNUAL">Annual (÷12 mo)</option>
                </select>
                {form.scholarshipFrequency !== 'NONE' && (
                  <Input
                    type="number"
                    placeholder="Scholarship amount (₹)"
                    value={form.scholarshipAmount ?? ''}
                    onChange={(e) => update('scholarshipAmount', e.target.value ? Number(e.target.value) : null)}
                  />
                )}
              </div>

              {/* Stipend */}
              <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-2">
                <span className="text-xs font-bold text-foreground block">Academic / Research Stipend (Optional)</span>
                <select
                  className="w-full h-9 rounded-lg border border-border bg-background px-2 text-xs"
                  value={form.stipendFrequency}
                  onChange={(e) => update('stipendFrequency', e.target.value as SupportFrequency)}
                >
                  <option value="NONE">None / Not Applicable</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="SEMESTER">Per Semester (÷6 mo)</option>
                  <option value="ANNUAL">Annual (÷12 mo)</option>
                </select>
                {form.stipendFrequency !== 'NONE' && (
                  <Input
                    type="number"
                    placeholder="Stipend amount (₹)"
                    value={form.stipendAmount ?? ''}
                    onChange={(e) => update('stipendAmount', e.target.value ? Number(e.target.value) : null)}
                  />
                )}
              </div>

              {/* Internship / Part-time */}
              <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-2">
                <span className="text-xs font-bold text-foreground block">Internship / Part-Time Earnings (Optional)</span>
                <select
                  className="w-full h-9 rounded-lg border border-border bg-background px-2 text-xs"
                  value={form.internshipFrequency}
                  onChange={(e) => {
                    const freq = e.target.value as SupportFrequency;
                    update('internshipFrequency', freq);
                    update('internshipStatus', freq === 'NONE' ? 'NONE' : 'ACTIVE');
                  }}
                >
                  <option value="NONE">None / Not Applicable</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="ONE_TIME">One-Time</option>
                </select>
                {form.internshipFrequency !== 'NONE' && (
                  <Input
                    type="number"
                    placeholder="Internship earnings (₹)"
                    value={form.internshipAmount ?? ''}
                    onChange={(e) => update('internshipAmount', e.target.value ? Number(e.target.value) : null)}
                  />
                )}
              </div>

              {/* Family Support */}
              <div className="p-3 rounded-xl bg-surface-elevated border border-border space-y-2">
                <span className="text-xs font-bold text-foreground block">
                  Family Support (External Support, Not Earned Income)
                </span>
                <select
                  className="w-full h-9 rounded-lg border border-border bg-background px-2 text-xs"
                  value={form.familySupportFrequency}
                  onChange={(e) => update('familySupportFrequency', e.target.value as SupportFrequency)}
                >
                  <option value="NONE">None / Unavailable</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="SEMESTER">Per Semester (÷6 mo)</option>
                  <option value="ANNUAL">Annual (÷12 mo)</option>
                </select>
                {form.familySupportFrequency !== 'NONE' && (
                  <Input
                    type="number"
                    placeholder="Family support amount (₹)"
                    value={form.familySupportAmount ?? ''}
                    onChange={(e) => update('familySupportAmount', e.target.value ? Number(e.target.value) : null)}
                  />
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-surface-highlight border border-border text-xs flex flex-wrap gap-4 font-mono">
              <span>Normalized Support: ₹{monthlySupportTotal.toLocaleString('en-IN')}/mo</span>
              <span>Normalized Student Earnings: ₹{monthlyEarnedTotal.toLocaleString('en-IN')}/mo</span>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-foreground">Education, Living Costs &amp; Obligations</h2>
            <p className="text-xs text-foreground-secondary">
              Leave fields blank if unavailable—missing optional values such as liquid buffer are treated neutrally rather than penalized.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Monthly Education Expenses (₹)</label>
                <Input
                  type="number"
                  placeholder="Optional / Unavailable"
                  value={form.educationExpensesMonthly ?? ''}
                  onChange={(e) => update('educationExpensesMonthly', e.target.value ? Number(e.target.value) : null)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Monthly Living Expenses (₹)</label>
                <Input
                  type="number"
                  placeholder="Optional / Unavailable"
                  value={form.livingExpensesMonthly ?? ''}
                  onChange={(e) => update('livingExpensesMonthly', e.target.value ? Number(e.target.value) : null)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Existing Monthly Obligations (₹)</label>
                <Input
                  type="number"
                  placeholder="Optional / ₹0 if none"
                  value={form.existingObligationsMonthly ?? ''}
                  onChange={(e) => update('existingObligationsMonthly', e.target.value ? Number(e.target.value) : null)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Available Liquid Buffer (₹, Optional)</label>
                <Input
                  type="number"
                  placeholder="Optional / Leave blank if unavailable"
                  value={form.liquidBufferAmount ?? ''}
                  onChange={(e) => update('liquidBufferAmount', e.target.value ? Number(e.target.value) : null)}
                />
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-foreground">Purpose, Thin-File Status &amp; Granular Consent</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Requested Amount (₹)</label>
                <Input
                  type="number"
                  value={form.requestedAmount}
                  onChange={(e) => update('requestedAmount', Number(e.target.value))}
                />
                {errors.requestedAmount && <p className="text-xs text-red-500 mt-1">{errors.requestedAmount}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Purpose</label>
                <Input
                  value={form.purpose}
                  onChange={(e) => update('purpose', e.target.value)}
                  placeholder="e.g. Laptop, Hostel Deposit, Exam Fees"
                />
                {errors.purpose && <p className="text-xs text-red-500 mt-1">{errors.purpose}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Traditional Credit History Status</label>
                <select
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  value={form.thinFileStatus}
                  onChange={(e) => update('thinFileStatus', e.target.value as StudentApplicationFormData['thinFileStatus'])}
                >
                  <option value="NO_TRADITIONAL_CREDIT_HISTORY">No Traditional Credit History</option>
                  <option value="LIMITED_CREDIT_HISTORY">Limited Credit History</option>
                  <option value="HAS_CREDIT_HISTORY">Has Prior Credit History</option>
                  <option value="UNKNOWN">Unknown / Prefer Not to State</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-foreground-secondary block mb-1">Prior Small-Obligation Repayment (Optional)</label>
                <select
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  value={form.priorRepaymentExperience}
                  onChange={(e) =>
                    update('priorRepaymentExperience', e.target.value as StudentApplicationFormData['priorRepaymentExperience'])
                  }
                >
                  <option value="NONE">None (No prior obligations)</option>
                  <option value="ON_TIME">On-Time (Self-declared)</option>
                  <option value="OCCASIONAL_DELAY">Occasional Delay (Self-declared)</option>
                  <option value="UNAVAILABLE">Unavailable</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-border text-xs">
              <span className="font-semibold text-foreground block">Granular Consent Categories (Voluntary &amp; Revocable)</span>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.consentEducation}
                  onChange={(e) => update('consentEducation', e.target.checked)}
                />
                <span>Consent to evaluate declared education &amp; enrolment information (Required)</span>
              </label>
              {errors.consentEducation && <p className="text-xs text-red-500">{errors.consentEducation}</p>}

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.consentFinancialSupport}
                  onChange={(e) => update('consentFinancialSupport', e.target.checked)}
                />
                <span>Consent to evaluate scholarship, stipend &amp; declared financial support (Required)</span>
              </label>
              {errors.consentFinancialSupport && <p className="text-xs text-red-500">{errors.consentFinancialSupport}</p>}

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.consentEmploymentInternship}
                  onChange={(e) => update('consentEmploymentInternship', e.target.checked)}
                />
                <span>Optional: Consent to evaluate internship &amp; part-time earnings</span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.consentAlternativeEvidence}
                  onChange={(e) => update('consentAlternativeEvidence', e.target.checked)}
                />
                <span>Optional: Consent to include thin-file &amp; buffer demonstration evidence</span>
              </label>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-4 border-t border-border">
          {step > 1 ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setStep((s) => s - 1)} className="rounded-full gap-1.5">
              <ArrowLeft className="size-3.5" /> Back
            </Button>
          ) : (
            <Link href="/user/dashboard">
              <Button type="button" variant="outline" size="sm" className="rounded-full">
                Cancel
              </Button>
            </Link>
          )}

          {step < 5 ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (validateStep(step)) setStep((s) => s + 1);
              }}
              className="rounded-full gap-1.5"
            >
              Continue <ArrowRight className="size-3.5" />
            </Button>
          ) : (
            <Button type="button" size="sm" onClick={handleSubmit} className="rounded-full gap-1.5">
              Submit Student Evaluation <CheckCircle2 className="size-3.5" />
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
