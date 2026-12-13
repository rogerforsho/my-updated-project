'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { AuthUser } from '@ojt/shared';
import { accountRoleLabel, PROFILE_PHOTO_BUCKET, profilePhotoPath } from '@ojt/shared';
import Avatar from '@/src/components/Avatar';
import { createClient } from '@/src/lib/supabase/client';
import { PROFILE_PHOTO_CHANGED } from '@/src/lib/profile-photo';
import {
  Menu,
  Bell,
  ChevronDown,
  Settings,
  ShieldCheck,
} from '@/src/components/ui/Icons';
import SignOutButton from '@/src/components/layout/SignOutButton';
import ThemeToggle from '@/src/components/theme/ThemeToggle';
import StaffNotificationBell from '@/src/components/notifications/StaffNotificationBell';

interface NavbarProps {
  user: AuthUser;
  isMenuOpen?: boolean;
  onMenuToggle: () => void;
}

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard Overview',
  '/coordinator/approvals': 'Trainee Approvals',
  '/coordinator/messages': 'Chat',
  '/coordinator/chat': 'Chat',
  '/coordinator/group-chat': 'Group Chat',
  '/coordinator/documents': 'Documents',
  '/coordinator/notifications': 'Notifications',
  '/coordinator/reports': 'Progress & Reports',
  '/coordinator/students': 'Trainee Roster',
  '/coordinator/import': 'Import Students',
  '/coordinator/incident-reports': 'Incident Reports',
  '/coordinator/companies': 'Partner Companies (HTEs)',
  '/coordinator/branches': 'Partner Companies (HTEs)',
  '/coordinator/company-requests': 'Partner Companies (HTEs)',
  '/coordinator/map': 'Partner Companies (HTEs)',
  '/coordinator/supervisors': 'Company Supervisors',
  '/coordinator/advisors': 'Advisors',
  '/advisor': 'My Advisees',
  '/advisor/messages': 'Messages',
  '/coordinator/assignments': 'Student Placements',
  '/coordinator/submissions': 'Document Review',
  '/coordinator/progress': 'Cohort Monitoring',
  '/coordinator/what-if': 'Cohort Monitoring',
  '/coordinator/supervisor-evaluations': 'Evaluations',
  '/coordinator/evaluations': 'Evaluations',
  '/supervisor/students': 'My Students',
  '/supervisor/messages': 'Messages',
  '/supervisor/notifications': 'Notifications',
  '/supervisor/attendance': 'Attendance Verification',
  '/supervisor/reports': 'Weekly Journals',
  '/supervisor/evaluations': 'Performance Evaluations',
  '/admin': 'Administrative Console',
  '/map': 'Partner Companies',
  '/settings': 'Account & Security Settings',
};

