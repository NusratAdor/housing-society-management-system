// client/src/components/member/DashboardTopBar.jsx
//
// CHANGE: removed "Member Portal" text — redundant next to logo.
// Logo + society abbreviation only. Clean, professional.
// CHANGE: logo now links to the public home page ("/") instead of
// "/dashboard" — clicking the logo should always take you back to
// the main site, not just refresh the current dashboard view.

import React from "react";
import { Link } from "react-router-dom";
import { UserButton } from "@clerk/clerk-react";
import { assets } from "../../assets/assets";
import { useAppContext } from "../../context/AppContext";
import LanguageToggle from "../LanguageToggle";
import NotificationBell from "./NotificationBell";

import WorkspaceSwitcher from "../WorkspaceSwitcher";
import useMemberNotifications from "../../hooks/useMemberNotifications";

export default function DashboardTopBar() {
  const { memberProfile, navigate } = useAppContext();
  // FE-FIX-017: shared poll (visible tab only, keyed by user ID).
  const { notifications, refresh: refreshNotifications } =
    useMemberNotifications();

  return (
    <header
      className="fixed top-0 left-0 right-0 z-40 h-14
      bg-white border-b border-gray-200 shadow-sm
      flex items-center justify-between gap-2 px-3 sm:px-4 md:px-6"
    >
      {/* Logo only — no redundant text labels. Links to the public
          home page, not back into the dashboard. */}
      {/* On very small phones (under 360 px) only the house mark is shown,
          so the controls on the right never get pushed off the screen. */}
      <Link
        to="/"
        className="flex min-w-0 shrink-0 items-center overflow-hidden w-[29px] min-[360px]:w-auto"
      >
        <img src={assets.logoScrolled} alt="GOMCS" className="h-7 w-auto max-w-none sm:h-8" />
      </Link>

      {/* Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <WorkspaceSwitcher variant="dark" collapseOnMobile />
        <LanguageToggle />
        {memberProfile?.status === "active" && (
          <NotificationBell
            notifications={notifications}
            iconClassName="text-gray-600"
            useFixedPanel
            onMarkedRead={refreshNotifications}
          />
        )}
        <UserButton afterSignOut={() => navigate("/")} />
      </div>
    </header>
  );
}
