// CREDORA Canonical Synthetic Seed Data
// All personas, platforms, financial signals, and assessments are 100% fictional
// Indian gig-worker demonstration scenarios. No real personal or financial data is used.

import type {
  BackendApplicantProfileResponse,
  BackendApplicationResponse,
  BackendAuditLogResponse,
  BackendConsentPreferences,
  BackendFinancialSignalResponse,
  BackendModelVersionResponse,
  BackendOperationalAlertResponse,
  BackendReviewOutcomeResponse,
} from '@/lib/api/types';
import { computeDemoPassphraseVerifier } from './auth';
import { createMultiSegmentSeedBundle } from './multiSegmentSeed';
import {
  DEMO_SCHEMA_VERSION,
  type CredoraDemoState,
  type DemoAssessmentRecord,
  type DemoConsentRecord,
  type DemoDailyActivityPoint,
  type DemoTelemetryObservation,
  type DemoUserRecord,
  type DemoWeeklyPayoutPoint,
} from './types';

const SEED_EPOCH = '2026-09-20T10:00:00.000Z';
const ILLUSTRATIVE_DISCLAIMER =
  'DEMONSTRATION ONLY: Illustrative synthetic credit assessment record for CREDORA prototype evaluation. Not produced by a live ML model, credit bureau, or production lending system.';

function buildDeterministicTelemetry(params: {
  id: string;
  applicationId: string;
  applicantProfileId: string;
  weeklyBaseInflow: number;
  workDaysPerWeek: number;
  platformName: string;
  hasMonsoonDip?: boolean;
  anchorDateIso?: string;
}): DemoTelemetryObservation {
  const anchor = new Date(params.anchorDateIso || '2026-09-19T12:00:00.000Z');
  const start = new Date(anchor);
  start.setUTCDate(start.getUTCDate() - 89);

  const weeklyPayouts: DemoWeeklyPayoutPoint[] = [];
  for (let i = 0; i < 13; i++) {
    const pDate = new Date(start);
    pDate.setUTCDate(pDate.getUTCDate() + i * 7);
    const cycleMod = ((i % 4) - 1.5) * 0.06;
    const dipFactor = params.hasMonsoonDip && (i === 4 || i === 8) ? 0.56 : 1.0;
    const netAmount = Math.max(1200, Math.round(params.weeklyBaseInflow * (1 + cycleMod) * dipFactor));
    const grossAmount = Math.round(netAmount * 1.15);

    weeklyPayouts.push({
      cycleIndex: i + 1,
      payoutTimestamp: `${pDate.toISOString().slice(0, 10)}T12:00:00.000Z`,
      netAmount,
      grossAmount,
      activeDays: params.workDaysPerWeek,
      platformName: params.platformName,
    });
  }

  const dailyActivity: DemoDailyActivityPoint[] = [];
  const dailyBase = Math.round(params.weeklyBaseInflow / Math.max(1, params.workDaysPerWeek));
  let activeDaysCount = 0;

  for (let d = 0; d < 90; d++) {
    const cur = new Date(start);
    cur.setUTCDate(cur.getUTCDate() + d);
    const dayOfWeek = cur.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isActive = params.workDaysPerWeek >= 6 ? dayOfWeek !== 2 : !isWeekend || dayOfWeek === 6;
    if (isActive) activeDaysCount++;

    const weekIdx = Math.floor(d / 7);
    const dipFactor = params.hasMonsoonDip && (weekIdx === 4 || weekIdx === 8) ? 0.56 : 1.0;
    const netEarnings = isActive
      ? Math.round(dailyBase * (isWeekend ? 0.85 : 1.05) * dipFactor)
      : 0;
    const grossEarnings = Math.round(netEarnings * 1.15);

    dailyActivity.push({
      date: cur.toISOString().slice(0, 10),
      hoursWorked: isActive ? (isWeekend ? 6.0 : 8.5) : 0,
      isActive,
      isWeekend,
      netEarnings,
      grossEarnings,
      platformFee: Math.max(0, grossEarnings - netEarnings),
    });
  }

  return {
    id: params.id,
    applicationId: params.applicationId,
    applicantProfileId: params.applicantProfileId,
    observedDays: 90,
    activeDays: activeDaysCount,
    workFrequencyPerWeek: params.workDaysPerWeek,
    platforms: [params.platformName],
    activeSignalGroups: ['GIG_PLATFORM', 'CASHFLOW_BUFFER', 'PAYMENT_DISCIPLINE'],
    weeklyPayouts,
    dailyActivity,
    observedPeriodStart: start.toISOString(),
    observedPeriodEnd: anchor.toISOString(),
    isDemo: true,
    createdAt: SEED_EPOCH,
  };
}