export default function Navbar({ user, isMenuOpen = false, onMenuToggle }: NavbarProps) {
  const pathname = usePathname();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const supabase = useMemo(() => createClient(), []);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  // Own Profile Photo (ADR 0016); reloads when Account Settings uploads or removes it. Students never see this portal.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrl(profilePhotoPath(user.user_id), 3600);
      // ?v= defeats the browser cache: the object path stays the same when the photo is replaced.
      if (!cancelled) setPhotoUrl(data?.signedUrl ? `${data.signedUrl}${data.signedUrl.includes('?') ? '&' : '?'}v=${Date.now()}` : null);
    };
    void load();
    window.addEventListener(PROFILE_PHOTO_CHANGED, load);
    return () => { cancelled = true; window.removeEventListener(PROFILE_PHOTO_CHANGED, load); };
  }, [supabase, user.user_id]);

  // Close dropdown on click outside or escape key
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  // Determine current page title
  // Supervisor pages carry their own heading, so the bar names the sidebar group instead of repeating it.
  const supervisorArea = user.role === 'Supervisor'
    ? (pathname.startsWith('/supervisor/students') || pathname.startsWith('/supervisor/attendance') || pathname.startsWith('/supervisor/reports') ? 'Monitor'
      : pathname.startsWith('/supervisor/evaluations') ? 'Review'
      : pathname.startsWith('/supervisor/messages') ? 'Communicate'
      : pathname === '/dashboard' ? 'Overview' : null)
    : null;
  const currentTitle = supervisorArea || PAGE_TITLES[pathname] ||
    pathname.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'Dashboard';

  const roleColor: Record<string, string> = {
    Student: 'text-[var(--cdm-green)] bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] dark:text-[var(--cdm-green-light)] dark:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] dark:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]',
    Coordinator: 'text-[var(--cdm-green)] bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] dark:text-[var(--cdm-green-light)] dark:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] dark:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]',
    Supervisor: 'text-[var(--cdm-green)] bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] dark:text-[var(--cdm-green-light)] dark:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] dark:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]',
    Advisor: 'text-[var(--cdm-green)] bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] dark:text-[var(--cdm-green-light)] dark:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] dark:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]',
    Admin: 'text-[var(--cdm-green)] bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] dark:text-[var(--cdm-green-light)] dark:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] dark:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]',
  };
  const roleBadgeStyle = roleColor[user.role] || 'text-slate-700 bg-slate-100 dark:text-slate-300 dark:bg-slate-800 border-slate-200 dark:border-slate-700';

  return (
    <header className="sticky top-0 z-30 w-full bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--line)] h-[68px] px-4 sm:px-6 flex items-center justify-between transition-colors select-none">
      {/* Left: Mobile Menu Toggle & Simplified Page Title (No breadcrumbs) */}
      <div className="flex items-center gap-3.5 min-w-0">
        <button
          type="button"
          onClick={onMenuToggle}
          aria-expanded={isMenuOpen}
          aria-controls="primary-navigation"
          className="lg:hidden p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          aria-label={isMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        >
          <Menu className="w-5 h-5" />
        </button>

        <p className="text-sm sm:text-base font-bold font-serif text-slate-900 dark:text-white truncate tracking-tight capitalize">
          {currentTitle}
        </p>
      </div>

      {/* Right: Security Pill, Notifications, Light/Dark Switcher, and Profile Dropdown */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">

        {/* Notifications Shortcut */}
        {user.role === 'Coordinator' || user.role === 'Supervisor' || user.role === 'Advisor' ? (
          <StaffNotificationBell userId={user.user_id} role={user.role} />
        ) : (
          <div
            className="p-2 rounded-xl text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="System Alerts"
          >
            <Bell className="w-4 h-4" />
          </div>
        )}

        <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

        {/* Standard Light/Dark UI Mode Switcher (Positioned right next to user profile badge) */}
        <ThemeToggle />

        {/* Top-Right Profile Dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setDropdownOpen((prev) => !prev)}
            aria-expanded={dropdownOpen}
            aria-haspopup="true"
            className="flex items-center gap-2.5 p-1 sm:pr-2.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-all cursor-pointer group focus:outline-none focus:ring-2 focus:ring-[var(--cdm-green)]/20 dark:focus:ring-[var(--cdm-green)]"
          >
            <Avatar name={user.full_name ?? 'U'} url={photoUrl} sizeClass="w-8 h-8" textClass="text-xs" tintClass="bg-[var(--cdm-green)] text-[#E4DBC4]" className="border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]" />
            <div className="hidden sm:flex flex-col text-left">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-[var(--cdm-green)] dark:group-hover:text-[var(--cdm-green)] transition-colors truncate max-w-[130px] leading-tight">
                {user.full_name}
              </span>
              <span className={`text-xs font-bold px-1.5 py-0.2 rounded-md border inline-block mt-0.5 w-fit ${roleBadgeStyle}`}>
                {accountRoleLabel(user.role)}
              </span>
            </div>
            <ChevronDown className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 transition-transform duration-150 hidden sm:block ${dropdownOpen ? 'rotate-180 text-slate-700 dark:text-slate-300' : ''}`} />
          </button>

          {/* Floating Dropdown Menu */}
          {dropdownOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xl dark:shadow-slate-950/60 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150 select-none">
              {/* Profile Card Summary Header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <Avatar name={user.full_name ?? 'U'} url={photoUrl} sizeClass="w-10 h-10" textClass="text-sm" tintClass="bg-[var(--cdm-green)] text-[#E4DBC4]" className="border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate leading-tight">
                      {user.full_name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {user.email}
                    </p>
                    <span className={`inline-block text-xs font-bold px-2 py-0.5 rounded-full border mt-1.5 ${roleBadgeStyle}`}>
                      {accountRoleLabel(user.role)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Menu Links */}
              <div className="py-1">
                <Link
                  href="/settings"
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <Settings className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                  <span>Account & Security Settings</span>
                </Link>

                {user.role === 'Admin' && (
                  <Link
                    href="/admin"
                    onClick={() => setDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <span>Administrative Console</span>
                  </Link>
                )}
              </div>

              {/* Sign Out Action */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-1 px-2">
                <SignOutButton />
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
