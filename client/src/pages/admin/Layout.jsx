// client/src/pages/admin/Layout.jsx
// Sidebar is chosen based on isContentManager. This is a rendering choice,
// not an auth check — auth/role gating already happened in ProtectedRoute
// before Layout mounts. Layout also owns the page padding and width, so
// every admin page lines up the same way (pages add no outer padding).

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Navbar        from "../../components/admin/Navbar";
import Sidebar       from "../../components/admin/Sidebar";
import StaffSidebar  from "../../components/admin/StaffSidebar";
import { useAppContext } from "../../context/AppContext";
import RouteFallback from "../../components/RouteFallback";
import useAdminAttention, { attentionByPath } from "../../hooks/useAdminAttention";

const Layout = () => {
  const { isContentManager } = useAppContext();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const scrollRef = useRef(null);
  const wasOpen = useRef(false);

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // Work waiting for this admin: sidebar badges + dashboard list.
  const { counts: attention } = useAdminAttention();
  const badges = attentionByPath(attention);
  const hasWaiting = Object.values(badges).some((n) => n > 0);

  // New page: close the drawer and start at the top.
  useEffect(() => {
    setMenuOpen(false);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  // Give focus back to the menu button when the drawer closes.
  useEffect(() => {
    if (wasOpen.current && !menuOpen) {
      document.querySelector('[aria-controls="admin-menu"]')?.focus();
    }
    wasOpen.current = menuOpen;
  }, [menuOpen]);

  const Menu = isContentManager ? StaffSidebar : Sidebar;

  return (
    <div style={{ animation: "page-fade 0.4s ease both" }} className="flex h-screen flex-col bg-white supports-[height:100dvh]:h-dvh">
      <Navbar onMenuClick={() => setMenuOpen(true)} menuOpen={menuOpen} hasAlerts={hasWaiting} />
      <div className="flex flex-1 overflow-hidden">
        <Menu open={menuOpen} onClose={closeMenu} badges={badges} />
        <main ref={scrollRef} className="min-w-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-7xl">
            <Suspense fallback={<RouteFallback />}>
              <Outlet context={{ attention }} />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
};

export default Layout;
