'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  FileText,
  PlusCircle,
  BarChart3,
  Sparkles,
  User,
  History,
  LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/components/auth/AuthContext';
import { getSegmentNavigationLabels } from '@/lib/auth/accessControl';
import { api } from '@/lib/api';

interface NavLinkItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  highlight?: boolean;
}

interface SidebarProps {
  portal: 'user' | 'admin';
}

export function Sidebar({ portal }: SidebarProps) {
  const pathname = usePathname();
  const { user, role, applicantSegment } = useAuth();
  const userRole = (user?.role || role)?.toUpperCase();
  const effectivePortal = userRole === 'APPLICANT' ? 'user' : userRole === 'REVIEWER' || userRole === 'ADMIN' ? 'admin' : portal;
  const segLabels = getSegmentNavigationLabels(effectivePortal === 'user' ? applicantSegment : null);

  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [latestAppId, setLatestAppId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    if (effectivePortal === 'admin') {
      const fetchPendingCount = async () => {
        try {
          const rawApps = await api.getApplications();
          if (isMounted && rawApps) {
            const pending = rawApps.filter(
              (app) =>
                app.status === 'MANUAL_REVIEW' ||
                app.status === 'UNDER_REVIEW' ||
                app.status === 'SUBMITTED'
            ).length;
            setPendingCount(pending);
          }
        } catch (err) {
          // Non-blocking for navigation rail
          console.warn('Sidebar failed to fetch applications count:', err);
        }
      };
      fetchPendingCount();
    } else if (effectivePortal === 'user' && user?.id) {
      const fetchLatestApp = async () => {
        try {
          const profile = await api.getApplicantByUserId(user.id);
          if (!isMounted || !profile) return;
          const apps = await api.getApplicationsByApplicant(profile.id);
          if (!isMounted || !apps || apps.length === 0) return;
          const sorted = [...apps].sort(
            (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          setLatestAppId(sorted[0].id);
        } catch (err) {
          // Non-blocking for navigation rail
          console.warn('Sidebar failed to resolve latest application:', err);
        }
      };
      fetchLatestApp();
    }

    return () => {
      isMounted = false;
    };
  }, [effectivePortal, user?.id]);

  const userLinks: NavLinkItem[] = [
    { href: '/user/dashboard', label: segLabels.dashboardLabel, icon: Home },
    { href: '/user/applications', label: segLabels.applicationsLabel, icon: FileText },
    { href: '/user/applications/new', label: segLabels.newApplicationLabel, icon: PlusCircle, highlight: true },
    {
      href: latestAppId ? `/user/results/${latestAppId}` : '/user/results',
      label: segLabels.reportLabel,
      icon: BarChart3,
    },
    { href: '/user/profile', label: segLabels.profileLabel, icon: User },
  ];

  const adminLinks: NavLinkItem[] = [
    { href: '/admin/dashboard', label: 'Credit Review Dashboard', icon: Home },
    {
      href: '/admin/applications',
      label: 'Applications',
      icon: FileText,
      badge: pendingCount !== null ? `${pendingCount} Pending` : undefined,
    },
    { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
    { href: '/admin/model-insights', label: 'Model Insights', icon: Sparkles },
    { href: '/admin/audit-logs', label: 'Audit Logs', icon: History },
    { href: '/admin/profile', label: 'Profile', icon: User },
  ];

  const links = effectivePortal === 'admin' ? adminLinks : userLinks;

  return (
    <aside className="hidden md:flex flex-col w-64 shrink-0 border-r border-[rgba(15,23,42,0.07)] dark:border-border bg-[#FFFFFF] dark:bg-[#0D0E10] h-full overflow-y-auto p-4 justify-between transition-colors duration-200 shadow-[0_4px_20px_rgba(15,23,42,0.04)] dark:shadow-none dashboard-sidebar">
      <div className="space-y-5">
        <div className="px-3 pt-1">
          <span className="text-xs font-bold uppercase tracking-wider text-foreground-secondary">
            {effectivePortal === 'admin' ? 'Credit Review Rail' : segLabels.workspaceTitle}
          </span>
        </div>

        <nav className="space-y-1.5">
          {links.map((link) => {
            const isActive =
              pathname === link.href ||
              (link.href.includes('/user/results') && pathname.startsWith('/user/results'));
            const Icon = link.icon;

            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  'flex items-center justify-between px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-all group',
                  isActive
                    ? 'bg-primary/10 text-primary border border-primary/20 font-semibold shadow-2xs dark:bg-surface-elevated dark:text-foreground dark:border-border'
                    : 'text-foreground-secondary hover:text-primary hover:bg-primary/5 dark:hover:text-foreground dark:hover:bg-surface-highlight'
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={cn(
                      'size-4.5 shrink-0 transition-colors',
                      isActive
                        ? 'text-primary'
                        : 'text-foreground-secondary group-hover:text-primary'
                    )}
                  />
                  <span className="truncate">{link.label}</span>
                </div>

                {link.badge && (
                  <Badge variant="outline" className="text-xs py-0 px-2 shrink-0 ml-1.5">
                    {link.badge}
                  </Badge>
                )}

                {link.highlight && (
                  <span className="size-2 rounded-full bg-primary shadow-xs animate-pulse shrink-0 ml-1.5" />
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Informational Session / User Identity Rail (Non-Navigation) */}
      <div className="pt-3.5 border-t border-[rgba(15,23,42,0.07)] dark:border-border space-y-2 mt-auto select-none cursor-default">
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-highlight/50 dark:bg-surface-elevated border border-border/60">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Dynamic Initials Avatar Badge */}
            <div className="size-7.5 rounded-lg bg-surface-elevated text-foreground-secondary dark:bg-surface-highlight dark:text-foreground-secondary flex items-center justify-center font-bold text-xs shrink-0 border border-border shadow-2xs">
              {(() => {
                const raw = (user?.name || '').trim();
                if (!raw) return effectivePortal === 'admin' ? 'R' : 'A';
                const parts = raw.split(/\s+/).filter(Boolean);
                if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
                return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
              })()}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-semibold text-foreground truncate">
                {user?.name?.trim() || (effectivePortal === 'admin' ? 'Reviewer' : 'Applicant')}
              </span>
              <span className="text-xs text-foreground-secondary truncate">
                {effectivePortal === 'admin' ? 'Reviewer' : segLabels.roleBadge}
              </span>
            </div>
          </div>
          <span className="size-1.5 rounded-full bg-emerald-500 shrink-0 ml-1.5" title="Active Session" />
        </div>

        <div className="px-2 py-1.5 rounded-lg bg-surface-highlight/30 border border-border/40 text-xs text-foreground-secondary flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-foreground-secondary shrink-0" />
          <span className="truncate">Human-in-the-Loop Governance</span>
        </div>
      </div>
    </aside>
  );
}
