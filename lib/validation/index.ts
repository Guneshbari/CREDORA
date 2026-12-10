// CREDORA Validation Schemas
// Shared Zod schemas for application intake, validation, and underwriter reviews

import { z } from 'zod';

export const EmploymentTypeSchema = z.enum([
  'GIG_WORKER',
  'INFORMAL_VENDOR',
  'FREELANCER',
  'DAILY_WAGE',
]);

export const IncomeFrequencySchema = z.enum([
  'daily',
  'weekly',
  'irregular',
  'monthly',
]);

// Step-by-step New Application Schema
export const ApplicationFormSchema = z.object({
  // 1. Personal Profile
  fullName: z
    .string()
    .min(3, 'Full name must be at least 3 characters')
    .max(80, 'Full name cannot exceed 80 characters'),
  phone: z
    .string()
    .regex(/^[6-9]\d{9}$/, 'Please enter a valid 10-digit Indian mobile number'),
  city: z
    .string()
    .min(2, 'City is required'),

  // 2. Work & Platform Details
  employmentType: EmploymentTypeSchema,
  primaryPlatform: z
    .string()
    .min(2, 'Platform or trade name is required (e.g. Zomato, Swiggy, Urban Company, Local Shop)'),
  tenureMonths: z
    .number()
    .min(1, 'Tenure must be at least 1 month')
    .max(360, 'Invalid tenure duration'),

  // 3. Volatility-Aware Inflow Signals
  incomeFrequency: IncomeFrequencySchema,
  averageMonthlyIncome: z
    .number()
    .min(5000, 'Average monthly inflow must be at least ₹5,000')
    .max(500000, 'Amount exceeds prototype intake limits'),
  lowestMonthIncome: z
    .number()
    .min(0, 'Lowest month income cannot be negative'),
  typicalRecoveryDays: z
    .number()
    .min(1, 'Recovery period must be at least 1 day')
    .max(60, 'Maximum recovery window is 60 days'),

  // 4. Obligations
  monthlyRent: z.number().min(0, 'Rent cannot be negative'),
  utilityExpenses: z.number().min(0, 'Utility expenses cannot be negative'),
  existingEmiObligations: z.number().min(0, 'Existing EMIs cannot be negative'),

  // 5. Purpose & Consent
  requestedAmount: z
    .number()
    .min(5000, 'Minimum requested amount is ₹5,000')
    .max(200000, 'Maximum evaluation cap is ₹2,00,000'),
  purpose: z
    .string()
    .min(3, 'Please describe the intended purpose (e.g., Vehicle repair, inventory purchase)'),
  consentGiven: z
    .boolean()
    .refine((val) => val === true, 'You must provide consent for alternative data assessment'),
});

export type ApplicationFormData = z.infer<typeof ApplicationFormSchema>;

// Underwriter Human Review Schema
export const UnderwriterReviewSchema = z.object({
  action: z.enum(['REQUEST_VERIFICATION', 'MANUAL_REVIEW', 'RECORD_OUTCOME']),
  decisionNotes: z
    .string()
    .min(10, 'Review rationale must be at least 10 characters'),
  verificationItems: z
    .array(z.string())
    .optional(),
  overrideRiskLevel: z
    .enum([
      'LOWER_ESTIMATED RISK',
      'MODERATE_ESTIMATED RISK',
      'HIGHER_ESTIMATED RISK',
      'INSUFFICIENT_EVIDENCE_MANUAL_REVIEW',
    ])
    .optional(),
});

export type UnderwriterReviewInput = z.infer<typeof UnderwriterReviewSchema>;

// =========================================================================
// Multi-Segment Thin-File & Student Schemas
// =========================================================================

export const ApplicantSegmentSchema = z.enum(['STUDENT', 'GIG_WORKER']);

export const SupportFrequencySchema = z.enum([
  'MONTHLY',
  'SEMESTER',
  'ANNUAL',
  'ONE_TIME',
  'NONE',
]);

export const ThinFileStatusSchema = z.enum([
  'NO_TRADITIONAL_CREDIT_HISTORY',
  'LIMITED_CREDIT_HISTORY',
  'UNKNOWN',
  'HAS_CREDIT_HISTORY',
]);

export function normalizeToMonthlyAmount(
  amount: number | null | undefined,
  frequency: z.infer<typeof SupportFrequencySchema>
): number {
  if (amount === null || amount === undefined || !Number.isFinite(amount) || amount <= 0) {
    return 0;
  }
  switch (frequency) {
    case 'MONTHLY':
      return Math.round(amount);
    case 'SEMESTER':
      return Math.round(amount / 6);
    case 'ANNUAL':
      return Math.round(amount / 12);
    case 'ONE_TIME':
      return Math.round(amount / 12);
    case 'NONE':
    default:
      return 0;
  }
}

