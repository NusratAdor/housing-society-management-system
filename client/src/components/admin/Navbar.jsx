import React from "react";
import { assets } from "../../assets/assets";
import { UserButton } from "@clerk/clerk-react";
import { Link, useNavigate } from "react-router-dom";
import { Menu } from "lucide-react";

import WorkspaceSwitcher from "../WorkspaceSwitcher";
import { ADMIN_MENU_ID } from "./AdminSidebar";

// onMenuClick is passed only by layouts that have a menu (admin / staff).
// The Super Admin shell has no menu, so no button is shown there.
const Navbar = ({ onMenuClick, menuOpen = false, hasAlerts = false }) => {
  const navigate = useNavigate();

  return (
    <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-white px-3 sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-1.5">
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            className="relative rounded-lg p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900 lg:hidden"
            aria-label={hasAlerts ? "Open menu (items waiting)" : "Open menu"}
            aria-controls={ADMIN_MENU_ID}
            aria-expanded={menuOpen}
          >
            <Menu className="h-5 w-5" />
            {/* Items are waiting inside the menu (badges are hidden with it). */}
            {hasAlerts && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-600 ring-2 ring-white" aria-hidden="true" />
            )}
          </button>
        )}
        <Link to="/" className="flex items-center gap-2">
          <img src={assets.logoScrolled} alt="GOMCS" className="h-8 w-auto opacity-80" />
        </Link>
      </div>
      <div className="flex items-center gap-3">
        <WorkspaceSwitcher variant="dark" collapseOnMobile />
        <UserButton afterSignOut={() => navigate("/")} />
      </div>
    </div>
  );
};

export default Navbar;
