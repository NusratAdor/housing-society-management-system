// client/src/components/WorkspaceSwitcher.jsx
//
// Single unified navigation control. Replaces the old pattern of a
// separate plain CTA button + a separate switcher living side by side —
// that duplication was the actual bug (Navbar's "Dashboard" button and
// this switcher were both visible at once for Admin+Member accounts).
//
// Now this component alone decides what to render, based purely on
// availableWorkspaces.length:
//   0 workspaces -> nothing (caller renders "Create Profile" instead)
//   1 workspace  -> a single plain button, no dropdown chrome
//   2+ workspaces -> the dropdown switcher
// Every consumer (Navbar, Hero, DashboardTopBar, admin Navbar) renders
// ONLY this component for their "logged-in, has an identity" case —
// no parallel button logic anywhere else anymore.

import React, { useState, useRef, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Check, ChevronDown, ShieldCheck, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppContext } from "../context/AppContext";

// Workspace names in the member's language on public/member pages. Inside
// the Admin / Super Admin panels (English-only by decision) the English
// labels from AppContext are kept.
//   mode "solo"   → the only workspace  ("Dashboard")
//   mode "switch" → one of several      ("My Membership")
const NAV_KEYS = {
  "super-admin": { solo: "superAdmin", switch: "superAdmin" },
  admin: { solo: "adminPanel", switch: "adminPanel" },
  member: { solo: "dashboard", switch: "myMembership" },
};

export function useWorkspaceLabel() {
  const { t } = useTranslation("navbar");
  const { pathname } = useLocation();
  const inStaffPanel =
    pathname.startsWith("/admin") || pathname.startsWith("/super-admin");

  return (workspace, mode = "switch") => {
    if (inStaffPanel) {
      return mode === "solo" ? workspace.soloLabel : workspace.switchLabel;
    }
    const key = NAV_KEYS[workspace.key]?.[mode];
    return key ? t(key) : workspace.switchLabel;
  };
}

// One icon per workspace, shown on the button and in the list, so the
// button still says where you are when its text is hidden on phones.
const WORKSPACE_ICONS = { admin: ShieldCheck, "super-admin": ShieldCheck, member: UserRound };

// collapseOnMobile: used by the dashboard / admin top bars, where space is
// tight. Below 640 px the button shows only the current workspace's icon
// (+ arrow), like the account / workspace switchers in Google, Slack or
// GitHub apps; the full names are in the list it opens. The public navbar
// does not pass it (its phone menu has its own full-width buttons).
export default function WorkspaceSwitcher({ variant = "light", collapseOnMobile = false }) {
  const { availableWorkspaces } = useAppContext();
  const workspaceLabel = useWorkspaceLabel();
  const { t } = useTranslation("navbar");
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

    // This component ONLY handles the multi-workspace dropdown case now.
  // A single workspace (the common case — plain Member, or staff-only)
  // is rendered by the caller itself, using whatever button style
  // already matches that surface (e.g. Navbar/Hero's brand gradient
  // CTA) — that styling shouldn't be dictated by a shared dropdown
  // component. Returning null here for 0 or 1 workspaces means every
  // caller must handle those cases itself; see Navbar.jsx/Hero.jsx for
  // the pattern.
  if (availableWorkspaces.length < 2) return null;

  const current = availableWorkspaces.find((w) => location.pathname.startsWith(w.path))
    ?? availableWorkspaces[0];

  // "brand" — solid emerald→teal gradient, matching every other CTA on
  // the public site (Hero's button, Navbar's single-workspace button).
  // Used only by the public Navbar, where a translucent pill read as a
  // washed-out gray box against photo backgrounds. "light"/"dark" stay
  // as they were for the dashboard/admin shells, which have solid,
  // non-photo backgrounds where the translucent pill always looked fine.
  const pillClass =
    variant === "brand"
      ? "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
      : variant === "light"
      ? "bg-white/15 text-white border border-white/25 hover:bg-white/25"
      : "bg-gray-100 text-gray-700 border border-gray-200 hover:bg-gray-200";

  const CurrentIcon = WORKSPACE_ICONS[current.key] ?? UserRound;
  const currentLabel = workspaceLabel(current);
  // Admin panels are English-only by decision.
  const inStaffPanel =
    location.pathname.startsWith("/admin") || location.pathname.startsWith("/super-admin");
  const listTitle = inStaffPanel ? "Switch workspace" : t("switchWorkspace");

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={collapseOnMobile ? `${listTitle}: ${currentLabel}` : undefined}
        title={collapseOnMobile ? currentLabel : undefined}
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-md py-1.5 text-sm font-medium transition-colors ${
          collapseOnMobile ? "px-2 sm:px-3.5" : "px-3.5"
        } ${pillClass}`}
      >
        <CurrentIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className={collapseOnMobile ? "hidden sm:inline" : undefined}>{currentLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        // Phones (collapsed button): the list spans the screen under the
        // 56 px top bar, so it can never run off the left edge.
        <div
          className={`z-50 rounded-lg border border-gray-200 bg-white py-1 shadow-lg ${
            collapseOnMobile
              ? "fixed inset-x-3 top-[3.75rem] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-max sm:min-w-[200px]"
              : "absolute right-0 top-full mt-2 w-max min-w-[200px]"
          }`}
        >
          <p className="px-4 pb-1.5 pt-2 text-xs font-medium text-gray-500">{listTitle}</p>
          {availableWorkspaces.map((w) => {
            const Icon = WORKSPACE_ICONS[w.key] ?? UserRound;
            const isCurrent = w.key === current.key;
            return (
              <button
                type="button"
                key={w.key}
                onClick={() => { navigate(w.path); setOpen(false); }}
                aria-current={isCurrent ? "page" : undefined}
                className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm transition-colors ${
                  isCurrent
                    ? "bg-emerald-50 font-medium text-emerald-700"
                    : "text-gray-700 hover:bg-gray-50"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{workspaceLabel(w)}</span>
                {isCurrent && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}