export const StudentApplicationFormSchema = z.object({
  // 1. Personal Information
  fullName: z
    .string()
    .min(3, 'Full name must be at least 3 characters')
    .max(80, 'Full name cannot exceed 80 characters'),
  phone: z
    .string()
    .regex(/^[6-9]\d{9}$/, 'Please enter a valid 10-digit Indian mobile number'),
  city: z.string().min(2, 'City is required'),

  // 2. Student & Institution Profile
  institutionName: z.string().min(2, 'Institution name is required'),
  institutionType: z.enum(['UNIVERSITY', 'COLLEGE', 'POLYTECHNIC', 'VOCATIONAL', 'OTHER']),
  courseOrProgramme: z.string().min(2, 'Course or programme is required'),
  fieldOfStudy: z.string().min(2, 'Field of study is required'),
  academicYearOrSemester: z.string().min(1, 'Current year or semester is required'),
  expectedGraduationMonthYear: z.string().min(4, 'Expected graduation (e.g. May 2027) is required'),
  enrolmentStatus: z.enum(['FULL_TIME', 'PART_TIME', 'CONTINUING', 'UNAVAILABLE']),

  // 3. Support, Stipend & Student Earnings (none/unavailable allowed)
  scholarshipStatus: z.enum(['ACTIVE', 'NONE', 'PENDING', 'UNAVAILABLE']),
  scholarshipAmount: z.number().min(0, 'Scholarship amount cannot be negative').nullable(),
  scholarshipFrequency: SupportFrequencySchema,
  scholarshipDurationMonths: z.number().min(0).max(60).nullable(),
  scholarshipSource: z.string().max(120).optional(),

  stipendAmount: z.number().min(0, 'Stipend amount cannot be negative').nullable(),
  stipendFrequency: SupportFrequencySchema,
  stipendDurationMonths: z.number().min(0).max(60).nullable(),
  stipendSource: z.string().max(120).optional(),

  internshipStatus: z.enum(['ACTIVE', 'COMPLETED', 'NONE', 'UNAVAILABLE']),
  internshipAmount: z.number().min(0, 'Internship amount cannot be negative').nullable(),
  internshipFrequency: SupportFrequencySchema,
  internshipSource: z.string().max(120).optional(),

  partTimeStatus: z.enum(['ACTIVE', 'NONE', 'UNAVAILABLE']),
  partTimeAmount: z.number().min(0, 'Part-time earnings cannot be negative').nullable(),
  partTimeFrequency: SupportFrequencySchema,
  partTimeSource: z.string().max(120).optional(),

  familySupportAmount: z.number().min(0, 'Family support cannot be negative').nullable(),
  familySupportFrequency: SupportFrequencySchema,

  otherSupportAmount: z.number().min(0, 'Other support cannot be negative').nullable(),
  otherSupportFrequency: SupportFrequencySchema,
  otherSupportCategory: z.string().max(120).optional(),

  // 4. Expenses, Obligations & Optional Buffer
  educationExpensesMonthly: z.number().min(0, 'Education expenses cannot be negative').nullable(),
  livingExpensesMonthly: z.number().min(0, 'Living expenses cannot be negative').nullable(),
  existingObligationsMonthly: z.number().min(0, 'Existing obligations cannot be negative').nullable(),
  liquidBufferAmount: z.number().min(0, 'Liquid buffer cannot be negative').nullable(),

  // 5. Purpose, Thin-File Declaration & Granular Consent
  requestedAmount: z
    .number()
    .min(5000, 'Minimum requested amount is ₹5,000')
    .max(200000, 'Maximum evaluation cap is ₹2,00,000'),
  purpose: z
    .string()
    .min(3, 'Please describe the intended purpose (e.g. Laptop, Exam Fees, Hostel Deposit)'),
  thinFileStatus: ThinFileStatusSchema,
  hasPriorCreditAccounts: z.boolean().nullable(),
  creditHistoryDurationMonths: z.number().min(0).max(240).nullable(),
  priorRepaymentExperience: z.enum(['ON_TIME', 'OCCASIONAL_DELAY', 'NONE', 'UNAVAILABLE']),
  consentEducation: z.boolean().refine((v) => v === true, 'Education information consent is required'),
  consentFinancialSupport: z.boolean().refine((v) => v === true, 'Financial support consent is required'),
  consentEmploymentInternship: z.boolean(),
  consentAlternativeEvidence: z.boolean(),
});

export type StudentApplicationFormData = z.infer<typeof StudentApplicationFormSchema>;
