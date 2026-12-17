// client/src/components/member/DashboardSidebar.jsx
//
// Active tab is now derived from the URL via NavLink's isActive —
// no activeTab/onTabChange props needed. This eliminates an entire
// class of bugs where displayed content and highlighted nav item
// could fall out of sync.

import React from "react";
import { NavLink, Link } from "react-router-dom";
import {
  LayoutDashboard,
  CreditCard,
  User,
  Bell,
  MessageCircle,
  Image,
  ClipboardList,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { getLocale } from "../../utils/locale";
import { useDashboardNavigate } from "../../hooks/useDashboardNavigate";

const NAV_ITEMS = (t) => [
  { path: "overview", label: t("tabs.overview"), icon: LayoutDashboard },
  { path: "payment", label: t("tabs.payment"), icon: CreditCard },
  { path: "profile", label: t("tabs.profile"), icon: User },
  { path: "notices", label: t("tabs.notices"), icon: Bell },
  { path: "faqs", label: t("tabs.faqs"), icon: MessageCircle },
];

// Links to member-facing pages of the main site (they open outside the
// dashboard shell): service requests (guest house, water, electrical) and
// the gallery.
const COMMUNITY_LINKS = (t) => [
  { to: "/our-services", label: t("sidebar.services"), icon: ClipboardList },
  { to: "/gallery", label: t("sidebar.gallery"), icon: Image },
];

const linkBase =
  "relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors duration-150 text-left group";

export default function DashboardSidebar({ memberProfile, joinDate }) {
  const { t, i18n } = useTranslation("dashboard");
  const items = NAV_ITEMS(t);
  const dashboardNavigate = useDashboardNavigate();

  const initials = (memberProfile?.name ?? "M")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

  const memberSinceDate = joinDate || memberProfile?.createdAt;
  const memberSinceStr = memberSinceDate
    ? new Date(memberSinceDate).toLocaleDateString(
        getLocale(i18n.resolvedLanguage),
        { month: "long", year: "numeric", timeZone: "Asia/Dhaka" },
      )
    : null;


  return (
    <aside
      className="hidden lg:flex flex-col w-[220px] flex-shrink-0
      h-full bg-sidebar text-sidebar-foreground
      shadow-[1px_0_16px_rgba(0,0,0,0.15)]"
    >
      {/* Top accent bar — gold, matches the reference's warm accent line */}
      <div
        className="h-[2px] w-full flex-shrink-0
        bg-[var(--color-secondary)]"
      />

      <div className="px-5 pt-5 pb-4 border-b border-sidebar-border">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-full flex-shrink-0 overflow-hidden
    bg-white/10 flex items-center justify-center
    ring-2 ring-white/10"
          >
            {memberProfile?.profileImageUrl ? (
              <img
                src={memberProfile.profileImageUrl}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-sm font-bold text-[var(--color-secondary)]">
                {initials}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-sidebar-foreground truncate leading-tight">
              {memberProfile?.name ?? "Member"}
            </p>
            <p className="text-xs text-sidebar-foreground/50 truncate mt-0.5 font-mono">
              {memberProfile?.membershipNo ?? ""}
            </p>
          </div>
        </div>
      </div>

      <nav className="flex-1 py-3 px-3 space-y-0.5 overflow-y-auto">
        {items.map(({ path, label, icon: Icon }) => {
          const fullPath = `/dashboard/${path}`;
          return (
            <NavLink
              key={path}
              to={fullPath}
              onClick={(e) => {
                e.preventDefault();
                dashboardNavigate(fullPath);
              }}
              className={({ isActive }) =>
                `${linkBase} ${
                  isActive
                    ? "bg-sidebar-accent text-sidebar-primary font-semibold"
                    : "text-sidebar-foreground-muted font-medium hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      className="absolute left-0 top-1/2 -translate-y-1/2
                      w-[3px] h-5 bg-sidebar-primary rounded-r-full"
                    />
                  )}
                  <Icon
                    strokeWidth={isActive ? 2.2 : 1.6}
                    aria-hidden="true"
                    className={`h-4 w-4 flex-shrink-0 transition-colors ${
                      isActive
                        ? "text-sidebar-primary"
                        : "text-sidebar-icon-muted group-hover:text-sidebar-foreground"
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          );
        })}

        <div className="pt-4 pb-1">
          <p className="text-xs text-sidebar-icon-muted uppercase tracking-wider font-medium px-3">
            {t("sidebar.community")}
          </p>
        </div>

        {COMMUNITY_LINKS(t).map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className={`${linkBase} text-sidebar-foreground-muted font-medium hover:bg-sidebar-accent hover:text-sidebar-foreground`}
          >
            <Icon
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-4 w-4 flex-shrink-0 text-sidebar-icon-muted group-hover:text-sidebar-foreground transition-colors"
            />
            <span className="truncate">{label}</span>
          </Link>
        ))}
      </nav>

      {/* "Member since" only. The old "Member · Verified" badge was removed:
          every account that reaches the dashboard is a verified member, so it
          never told anyone anything. */}
      <div className="px-4 pb-5 pt-3 border-t border-sidebar-border">
        <div className="px-3 py-2.5 rounded-xl bg-white/5 border border-sidebar-border">
          <p
            className="text-xs text-sidebar-foreground/50 uppercase tracking-wider
            font-medium mb-1"
          >
            {t("sidebar.memberSince")}
          </p>
          {memberSinceStr ? (
            <p className="text-sm font-semibold text-sidebar-foreground/90">
              {memberSinceStr}
            </p>
          ) : (
            <div className="h-3.5 bg-white/10 rounded animate-pulse" />
          )}
        </div>
      </div>
    </aside>
  );
}
