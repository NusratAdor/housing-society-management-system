// client/src/pages/superadmin/SuperAdminLayout.jsx
//
// Deliberately minimal — Super Admin's ONLY permission is managing
// staff accounts, so this shell has no sidebar at all, just the shared
// Navbar (its "Dashboard" link is harmless here — Super Admin simply
// never navigates there) and a single-page Outlet.

import React, { Suspense } from "react";
import { Outlet } from "react-router-dom";
import Navbar from "../../components/admin/Navbar";
import RouteFallback from "../../components/RouteFallback";

const SuperAdminLayout = () => {
  return (
    <div className="flex flex-col h-screen supports-[height:100dvh]:h-dvh bg-white">
      <Navbar />
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="max-w-4xl mx-auto w-full">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
};

export default SuperAdminLayout;