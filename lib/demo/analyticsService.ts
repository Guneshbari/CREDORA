// CREDORA Portfolio Analytics Aggregation Service
// Computes real-time portfolio metrics, score distributions, monthly volumes, and sector risks
// directly from the centralized persistent demo store. Handles empty datasets safely.

import type {
  BackendPortfolioAnalytics,
  BackendScoreBucket,
  BackendSectorRiskItem,
  PortfolioAnalyticsQueryParams,
} from '@/lib/api/types';
import {
  getApplicantProfiles,
  getApplicantSegmentByProfileId,
  getApplications,
  getConsentsByApplication,
  getLatestAssessmentByApplication,
  getStudentEvidenceByApplication,
  getThinFileDeclaration,
} from './selectors';

const SCORE_BUCKETS_TEMPLATE: Array<{
  range: string;
  label: string;
  min: number;
  max: number;
  riskTier: string;
}> = [
  { range: '800–850', label: 'Exceptional Resilience', min: 800, max: 850, riskTier: 'LOWER' },
  { range: '740–799', label: 'Strong Shock Recovery', min: 740, max: 799, riskTier: 'LOWER' },
  { range: '680–739', label: 'Moderate Cyclical Variance', min: 680, max: 739, riskTier: 'MODERATE' },
  { range: '600–679', label: 'Elevated Income Volatility', min: 600, max: 679, riskTier: 'HIGHER' },
  { range: '< 600', label: 'Insufficient Evidence / High Volatility', min: 0, max: 599, riskTier: 'INSUFFICIENT' },
];

function toSectorKey(workType?: string | null, gigType?: string | null): string {
  const combined = `${workType || ''} ${gigType || ''}`.toUpperCase();
  if (combined.includes('STUDENT')) return 'STUDENT';
  if (combined.includes('DELIVERY') || combined.includes('COMMERCE')) return 'DELIVERY';
  if (combined.includes('RIDE') || combined.includes('LOGISTICS') || combined.includes('AUTO')) return 'MOBILITY';
  if (combined.includes('SALON') || combined.includes('HOME')) return 'HOME_SERVICES';
  if (combined.includes('VENDOR') || combined.includes('RETAIL')) return 'RETAIL_COMMERCE';
  if (combined.includes('FREELANCE') || combined.includes('TAILOR')) return 'FREELANCE_CREATIVE';
  return 'GIG_WORKER';
}

function formatMonthLabel(isoDate: string): { sortKey: string; label: string } {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    return { sortKey: '0000-00', label: 'Unknown' };
  }
  const year = d.getUTCFullYear();
  const monthIdx = d.getUTCMonth();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    sortKey: `${year}-${String(monthIdx + 1).padStart(2, '0')}`,
    label: `${monthNames[monthIdx]} ${year}`,
  };
}