export function createCanonicalSeedState(nowIso: string = new Date().toISOString()): CredoraDemoState {
  const users: DemoUserRecord[] = [
    {
      id: 'USR-8910',
      email: 'arjun.verma@example.com',
      name: 'Arjun Verma',
      role: 'APPLICANT',
      city: 'Bengaluru, Karnataka',
      passphraseVerifier: computeDemoPassphraseVerifier('arjun.verma@example.com', 'Password123!'),
      isActive: true,
      isDemo: true,
      createdAt: '2024-08-15T09:00:00.000Z',
      updatedAt: SEED_EPOCH,
    },
    {
      id: 'USR-9021',
      email: 'sunita.devi@example.com',
      name: 'Sunita Devi',
      role: 'APPLICANT',
      city: 'Pune, Maharashtra',
      passphraseVerifier: computeDemoPassphraseVerifier('sunita.devi@example.com', 'Password123!'),
      isActive: true,
      isDemo: true,
      createdAt: '2025-07-10T10:00:00.000Z',
      updatedAt: SEED_EPOCH,
    },
    {
      id: 'USR-9104',
      email: 'm.rafiq@example.com',
      name: 'Mohammed Rafiq',
      role: 'APPLICANT',
      city: 'Hyderabad, Telangana',
      passphraseVerifier: computeDemoPassphraseVerifier('m.rafiq@example.com', 'Password123!'),
      isActive: true,
      isDemo: true,
      createdAt: '2024-11-02T11:30:00.000Z',
      updatedAt: SEED_EPOCH,
    },
    {
      id: 'USR-9289',
      email: 'ramesh.kumar@example.com',
      name: 'Ramesh Kumar',
      role: 'APPLICANT',
      city: 'Jaipur, Rajasthan',
      passphraseVerifier: computeDemoPassphraseVerifier('ramesh.kumar@example.com', 'Password123!'),
      isActive: true,
      isDemo: true,
      createdAt: '2024-03-19T08:15:00.000Z',
      updatedAt: SEED_EPOCH,
    },
    {
      id: 'USR-9340',
      email: 'deepa.sundaram@example.com',
      name: 'Deepa Sundaram',
      role: 'APPLICANT',
      city: 'Chennai, Tamil Nadu',
      passphraseVerifier: computeDemoPassphraseVerifier('deepa.sundaram@example.com', 'Password123!'),
      isActive: true,
      isDemo: true,
      createdAt: '2025-12-05T13:00:00.000Z',
      updatedAt: SEED_EPOCH,
    },
    {
      id: 'UW-402',
      email: 'reviewer@credora.internal',
      name: 'Priya Sharma',
      role: 'REVIEWER',
      city: 'Mumbai, Maharashtra',
      passphraseVerifier: computeDemoPassphraseVerifier('reviewer@credora.internal', 'Password123!'),
      isActive: true,
      isDemo: true,
      createdAt: '2024-01-10T08:00:00.000Z',
      updatedAt: SEED_EPOCH,
    },
  ];

  const applicantProfiles: BackendApplicantProfileResponse[] = [
    {
      id: 'PROF-8910',
      user_id: 'USR-8910',
      full_name: 'Arjun Verma',
      phone_number: '9845128910',
      city: 'Bengaluru, Karnataka',
      gig_work_type: 'Food & Quick Commerce Delivery',
      work_type: 'GIG_WORKER',
      years_working: 1.5,
      experience_months: 18,
      average_working_days: 26,
      average_working_days_per_week: 6,
      primary_income_source: 'Swiggy & Urban Company',
      declared_monthly_income: 55400,
      business_or_loan_purpose: 'Two-Wheeler EV Battery Upgrade',
      preferred_loan_purpose: 'Two-Wheeler EV Battery Upgrade',
      created_at: '2024-08-15T09:05:00.000Z',
      updatedAt: SEED_EPOCH,
    } as BackendApplicantProfileResponse & { updatedAt?: string },
    {
      id: 'PROF-9021',
      user_id: 'USR-9021',
      full_name: 'Sunita Devi',
      phone_number: '9712044102',
      city: 'Pune, Maharashtra',
      gig_work_type: 'On-Demand Home Services',
      work_type: 'GIG_WORKER',
      years_working: 1.2,
      experience_months: 14,
      average_working_days: 24,
      average_working_days_per_week: 6,
      primary_income_source: 'Urban Company',
      declared_monthly_income: 38000,
      business_or_loan_purpose: 'Home Salon Sterilization Equipment',
      preferred_loan_purpose: 'Home Salon Sterilization Equipment',
      created_at: '2025-07-10T10:15:00.000Z',
      updated_at: SEED_EPOCH,
    },
    {
      id: 'PROF-9104',
      user_id: 'USR-9104',
      full_name: 'Mohammed Rafiq',
      phone_number: '9901455901',
      city: 'Hyderabad, Telangana',
      gig_work_type: 'Ride Hailing & Logistics',
      work_type: 'DAILY_WAGE',
      years_working: 1.8,
      experience_months: 22,
      average_working_days: 25,
      average_working_days_per_week: 6,
      primary_income_source: 'Porter & Ola Auto',
      declared_monthly_income: 42000,
      business_or_loan_purpose: 'Three-Wheeler CNG Engine Overhaul',
      preferred_loan_purpose: 'Three-Wheeler CNG Engine Overhaul',
      created_at: '2024-11-02T11:40:00.000Z',
      updated_at: SEED_EPOCH,
    },
    {
      id: 'PROF-9289',
      user_id: 'USR-9289',
      full_name: 'Ramesh Kumar',
      phone_number: '9448133290',
      city: 'Jaipur, Rajasthan',
      gig_work_type: 'Informal Vendor & Micro-Retail',
      work_type: 'INFORMAL_VENDOR',
      years_working: 2.5,
      experience_months: 30,
      average_working_days: 27,
      average_working_days_per_week: 6,
      primary_income_source: 'UPI QR Merchant Cart',
      declared_monthly_income: 31000,
      business_or_loan_purpose: 'Daily Vegetable Cart Working Capital',
      preferred_loan_purpose: 'Daily Vegetable Cart Working Capital',
      created_at: '2024-03-19T08:30:00.000Z',
      updated_at: SEED_EPOCH,
    },
    {
      id: 'PROF-9340',
      user_id: 'USR-9340',
      full_name: 'Deepa Sundaram',
      phone_number: '9886211029',
      city: 'Chennai, Tamil Nadu',
      gig_work_type: 'Freelance Tailoring & Crafts',
      work_type: 'FREELANCER',
      years_working: 0.8,
      experience_months: 9,
      average_working_days: 22,
      average_working_days_per_week: 5,
      primary_income_source: 'Boutique & Meesho Local Orders',
      declared_monthly_income: 34000,
      business_or_loan_purpose: 'Boutique Tailoring Commercial Sewing Unit',
      preferred_loan_purpose: 'Boutique Tailoring Commercial Sewing Unit',
      created_at: '2025-12-05T13:15:00.000Z',
      updated_at: SEED_EPOCH,
    },
  ].map((p) => {
    const clean = { ...p } as BackendApplicantProfileResponse & { updatedAt?: string };
    if (!clean.updated_at) clean.updated_at = SEED_EPOCH;
    delete clean.updatedAt;
    return clean;
  });

  const applications: BackendApplicationResponse[] = [
    {
      id: 'APP-8012',
      applicant_profile_id: 'PROF-8910',
      requested_loan_amount: 35000,
      loan_purpose: 'Two-Wheeler EV Battery Upgrade',
      preferred_repayment_period: 12,
      status: 'ASSESSED',
      created_at: '2026-09-18T09:15:00.000Z',
      updated_at: '2026-09-18T10:30:00.000Z',
    },
    {
      id: 'APP-8320',
      applicant_profile_id: 'PROF-8910',
      requested_loan_amount: 45000,
      loan_purpose: 'Insulated Cargo Box & Smart Helmet Kit',
      preferred_repayment_period: 12,
      status: 'MANUAL_REVIEW',
      created_at: '2026-09-16T14:30:00.000Z',
      updated_at: '2026-09-17T11:20:00.000Z',
    },
    {
      id: 'APP-8401',
      applicant_profile_id: 'PROF-8910',
      requested_loan_amount: 25000,
      loan_purpose: 'Cold Storage Delivery Insulated Box',
      preferred_repayment_period: 9,
      status: 'UNDER_REVIEW',
      created_at: '2026-09-20T10:45:00.000Z',
      updated_at: '2026-09-20T10:45:00.000Z',
    },
    {
      id: 'APP-7649',
      applicant_profile_id: 'PROF-8910',
      requested_loan_amount: 15000,
      loan_purpose: 'Smartphone & Delivery Gear',
      preferred_repayment_period: 6,
      status: 'COMPLETED',
      created_at: '2026-08-10T14:20:00.000Z',
      updated_at: '2026-08-11T16:30:00.000Z',
    },
    {
      id: 'APP-8344',
      applicant_profile_id: 'PROF-9021',
      requested_loan_amount: 30000,
      loan_purpose: 'Home Salon Sterilization Equipment',
      preferred_repayment_period: 12,
      status: 'MANUAL_REVIEW',
      created_at: '2026-09-17T10:15:00.000Z',
      updated_at: '2026-09-17T10:15:00.000Z',
    },
    {
      id: 'APP-8356',
      applicant_profile_id: 'PROF-9104',
      requested_loan_amount: 40000,
      loan_purpose: 'Three-Wheeler CNG Engine Overhaul',
      preferred_repayment_period: 12,
      status: 'UNDER_REVIEW',
      created_at: '2026-09-18T16:00:00.000Z',
      updated_at: '2026-09-18T16:00:00.000Z',
    },
    {
      id: 'APP-8371',
      applicant_profile_id: 'PROF-9289',
      requested_loan_amount: 20000,
      loan_purpose: 'Daily Vegetable Cart Working Capital',
      preferred_repayment_period: 6,
      status: 'MANUAL_REVIEW',
      created_at: '2026-09-19T08:30:00.000Z',
      updated_at: '2026-09-19T08:30:00.000Z',
    },
    {
      id: 'APP-8389',
      applicant_profile_id: 'PROF-9340',
      requested_loan_amount: 35000,
      loan_purpose: 'Boutique Tailoring Commercial Sewing Unit',
      preferred_repayment_period: 12,
      status: 'SUBMITTED',
      created_at: '2026-09-19T13:45:00.000Z',
      updated_at: '2026-09-19T13:45:00.000Z',
    },
  ];

  const consents: DemoConsentRecord[] = [
    {
      id: 'CNS-8012-1',
      application_id: 'APP-8012',
      applicant_profile_id: 'PROF-8910',
      data_source: 'PLATFORM',
      purpose: 'Alternative gig-platform earnings and shock recovery demonstration (DPDP Act 2023)',
      granted: true,
      granted_at: '2026-09-18T09:14:00.000Z',
      revoked_at: null,
      created_at: '2026-09-18T09:14:00.000Z',
      updated_at: '2026-09-18T09:14:00.000Z',
      isDemo: true,
    },
    {
      id: 'CNS-8012-2',
      application_id: 'APP-8012',
      applicant_profile_id: 'PROF-8910',
      data_source: 'UTILITY',
      purpose: 'BBPS electricity, LPG, and telecom payment cadence demonstration',
      granted: true,
      granted_at: '2026-09-18T09:14:30.000Z',
      revoked_at: null,
      created_at: '2026-09-18T09:14:30.000Z',
      updated_at: '2026-09-18T09:14:30.000Z',
      isDemo: true,
    },
    {
      id: 'CNS-8320-1',
      application_id: 'APP-8320',
      applicant_profile_id: 'PROF-8910',
      data_source: 'PLATFORM',
      purpose: 'Multi-platform delivery telemetry verification',
      granted: true,
      granted_at: '2026-09-16T14:29:00.000Z',
      revoked_at: null,
      created_at: '2026-09-16T14:29:00.000Z',
      updated_at: '2026-09-16T14:29:00.000Z',
      isDemo: true,
    },
    {
      id: 'CNS-8344-1',
      application_id: 'APP-8344',
      applicant_profile_id: 'PROF-9021',
      data_source: 'PLATFORM',
      purpose: 'Home services platform payout cadence demonstration',
      granted: true,
      granted_at: '2026-09-17T10:14:00.000Z',
      revoked_at: null,
      created_at: '2026-09-17T10:14:00.000Z',
      updated_at: '2026-09-17T10:14:00.000Z',
      isDemo: true,
    },
    {
      id: 'CNS-8371-1',
      application_id: 'APP-8371',
      applicant_profile_id: 'PROF-9289',
      data_source: 'FINANCIAL_ACTIVITY',
      purpose: 'UPI QR merchant settlement regularity demonstration',
      granted: true,
      granted_at: '2026-09-19T08:29:00.000Z',
      revoked_at: null,
      created_at: '2026-09-19T08:29:00.000Z',
      updated_at: '2026-09-19T08:29:00.000Z',
      isDemo: true,
    },
    {
      id: 'CNS-8356-1',
      application_id: 'APP-8356',
      applicant_profile_id: 'PROF-9104',
      data_source: 'PLATFORM',
      purpose: 'Ride hailing and logistics payout cadence demonstration',
      granted: true,
      granted_at: '2026-09-18T15:59:00.000Z',
      revoked_at: null,
      created_at: '2026-09-18T15:59:00.000Z',
      updated_at: '2026-09-18T15:59:00.000Z',
      isDemo: true,
    },
    {
      id: 'CNS-8389-1',
      application_id: 'APP-8389',
      applicant_profile_id: 'PROF-9340',
      data_source: 'PLATFORM',
      purpose: 'Freelance tailoring and local order payout demonstration',
      granted: true,
      granted_at: '2026-09-19T13:44:00.000Z',
      revoked_at: null,
      created_at: '2026-09-19T13:44:00.000Z',
      updated_at: '2026-09-19T13:44:00.000Z',
      isDemo: true,
    },
  ];

  const consentPreferences: Record<string, BackendConsentPreferences> = {
    'USR-8910': {
      user_id: 'USR-8910',
      consent_benchmark: true,
      consent_realtime: true,
      consent_alerts: true,
      updated_at: SEED_EPOCH,
    },
    'USR-9021': {
      user_id: 'USR-9021',
      consent_benchmark: true,
      consent_realtime: false,
      consent_alerts: true,
      updated_at: SEED_EPOCH,
    },
    'USR-9104': {
      user_id: 'USR-9104',
      consent_benchmark: false,
      consent_realtime: false,
      consent_alerts: false,
      updated_at: SEED_EPOCH,
    },
    'USR-9289': {
      user_id: 'USR-9289',
      consent_benchmark: true,
      consent_realtime: true,
      consent_alerts: false,
      updated_at: SEED_EPOCH,
    },
    'USR-9340': {
      user_id: 'USR-9340',
      consent_benchmark: true,
      consent_realtime: false,
      consent_alerts: true,
      updated_at: SEED_EPOCH,
    },
  };

  const tel8012 = buildDeterministicTelemetry({
    id: 'TEL-8012',
    applicationId: 'APP-8012',
    applicantProfileId: 'PROF-8910',
    weeklyBaseInflow: 12800,
    workDaysPerWeek: 6,
    platformName: 'Swiggy',
    hasMonsoonDip: true,
  });

  const tel8320 = buildDeterministicTelemetry({
    id: 'TEL-8320',
    applicationId: 'APP-8320',
    applicantProfileId: 'PROF-8910',
    weeklyBaseInflow: 12200,
    workDaysPerWeek: 6,
    platformName: 'Swiggy & Urban Company',
    hasMonsoonDip: true,
  });

  const tel8344 = buildDeterministicTelemetry({
    id: 'TEL-8344',
    applicationId: 'APP-8344',
    applicantProfileId: 'PROF-9021',
    weeklyBaseInflow: 8800,
    workDaysPerWeek: 6,
    platformName: 'Urban Company',
  });

  const tel8371 = buildDeterministicTelemetry({
    id: 'TEL-8371',
    applicationId: 'APP-8371',
    applicantProfileId: 'PROF-9289',
    weeklyBaseInflow: 7200,
    workDaysPerWeek: 6,
    platformName: 'UPI QR Merchant',
  });

  const tel8356 = buildDeterministicTelemetry({
    id: 'TEL-8356',
    applicationId: 'APP-8356',
    applicantProfileId: 'PROF-9104',
    weeklyBaseInflow: 9700,
    workDaysPerWeek: 6,
    platformName: 'Porter & Ola Auto',
    hasMonsoonDip: true,
  });

  const tel8389 = buildDeterministicTelemetry({
    id: 'TEL-8389',
    applicationId: 'APP-8389',
    applicantProfileId: 'PROF-9340',
    weeklyBaseInflow: 7850,
    workDaysPerWeek: 5,
    platformName: 'Boutique & Meesho Local Orders',
  });

  const telemetryRecords: DemoTelemetryObservation[] = [
    tel8012,
    tel8320,
    tel8344,
    tel8371,
    tel8356,
    tel8389,
  ];

  const toSignalSeries = (obs: DemoTelemetryObservation) => ({
    observed_days: obs.observedDays,
    active_signal_groups: obs.activeSignalGroups,
    weekly_payouts: obs.weeklyPayouts.map((p) => ({
      cycle_index: p.cycleIndex,
      payout_timestamp: p.payoutTimestamp,
      net_amount: p.netAmount,
      gross_amount: p.grossAmount,
      active_days: p.activeDays,
    })),
    daily_activity: obs.dailyActivity.map((d) => ({
      date: d.date,
      hours_worked: d.hoursWorked,
      is_active: d.isActive,
      is_weekend: d.isWeekend,
      net_earnings: d.netEarnings,
      gross_earnings: d.grossEarnings,
      platform_fee: d.platformFee,
    })),
  });

  const financialSignals: BackendFinancialSignalResponse[] = [
    {
      id: 'SIG-8012',
      application_id: 'APP-8012',
      applicant_profile_id: 'PROF-8910',
      source: 'PLATFORM',
      average_income: 55400,
      median_income: 53000,
      income_volatility: 0.28,
      income_trend: 'volatile_stable',
      active_days: tel8012.activeDays,
      payment_regularity: 0.98,
      cashflow_buffer: 46900,
      existing_obligation: 8500,
      platform_rating: 4.85,
      repayment_reliability: 0.98,
      signal_metadata: {
        primary_platform: 'Swiggy',
        secondary_platform: 'Urban Company',
        typical_recovery_days: 10,
        is_demo: true,
      },
      telemetry_series: toSignalSeries(tel8012),
      measurement_period_start: tel8012.observedPeriodStart,
      measurement_period_end: tel8012.observedPeriodEnd,
      created_at: '2026-09-18T09:16:00.000Z',
    },
    {
      id: 'SIG-8320',
      application_id: 'APP-8320',
      applicant_profile_id: 'PROF-8910',
      source: 'PLATFORM',
      average_income: 52800,
      median_income: 50100,
      income_volatility: 0.34,
      income_trend: 'volatile_stable',
      active_days: tel8320.activeDays,
      payment_regularity: 0.96,
      cashflow_buffer: 42300,
      existing_obligation: 10500,
      platform_rating: 4.85,
      repayment_reliability: 0.96,
      signal_metadata: {
        primary_platform: 'Swiggy & Urban Company',
        typical_recovery_days: 12,
        is_demo: true,
      },
      telemetry_series: toSignalSeries(tel8320),
      measurement_period_start: tel8320.observedPeriodStart,
      measurement_period_end: tel8320.observedPeriodEnd,
      created_at: '2026-09-16T14:32:00.000Z',
    },
    {
      id: 'SIG-8344',
      application_id: 'APP-8344',
      applicant_profile_id: 'PROF-9021',
      source: 'PLATFORM',
      average_income: 38000,
      median_income: 36500,
      income_volatility: 0.24,
      income_trend: 'stable',
      active_days: tel8344.activeDays,
      payment_regularity: 0.94,
      cashflow_buffer: 29500,
      existing_obligation: 8500,
      platform_rating: 4.92,
      repayment_reliability: 0.94,
      signal_metadata: {
        primary_platform: 'Urban Company',
        typical_recovery_days: 11,
        is_demo: true,
      },
      telemetry_series: toSignalSeries(tel8344),
      measurement_period_start: tel8344.observedPeriodStart,
      measurement_period_end: tel8344.observedPeriodEnd,
      created_at: '2026-09-17T10:16:00.000Z',
    },
    {
      id: 'SIG-8371',
      application_id: 'APP-8371',
      applicant_profile_id: 'PROF-9289',
      source: 'FINANCIAL_ACTIVITY',
      average_income: 31000,
      median_income: 29800,
      income_volatility: 0.21,
      income_trend: 'stable',
      active_days: tel8371.activeDays,
      payment_regularity: 0.98,
      cashflow_buffer: 25000,
      existing_obligation: 6000,
      platform_rating: 4.8,
      repayment_reliability: 0.98,
      signal_metadata: {
        primary_platform: 'UPI QR Merchant',
        typical_recovery_days: 9,
        is_demo: true,
      },
      telemetry_series: toSignalSeries(tel8371),
      measurement_period_start: tel8371.observedPeriodStart,
      measurement_period_end: tel8371.observedPeriodEnd,
      created_at: '2026-09-19T08:32:00.000Z',
    },
    {
      id: 'SIG-8356',
      application_id: 'APP-8356',
      applicant_profile_id: 'PROF-9104',
      source: 'PLATFORM',
      average_income: 42000,
      median_income: 40200,
      income_volatility: 0.31,
      income_trend: 'volatile_stable',
      active_days: tel8356.activeDays,
      payment_regularity: 0.93,
      cashflow_buffer: 31000,
      existing_obligation: 11000,
      platform_rating: 4.76,
      repayment_reliability: 0.93,
      signal_metadata: {
        primary_platform: 'Porter & Ola Auto',
        typical_recovery_days: 12,
        is_demo: true,
      },
      telemetry_series: toSignalSeries(tel8356),
      measurement_period_start: tel8356.observedPeriodStart,
      measurement_period_end: tel8356.observedPeriodEnd,
      created_at: '2026-09-18T16:02:00.000Z',
    },
    {
      id: 'SIG-8389',
      application_id: 'APP-8389',
      applicant_profile_id: 'PROF-9340',
      source: 'PLATFORM',
      average_income: 34000,
      median_income: 32500,
      income_volatility: 0.25,
      income_trend: 'stable',
      active_days: tel8389.activeDays,
      payment_regularity: 0.95,
      cashflow_buffer: 26000,
      existing_obligation: 8000,
      platform_rating: 4.88,
      repayment_reliability: 0.95,
      signal_metadata: {
        primary_platform: 'Boutique & Meesho Local Orders',
        typical_recovery_days: 10,
        is_demo: true,
      },
      telemetry_series: toSignalSeries(tel8389),
      measurement_period_start: tel8389.observedPeriodStart,
      measurement_period_end: tel8389.observedPeriodEnd,
      created_at: '2026-09-19T13:47:00.000Z',
    },
  ];

  const assessments: DemoAssessmentRecord[] = [
    {
      id: 'EVA-8012',
      application_id: 'APP-8012',
      model_version_id: 'MV-240',
      credit_score: 742,
      score: 742,
      risk_probability: 0.21,
      risk_level: 'LOWER',
      confidence: 0.87,
      debt_to_income: 0.15,
      utilization: 0.24,
      income_stability: 0.72,
      repayment_reliability: 0.98,
      assessment_status: 'COMPLETED',
      model_name: 'CREDORA Deterministic Demo Rubric',
      model_version: 'demo-v1.0',
      key_factors: [
        '[Strength] Healthy Shock Rebound: Income shocks recover to baseline within 10-14 days.',
        '[Strength] Punctual Utility Cadence: 98% on-time BBPS bill settlement rate.',
        '[Attention] Rainy Season Variance: Temporary 35% weekly dip during heavy rain spells.',
      ],
      explanation: {
        is_insufficient_evidence: false,
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
        key_protective_factors: [
          {
            factor_name: 'Healthy Shock Rebound',
            technical_feature: 'feat_vol_recovery_rate',
            borrower_explanation: 'Income shocks recover to baseline within 10-14 days across observed dips.',
            impact_direction: 'associated with lower predicted risk',
            attribution_value: 0.42,
          },
          {
            factor_name: 'Punctual Utility & UPI Cadence',
            technical_feature: 'feat_pay_utility_cadence',
            borrower_explanation: '98% on-time settlement rate on electricity, LPG, and telecom bills.',
            impact_direction: 'associated with lower predicted risk',
            attribution_value: 0.35,
          },
        ],
        key_risk_factors: [
          {
            factor_name: 'Rainy Season Variance',
            technical_feature: 'feat_vol_seasonal_dip',
            borrower_explanation: 'Temporary 35% weekly dip during heavy rain spells; historically recovered.',
            impact_direction: 'associated with higher predicted risk',
            attribution_value: -0.15,
          },
        ],
        shap_values: [
          {
            feature: 'shock_recovery_rate',
            displayName: 'Income Rebound Velocity',
            contributionValue: 0.42,
            direction: 'POSITIVE',
            explanationText: 'Rebounds to baseline within 10 days after low-earning weeks.',
          },
          {
            feature: 'utility_punctuality',
            displayName: 'Utility Settlement Track Record',
            contributionValue: 0.35,
            direction: 'POSITIVE',
            explanationText: 'Consistent payment history across electricity, gas, and telecom.',
          },
          {
            feature: 'single_week_volatility',
            displayName: 'Seasonal Monsoon Volatility',
            contributionValue: -0.15,
            direction: 'NEGATIVE',
            explanationText: 'Seasonal weather fluctuations reduce weekly shifts temporarily.',
          },
        ],
        recommendations: [
          'Keep active platform payout accounts linked to maintain verified data coverage.',
          'Continue settling recurring BBPS utility bills ahead of due dates.',
        ],
      },
      assessed_at: '2026-09-18T10:30:00.000Z',
      created_at: '2026-09-18T10:30:00.000Z',
      isIllustrative: true,
      scoringMethod: 'ILLUSTRATIVE_SEED',
      disclaimer: ILLUSTRATIVE_DISCLAIMER,
      isDemo: true,
    },
    {
      id: 'EVA-8320',
      application_id: 'APP-8320',
      model_version_id: 'MV-240',
      credit_score: 698,
      score: 698,
      risk_probability: 0.38,
      risk_level: 'INSUFFICIENT',
      confidence: 0.74,
      debt_to_income: 0.2,
      utilization: 0.31,
      income_stability: 0.66,
      repayment_reliability: 0.96,
      assessment_status: 'MANUAL_REVIEW',
      model_name: 'CREDORA Deterministic Demo Rubric',
      model_version: 'demo-v1.0',
      key_factors: [
        '[Attention] Monsoon Variance Cross-Check: Secondary platform payout confirmation requested.',
      ],
      explanation: {
        is_insufficient_evidence: true,
        missing_signals: ['Recent 30-day secondary platform settlement'],
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
        shap_values: [
          {
            feature: 'secondary_platform_coverage',
            displayName: 'Secondary Platform Verification',
            contributionValue: -0.22,
            direction: 'NEGATIVE',
            explanationText: 'Additional 30-day settlement verification requested for reviewer sign-off.',
          },
        ],
      },
      assessed_at: '2026-09-16T15:00:00.000Z',
      created_at: '2026-09-16T15:00:00.000Z',
      isIllustrative: true,
      scoringMethod: 'ILLUSTRATIVE_SEED',
      disclaimer: ILLUSTRATIVE_DISCLAIMER,
      isDemo: true,
    },
    {
      id: 'EVA-7649',
      application_id: 'APP-7649',
      model_version_id: 'MV-240',
      credit_score: 728,
      score: 728,
      risk_probability: 0.24,
      risk_level: 'LOWER',
      confidence: 0.86,
      debt_to_income: 0.16,
      utilization: 0.22,
      income_stability: 0.76,
      repayment_reliability: 0.98,
      assessment_status: 'COMPLETED',
      model_name: 'CREDORA Deterministic Demo Rubric',
      model_version: 'demo-v1.0',
      explanation: {
        is_insufficient_evidence: false,
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      assessed_at: '2026-08-10T15:00:00.000Z',
      created_at: '2026-08-10T15:00:00.000Z',
      isIllustrative: true,
      scoringMethod: 'ILLUSTRATIVE_SEED',
      disclaimer: ILLUSTRATIVE_DISCLAIMER,
      isDemo: true,
    },
    {
      id: 'EVA-8344',
      application_id: 'APP-8344',
      model_version_id: 'MV-240',
      credit_score: 712,
      score: 712,
      risk_probability: 0.29,
      risk_level: 'MODERATE',
      confidence: 0.82,
      debt_to_income: 0.22,
      utilization: 0.28,
      income_stability: 0.76,
      repayment_reliability: 0.94,
      assessment_status: 'COMPLETED',
      model_name: 'CREDORA Deterministic Demo Rubric',
      model_version: 'demo-v1.0',
      explanation: {
        is_insufficient_evidence: false,
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      assessed_at: '2026-09-17T11:00:00.000Z',
      created_at: '2026-09-17T11:00:00.000Z',
      isIllustrative: true,
      scoringMethod: 'ILLUSTRATIVE_SEED',
      disclaimer: ILLUSTRATIVE_DISCLAIMER,
      isDemo: true,
    },
    {
      id: 'EVA-8371',
      application_id: 'APP-8371',
      model_version_id: 'MV-240',
      credit_score: 730,
      score: 730,
      risk_probability: 0.23,
      risk_level: 'LOWER',
      confidence: 0.86,
      debt_to_income: 0.19,
      utilization: 0.21,
      income_stability: 0.79,
      repayment_reliability: 0.98,
      assessment_status: 'COMPLETED',
      model_name: 'CREDORA Deterministic Demo Rubric',
      model_version: 'demo-v1.0',
      explanation: {
        is_insufficient_evidence: false,
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      assessed_at: '2026-09-19T09:00:00.000Z',
      created_at: '2026-09-19T09:00:00.000Z',
      isIllustrative: true,
      scoringMethod: 'ILLUSTRATIVE_SEED',
      disclaimer: ILLUSTRATIVE_DISCLAIMER,
      isDemo: true,
    },
  ];

  const reviews: BackendReviewOutcomeResponse[] = [
    {
      id: 'REV-8320',
      application_id: 'APP-8320',
      reviewer_id: 'UW-402',
      outcome: 'ESCALATED',
      notes:
        'Evaluating seasonal monsoon variance dip against secondary platform earnings. Requesting verification of recent UPI merchant settlements.',
      created_at: '2026-09-17T11:20:00.000Z',
      updated_at: '2026-09-17T11:20:00.000Z',
    },
    {
      id: 'REV-7649',
      application_id: 'APP-7649',
      reviewer_id: 'UW-402',
      outcome: 'REVIEWED',
      notes:
        'Reviewer verified 18-month Swiggy activity telemetry and 12-month BBPS utility clearance cadence. Classified as LOWER ESTIMATED RISK.',
      created_at: '2026-08-11T16:30:00.000Z',
      updated_at: '2026-08-11T16:30:00.000Z',
    },
  ];

  const operationalAlerts: BackendOperationalAlertResponse[] = [
    {
      id: 'ALT-901',
      alert_type: 'INSUFFICIENT_DATA_REVIEW',
      severity: 'WARNING',
      title: 'Monsoon Seasonal Volatility Pattern (Bengaluru Demo Cohort)',
      message:
        'Synthetic delivery inflows reflect a temporary 35% dip in Week 5 and Week 9 with 10-day recovery. Review context before classifying as distress.',
      status: 'OPEN',
      application_id: 'APP-8320',
      assessment_id: 'EVA-8320',
      alert_metadata: { city: 'Bengaluru', is_demo: true },
      created_at: '2026-09-19T14:00:00.000Z',
      resolved_at: null,
    },
    {
      id: 'ALT-902',
      alert_type: 'SYSTEM_HEALTH',
      severity: 'INFO',
      title: 'CREDORA Local Demo Infrastructure Active',
      message:
        'All synthetic gig-worker profiles, consent records, and 90-day telemetry observations are persisted locally in browser storage.',
      status: 'OPEN',
      application_id: null,
      assessment_id: null,
      alert_metadata: { is_demo: true },
      created_at: '2026-09-20T09:00:00.000Z',
      resolved_at: null,
    },
  ];

  const modelVersions: BackendModelVersionResponse[] = [
    {
      id: 'MV-240',
      model_name: 'credora-deterministic-demo-rubric',
      version: '1.0-demo',
      algorithm: 'Deterministic Rule-Based Demonstration (No Live ML)',
      description:
        'Illustrative rule-based scoring rubric modeling income volatility, shock recovery, and obligation ratios for hackathon demonstration.',
      is_active: true,
      created_at: '2026-09-01T00:00:00.000Z',
      updated_at: SEED_EPOCH,
    },
    {
      id: 'MV-100',
      model_name: 'credora-baseline-rubric',
      version: '0.9-demo',
      algorithm: 'Baseline Threshold Demonstration',
      description: 'Legacy baseline threshold reference for comparison.',
      is_active: false,
      created_at: '2026-08-01T00:00:00.000Z',
      updated_at: '2026-08-01T00:00:00.000Z',
    },
  ];

  const auditLogs: BackendAuditLogResponse[] = [
    {
      id: 'AUD-20260920-0001',
      created_at: '2026-09-20T10:45:00.000Z',
      timestamp: '2026-09-20T10:45:00.000Z',
      action: 'APPLICATION_CREATED',
      entity_type: 'APPLICATION',
      entity_id: 'APP-8401',
      user_id: 'USR-8910',
      application_id: 'APP-8401',
      actor_role: 'APPLICANT',
      outcome: 'SUCCESS',
      metadata: { purpose: 'Cold Storage Delivery Insulated Box', is_demo: true },
    },
    {
      id: 'AUD-20260918-0002',
      created_at: '2026-09-18T10:30:00.000Z',
      timestamp: '2026-09-18T10:30:00.000Z',
      action: 'ASSESSMENT_RECORDED',
      entity_type: 'ASSESSMENT',
      entity_id: 'EVA-8012',
      user_id: 'USR-8910',
      application_id: 'APP-8012',
      actor_role: 'SYSTEM',
      outcome: 'SUCCESS',
      metadata: { scoring_method: 'ILLUSTRATIVE_SEED', is_demo: true },
    },
    {
      id: 'AUD-20260917-0003',
      created_at: '2026-09-17T11:20:00.000Z',
      timestamp: '2026-09-17T11:20:00.000Z',
      action: 'REVIEW_RECORDED',
      entity_type: 'REVIEW',
      entity_id: 'REV-8320',
      user_id: 'UW-402',
      application_id: 'APP-8320',
      actor_role: 'REVIEWER',
      outcome: 'ESCALATED',
      metadata: { is_demo: true },
    },
  ];

  const ext = createMultiSegmentSeedBundle();
  const allUsers = [
    ...users.map((u) => ({
      ...u,
      applicantSegment: u.role === 'APPLICANT' ? ('GIG_WORKER' as const) : undefined,
    })),
    ...ext.users,
  ];
  const allProfiles = [
    ...applicantProfiles.map((p) => ({
      ...p,
      applicant_segment: 'GIG_WORKER' as const,
    })),
    ...ext.applicantProfiles,
  ];
  const allApplications = [...applications, ...ext.applications];
  const allConsents = [...consents, ...ext.consents];
  const allConsentPrefs = { ...consentPreferences, ...ext.consentPreferences };
  const allSignals = [...financialSignals, ...ext.financialSignals];
  const allAssessments = [
    ...assessments.map((a) => ({
      ...a,
      applicantSegment: 'GIG_WORKER' as const,
    })),
    ...ext.assessments,
  ];

  return {
    metadata: {
      schemaVersion: DEMO_SCHEMA_VERSION,
      initializedAt: nowIso,
      lastUpdatedAt: nowIso,
      lastResetAt: null,
      demoNotice:
        'CREDORA Demo Store: All users, student/gig-worker financials, telemetry, and assessments are synthetic.',
      seedRecordCounts: {
        users: allUsers.length,
        profiles: allProfiles.length,
        applications: allApplications.length,
      },
    },
    users: allUsers,
    activeSessionUserId: null,
    applicantProfiles: allProfiles,
    studentProfiles: ext.studentProfiles,
    studentEvidenceRecords: ext.studentEvidenceRecords,
    thinFileDeclarations: ext.thinFileDeclarations,
    applications: allApplications,
    consents: allConsents,
    consentPreferences: allConsentPrefs,
    financialSignals: allSignals,
    telemetryRecords,
    assessments: allAssessments,
    reviews,
    operationalAlerts,
    modelVersions,
    auditLogs,
  };
}
