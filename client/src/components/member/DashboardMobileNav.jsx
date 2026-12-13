// client/src/components/member/DashboardMobileNav.jsx
//
// Active pill now uses the sidebar's navy tokens instead of a hardcoded
// slate-800, so mobile and desktop navigation share one exact color
// source — no risk of the two drifting apart if the theme changes later.

import React, { useEffect, useRef } from "react";
import { NavLink, Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard, CreditCard, User, Bell, MessageCircle, Image, ClipboardList,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDashboardNavigate } from "../../hooks/useDashboardNavigate";

const NAV_ITEMS = (t) => [
  { path: "overview", shortLabel: t("tabsShort.overview"), icon: LayoutDashboard },
  { path: "payment",  shortLabel: t("tabsShort.payment"),  icon: CreditCard      },
  { path: "profile",  shortLabel: t("tabsShort.profile"),  icon: User            },
  { path: "notices",  shortLabel: t("tabsShort.notices"),  icon: Bell            },
  { path: "faqs",     shortLabel: t("tabsShort.faqs"),     icon: MessageCircle   },
];

// Same pages as the desktop sidebar's "Community" group (they leave the
// dashboard shell for the main site).
const COMMUNITY_LINKS = (t) => [
  { to: "/our-services", label: t("sidebar.services"), icon: ClipboardList },
  { to: "/gallery", label: t("sidebar.gallery"), icon: Image },
];

const pillBase =
  "flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap flex-shrink-0 border transition-colors duration-150";

export default function DashboardMobileNav() {
  const { t } = useTranslation("dashboard");
  const items = NAV_ITEMS(t);
  const location = useLocation();
  const dashboardNavigate = useDashboardNavigate();
  const pillsRef = useRef(null);

  useEffect(() => {
    if (!pillsRef.current) return;
    const el = pillsRef.current.querySelector("[data-active='true']");
    el?.scrollIntoView({ inline: "center", behavior: "smooth", block: "nearest" });
  }, [location.pathname]);

  return (
    <div className="lg:hidden bg-white border-b border-gray-200 shadow-sm px-3 pt-2.5 pb-2 flex-shrink-0">
      <div ref={pillsRef} className="flex gap-1.5 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
        {items.map(({ path, shortLabel, icon: Icon }) => {
          const fullPath = `/dashboard/${path}`;
          return (
            <NavLink
              key={path}
              to={fullPath}
              data-active={location.pathname === fullPath}
              onClick={(e) => {
                e.preventDefault();
                dashboardNavigate(fullPath);
              }}
              className={({ isActive }) =>
                `${pillBase} ${
                  isActive
                    ? "bg-sidebar border-sidebar text-sidebar-foreground shadow-sm"
                    : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                }`
              }
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {shortLabel}
            </NavLink>
          );
        })}
        {COMMUNITY_LINKS(t).map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className={`${pillBase} bg-white border-gray-200 text-gray-600 hover:border-gray-300`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </Link>
        ))}
      </div>
    </div>
  );
}