export function computePortfolioAnalytics(
  params?: PortfolioAnalyticsQueryParams
): BackendPortfolioAnalytics {
  let apps = getApplications();

  if (params?.start_date) {
    const startTs = new Date(params.start_date).getTime();
    if (!Number.isNaN(startTs)) {
      apps = apps.filter((a) => new Date(a.created_at).getTime() >= startTs);
    }
  }
  if (params?.end_date) {
    const endDate = new Date(params.end_date);
    endDate.setUTCHours(23, 59, 59, 999);
    const endTs = endDate.getTime();
    if (!Number.isNaN(endTs)) {
      apps = apps.filter((a) => new Date(a.created_at).getTime() <= endTs);
    }
  }

  const profiles = getApplicantProfiles();
  const profileMap = new Map(profiles.map((p) => [p.id, p]));

  const statusDist: Record<string, number> = {};
  const riskDist: Record<string, number> = {
    LOWER: 0,
    MODERATE: 0,
    HIGHER: 0,
    INSUFFICIENT: 0,
  };

  let scoreSum = 0;
  let scoreCount = 0;
  let riskProbSum = 0;
  let riskProbCount = 0;
  let totalAssessments = 0;

  const bucketCounts = SCORE_BUCKETS_TEMPLATE.map(() => 0);
  const monthlyMap = new Map<string, { label: string; count: number; scoreSum: number; scoreCount: number }>();
  const sectorMap = new Map<string, BackendSectorRiskItem>();

  const studentProfileIds = new Set<string>();
  const gigProfileIds = new Set<string>();
  let studentApps = 0;
  let gigApps = 0;
  let studentAssessed = 0;
  let gigAssessed = 0;
  let studentInsufficient = 0;
  let gigInsufficient = 0;
  const thinFileDist: Record<string, number> = {
    NO_TRADITIONAL_CREDIT_HISTORY: 0,
    LIMITED_CREDIT_HISTORY: 0,
    HAS_CREDIT_HISTORY: 0,
    UNKNOWN: 0,
  };
  const evidenceSourceDist: Record<string, number> = {};

  for (const app of apps) {
    statusDist[app.status] = (statusDist[app.status] || 0) + 1;

    const latestAssessment = getLatestAssessmentByApplication(app.id);
    const profile = profileMap.get(app.applicant_profile_id);
    const segment = getApplicantSegmentByProfileId(app.applicant_profile_id);
    const sectorKey = toSectorKey(profile?.work_type, profile?.gig_work_type);

    if (segment === 'STUDENT') {
      studentProfileIds.add(app.applicant_profile_id);
      studentApps += 1;
      const evd = getStudentEvidenceByApplication(app.id);
      if (evd) {
        if (evd.scholarshipAvailability === 'AVAILABLE') {
          evidenceSourceDist[evd.scholarshipProvenance] =
            (evidenceSourceDist[evd.scholarshipProvenance] || 0) + 1;
        }
        if (evd.stipendAvailability === 'AVAILABLE') {
          evidenceSourceDist[evd.stipendProvenance] =
            (evidenceSourceDist[evd.stipendProvenance] || 0) + 1;
        }
        if (evd.familySupportAvailability === 'AVAILABLE') {
          evidenceSourceDist[evd.familySupportProvenance] =
            (evidenceSourceDist[evd.familySupportProvenance] || 0) + 1;
        }
      }
    } else {
      gigProfileIds.add(app.applicant_profile_id);
      gigApps += 1;
      const appConsents = getConsentsByApplication(app.id);
      if (appConsents.length > 0) {
        evidenceSourceDist['SIMULATED_OBSERVATION'] =
          (evidenceSourceDist['SIMULATED_OBSERVATION'] || 0) + 1;
      }
    }

    const thinDecl =
      getThinFileDeclaration(app.id) || getThinFileDeclaration(app.applicant_profile_id);
    const thinKey =
      thinDecl?.thinFileStatus ||
      latestAssessment?.thinFileStatus ||
      (segment === 'STUDENT' ? 'NO_TRADITIONAL_CREDIT_HISTORY' : 'UNKNOWN');
    thinFileDist[thinKey] = (thinFileDist[thinKey] || 0) + 1;

    if (!sectorMap.has(sectorKey)) {
      sectorMap.set(sectorKey, {
        sector: sectorKey,
        lower_risk: 0,
        moderate_risk: 0,
        higher_risk: 0,
        manual_review: 0,
        total: 0,
      });
    }
    const sectorEntry = sectorMap.get(sectorKey)!;
    sectorEntry.total += 1;

    const monthInfo = formatMonthLabel(app.created_at);
    if (!monthlyMap.has(monthInfo.sortKey)) {
      monthlyMap.set(monthInfo.sortKey, {
        label: monthInfo.label,
        count: 0,
        scoreSum: 0,
        scoreCount: 0,
      });
    }
    const monthEntry = monthlyMap.get(monthInfo.sortKey)!;
    monthEntry.count += 1;

    if (latestAssessment) {
      totalAssessments += 1;
      const tier = (latestAssessment.risk_level || 'INSUFFICIENT').toUpperCase();
      riskDist[tier] = (riskDist[tier] || 0) + 1;

      if (segment === 'STUDENT') {
        studentAssessed += 1;
        if (tier === 'INSUFFICIENT') studentInsufficient += 1;
      } else {
        gigAssessed += 1;
        if (tier === 'INSUFFICIENT') gigInsufficient += 1;
      }

      if (tier === 'LOWER') sectorEntry.lower_risk += 1;
      else if (tier === 'MODERATE') sectorEntry.moderate_risk += 1;
      else if (tier === 'HIGHER') sectorEntry.higher_risk += 1;
      else sectorEntry.manual_review += 1;

      const numericScore =
        latestAssessment.score ?? latestAssessment.credit_score ?? null;
      if (numericScore !== null && numericScore !== undefined) {
        const s = Number(numericScore);
        if (Number.isFinite(s)) {
          scoreSum += s;
          scoreCount += 1;
          monthEntry.scoreSum += s;
          monthEntry.scoreCount += 1;

          const bIdx = SCORE_BUCKETS_TEMPLATE.findIndex((b) => s >= b.min && s <= b.max);
          if (bIdx >= 0) bucketCounts[bIdx] += 1;
        }
      } else {
        bucketCounts[4] += 1; // < 600 / Insufficient bucket
      }

      if (latestAssessment.risk_probability !== null && latestAssessment.risk_probability !== undefined) {
        const rp = Number(latestAssessment.risk_probability);
        if (Number.isFinite(rp)) {
          riskProbSum += rp;
          riskProbCount += 1;
        }
      }
    } else {
      riskDist['INSUFFICIENT'] += 1;
      sectorEntry.manual_review += 1;
      bucketCounts[4] += 1;
    }
  }

  const totalApps = apps.length;
  const scoreDistribution: BackendScoreBucket[] = SCORE_BUCKETS_TEMPLATE.map((b, idx) => ({
    range: b.range,
    label: b.label,
    count: bucketCounts[idx],
    percentage: totalApps > 0 ? Number(((bucketCounts[idx] / totalApps) * 100).toFixed(1)) : 0,
    risk_tier: b.riskTier,
  }));

  const monthlyVolume = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, val]) => ({
      month: val.label,
      count: val.count,
      avg_score: val.scoreCount > 0 ? Math.round(val.scoreSum / val.scoreCount) : null,
    }));

  const assessedApps = statusDist['ASSESSED'] || 0;
  const manualReviewApps = statusDist['MANUAL_REVIEW'] || 0;
  const completedApps = statusDist['COMPLETED'] || 0;
  const completionRate =
    totalApps > 0 ? Number(((totalAssessments / totalApps) * 100).toFixed(1)) : 0;

  return {
    total_applications: totalApps,
    total_applicants: new Set(apps.map((a) => a.applicant_profile_id)).size,
    status_distribution: statusDist,
    risk_distribution: riskDist,
    average_credit_score: scoreCount > 0 ? Math.round(scoreSum / scoreCount) : null,
    average_risk_probability:
      riskProbCount > 0 ? Number((riskProbSum / riskProbCount).toFixed(3)) : null,
    assessment_completion_rate: completionRate,
    total_assessments: totalAssessments,
    assessed_applications: assessedApps,
    manual_review_applications: manualReviewApps,
    completed_applications: completedApps,
    score_distribution: scoreDistribution,
    monthly_volume: monthlyVolume,
    sector_risk: Array.from(sectorMap.values()),
    segment_breakdown: {
      student_applicants: studentProfileIds.size,
      gig_worker_applicants: gigProfileIds.size,
      student_applications: studentApps,
      gig_worker_applications: gigApps,
      student_completion_rate:
        studentApps > 0 ? Number(((studentAssessed / studentApps) * 100).toFixed(1)) : 0,
      gig_worker_completion_rate:
        gigApps > 0 ? Number(((gigAssessed / gigApps) * 100).toFixed(1)) : 0,
      student_insufficient_rate:
        studentApps > 0 ? Number(((studentInsufficient / studentApps) * 100).toFixed(1)) : 0,
      gig_worker_insufficient_rate:
        gigApps > 0 ? Number(((gigInsufficient / gigApps) * 100).toFixed(1)) : 0,
    },
    thin_file_distribution: thinFileDist,
    evidence_source_distribution: evidenceSourceDist,
  };
}
