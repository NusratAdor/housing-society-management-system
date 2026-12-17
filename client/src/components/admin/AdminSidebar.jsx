// client/src/components/admin/AdminSidebar.jsx
//
// Shared frame for the admin and staff menus.
//   - Large screens (lg, 1024 px+): fixed column beside the page.
//   - Phones and tablets: hidden; the menu button in the top bar opens it
//     as a drawer over the page. It closes on a link click, the backdrop,
//     the close button or Escape, and focus returns to the menu button.
// Same breakpoint as the member dashboard (lg).

import React, { useEffect, useRef } from "react";
import { NavLink } from "react-router-dom";
import { X } from "lucide-react";

export const ADMIN_MENU_ID = "admin-menu";

const linkClass = ({ isActive }) =>
  `flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] transition-colors ${
    isActive
      ? "bg-emerald-600/10 font-medium text-emerald-700"
      : "text-gray-700 hover:bg-gray-100 hover:text-emerald-700"
  }`;

// Number of items waiting on that page (payments to check, requests…).
const CountBadge = ({ count }) =>
  count > 0 ? (
    <span className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-xs font-semibold tabular-nums text-white">
      {count > 99 ? "99+" : count}
      <span className="sr-only"> waiting</span>
    </span>
  ) : null;

const Links = ({ links, badges = {}, onNavigate }) =>
  links.map(({ name, path, icon: Icon, end }) => (
    <NavLink key={path} to={path} end={end} className={linkClass} onClick={onNavigate}>
      <Icon className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden="true" />
      <span className="truncate">{name}</span>
      <CountBadge count={badges[path]} />
    </NavLink>
  ));

const AdminSidebar = ({ links, badges, open = false, onClose = () => {} }) => {
  const panelRef = useRef(null);

  // Drawer: Escape closes it; focus moves into it when it opens.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    panelRef.current?.querySelector("a, button")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {/* Large screens: always visible. */}
      <nav
        aria-label="Admin menu"
        className="hidden w-64 shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain
          border-r border-gray-200 bg-white px-3 py-4 lg:flex"
      >
        <Links links={links} badges={badges} />
      </nav>

      {/* Phones and tablets: drawer. */}
      <div className={`lg:hidden ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
        <div
          className={`fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 ${
            open ? "opacity-100" : "opacity-0"
          }`}
          onClick={onClose}
        />
        <nav
          id={ADMIN_MENU_ID}
          ref={panelRef}
          aria-label="Admin menu"
          inert={!open}
          className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl
            transition-transform duration-200 ${open ? "translate-x-0" : "-translate-x-full"}`}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 px-4">
            <span className="text-sm font-semibold text-slate-900">Menu</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-3 py-3">
            <Links links={links} badges={badges} onNavigate={onClose} />
          </div>
        </nav>
      </div>
    </>
  );
};

export default AdminSidebar;
