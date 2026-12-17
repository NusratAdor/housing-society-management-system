// client/src/App.jsx
//
// CHANGE (this pass): ProtectedRoute now checks staffProfile BEFORE the
// !memberProfile → /create-profile fallback. Without this, every staff
// login (Content Manager / Super Admin — neither has a Member document
// by design) would be redirected into the member-registration form,
// which asks for a membershipNo they don't have and shouldn't get.
//
// /admin index route now renders role-appropriate content: Dashboard
// for Admin, ContentManagerLanding for Content Manager — via the new
// AdminIndex wrapper, so the route table itself stays simple.
//
// Financial/member-management subroutes under /admin are individually
// wrapped with allowedRoles={["admin"]} — Content Manager reaches
// /admin at all, but not those. Content-manageable subroutes accept
// both roles explicitly (defense in depth, even though the outer gate
// already narrows it).
//
// New /super-admin route tree, gated on role "super_admin" only.
//
// Everything else — Home, Notices, Gallery, Events, About Us, Services,
// dashboard/member shell routing — UNCHANGED.
//
// FE-FIX-002: ProtectedRoute shows a retry screen when the account could
// not be loaded (server error / timeout), instead of redirecting a real
// member to /create-profile.
//
// FE-FIX-005: the member dashboard, admin panel and super-admin pages are
// lazy-loaded. Public visitors no longer download the admin code.
// Public pages stay eager (they are the first paint and use the page
// transition below).

import React, { useState, useEffect, lazy, Suspense } from "react";
import { Routes, Route, useLocation, Navigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { AnimatePresence, motion } from "framer-motion";
import { Toaster } from "react-hot-toast";

import { useAppContext } from "./context/AppContext";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import Home from "./pages/Home";
import Notices from "./pages/Notices";
import NoticeDetail from "./pages/NoticeDetail";
import Gallery from "./pages/Gallery";
import GalleryDetail from "./pages/GalleryDetail";
import Contact from "./pages/Contact";
import SignIn from "./pages/SignIn";
import SignUp from "./pages/SignUp";
import CreateProfile from "./pages/CreateProfile";

import Events from "./pages/Events";
import EventDetail from "./pages/EventDetail";

import AboutSociety from "./pages/AboutSociety";
import VisionMission from "./pages/VisionMission";
import Achievements from "./pages/Achievements";
import CommitteeSection from "./pages/CommitteeSection";
import CommitteeMemberDetail from "./pages/CommitteeMemberDetail";
import RulesRegulations from "./pages/RulesRegulations";

import Services from "./pages/Services";
import GuestHouse from "./pages/services/GuestHouse";
import UtilityServices from "./pages/services/UtilityServices";
import UtilityRequest from "./pages/services/UtilityRequest";

import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsOfService from "./pages/TermsOfService";

import LoadingScreen from "./components/LoadingScreen";
import { ScrollRestorer, ScrollToTopButton } from "./components/ScrollToTop";
import StaffAccessRevokedScreen from "./components/StaffAccessRevokedScreen";
import AccountLoadErrorScreen from "./components/AccountLoadErrorScreen";

import NotFound from "./pages/NotFound";

// Lazy (FE-FIX-005): signed-in shells only.
const DashboardOverview = lazy(() => import("./pages/dashboard/DashboardOverview"));
const DashboardPayment = lazy(() => import("./pages/dashboard/DashboardPayment"));
const DashboardProfile = lazy(() => import("./pages/dashboard/DashboardProfile"));
const DashboardNotices = lazy(() => import("./pages/dashboard/DashboardNotices"));
const DashboardFAQs = lazy(() => import("./pages/dashboard/DashboardFAQs"));
const DashboardLayout = lazy(() => import("./layouts/DashboardLayout"));

const Layout = lazy(() => import("./pages/admin/Layout"));
const AdminIndex = lazy(() => import("./pages/admin/AdminIndex"));
const ManageMembers = lazy(() => import("./pages/admin/ManageMembers"));
const ManageNotices = lazy(() => import("./pages/admin/ManageNotices"));
const ManageEvents = lazy(() => import("./pages/admin/ManageEvents"));
const ManageFAQs = lazy(() => import("./pages/admin/ManageFAQs"));
const ManageGallery = lazy(() => import("./pages/admin/ManageGallery"));
const ManageMemberSeats = lazy(() => import("./pages/admin/ManageMemberSeats"));
const ManagePayments = lazy(() => import("./pages/admin/ManagePayments"));
const ManageCommittee = lazy(() => import("./pages/admin/ManageCommittee"));
const ManageAnnouncement = lazy(() => import("./pages/admin/ManageAnnouncement"));
const ManageServiceRequests = lazy(() => import("./pages/admin/ManageServiceRequests"));
const Reports = lazy(() => import("./pages/admin/Reports"));
const ReportPage = lazy(() => import("./pages/admin/ReportPage"));

// Super Admin
const SuperAdminLayout = lazy(() => import("./pages/superadmin/SuperAdminLayout"));
const ManageStaff = lazy(() => import("./pages/superadmin/ManageStaff"));


// near the other small components / just above ProtectedRoute
const MembershipRemovedScreen = () => (
  <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
    <div className="max-w-md text-center bg-white border border-gray-200 rounded-xl p-8 shadow-sm">
      <h2 className="font-playfair text-lg font-semibold text-gray-800 mb-2">
        Membership Removed
      </h2>
      <p className="text-sm text-gray-500">
        This membership is no longer active. If you believe this is a mistake,
        please contact the Society office.
      </p>
    </div>
  </div>
);

// FE-FIX-016: SSLCommerz returns members to /dashboard?payment_status=...
// (backend routes/paymentRedirects.js). A plain <Navigate to="overview">
// dropped the query, so the payment result message never showed. Keep the
// query and send payment results to the Payment page, which reads it.
const DashboardIndexRedirect = () => {
  const { search } = useLocation();
  const hasPaymentResult = new URLSearchParams(search).has("payment_status");
  return (
    <Navigate
      to={{ pathname: hasPaymentResult ? "payment" : "overview", search }}
      replace
    />
  );
};

// ─── ProtectedRoute ───────────────────────────────────────────────────────────

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { isLoaded, isSignedIn } = useAuth();
  const {
    memberProfile,
    loadingProfile,
    staffProfile,
    loadingStaffProfile,
    staffAccessRevoked,
    accountLoadError,
    retryAccountLoad,
  } = useAppContext();

  if (!isLoaded) return <LoadingScreen />;
  if (!isSignedIn) return <Navigate to="/sign-in" replace />;
  if (loadingProfile || loadingStaffProfile) return <LoadingScreen />;

  // Staff identity is checked FIRST and deliberately. Staff (Content
  // Manager, Super Admin) have no Member document by design — if this
  // check ran after the memberProfile check below, every staff login
  // would fall into the !memberProfile branch and get redirected to
  // /create-profile, which is wrong for them.
  if (staffProfile) {
    if (allowedRoles.includes(staffProfile.role)) {
      return children;
    }
    const fallback =
      staffProfile.role === "super_admin" ? "/super-admin" : "/admin";
    return <Navigate to={fallback} replace />;
  }

   if (staffAccessRevoked) return <StaffAccessRevokedScreen />;

  // A failed load is NOT "no profile" — never send a real member to
  // the registration form because the server was briefly unreachable.
  if (accountLoadError) {
    return <AccountLoadErrorScreen onRetry={retryAccountLoad} />;
  }

  if (!memberProfile) return <Navigate to="/create-profile" replace />;

  if (memberProfile.status !== "active") {
    // NEW
    return <MembershipRemovedScreen />; // NEW
  }

  const userRole = memberProfile.role || "member";
  if (!allowedRoles.includes(userRole)) {
    const fallback = userRole === "admin" ? "/admin" : "/dashboard";
    return <Navigate to={fallback} replace />;
  }

  return children;
};

// ─── App ──────────────────────────────────────────────────────────────────────

const App = () => {
  const { loadingProfile, loadingStaffProfile } = useAppContext();
  const location = useLocation();

  const [overlayVisible, setOverlayVisible] = useState(true);
  const [overlayFading, setOverlayFading] = useState(false);

  useEffect(() => {
    if (!loadingProfile && !loadingStaffProfile) {
      setOverlayFading(true);
      const t = setTimeout(() => setOverlayVisible(false), 600);
      return () => clearTimeout(t);
    }
  }, [loadingProfile, loadingStaffProfile]);

  // FE-FIX-029: the overlay waits for Clerk + the profile. If Clerk's
  // script is slow or blocked (bad mobile network, CDN problem), it used to
  // cover every PUBLIC page forever. Public pages need no login, so the
  // overlay gives up after a few seconds. Protected pages still wait in
  // ProtectedRoute, as before.
  useEffect(() => {
    const maxWait = setTimeout(() => setOverlayFading(true), 6000);
    const remove = setTimeout(() => setOverlayVisible(false), 6600);
    return () => {
      clearTimeout(maxWait);
      clearTimeout(remove);
    };
  }, []);

  const isAdminPath = location.pathname.startsWith("/admin");
  const isSuperAdminPath = location.pathname.startsWith("/super-admin");
  const isDashboardPath = location.pathname.startsWith("/dashboard");
  const isAuthPath =
    location.pathname.startsWith("/sign-in") ||
    location.pathname.startsWith("/sign-up");

  const hideNavbar =
    isAdminPath ||
    isSuperAdminPath ||
    isDashboardPath ||
    isAuthPath ||
    location.pathname === "/create-profile";

  const needsTopMargin = location.pathname !== "/" && !hideNavbar;

  const isShellRoute = isDashboardPath || isAdminPath || isSuperAdminPath;

  return (
    <div>
      <Toaster />

      {overlayVisible && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 99999,
            background: "#ffffff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: overlayFading ? 0 : 1,
            transition: "opacity 0.6s ease",
            pointerEvents: overlayFading ? "none" : "auto",
          }}
        >
          <LoadingScreen />
        </div>
      )}

      <ScrollRestorer />
      {!hideNavbar && <Navbar />}

      {isShellRoute ? (
        <Suspense fallback={<LoadingScreen />}>
        <Routes location={location}>
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute allowedRoles={["member", "admin"]}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardIndexRedirect />} />
            <Route path="overview" element={<DashboardOverview />} />
            <Route path="payment" element={<DashboardPayment />} />
            <Route path="profile" element={<DashboardProfile />} />
            <Route path="notices" element={<DashboardNotices />} />
            <Route path="faqs" element={<DashboardFAQs />} />
            <Route path="*" element={<NotFound />} />
          </Route>

          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                <Layout />
              </ProtectedRoute>
            }
          >
            {/* Role-aware landing — Admin sees the financial Dashboard,
                Content Manager sees a scoped, non-financial landing page. */}
            <Route index element={<AdminIndex />} />

            {/* Content-manageable — Admin OR Content Manager */}
            <Route
              path="manage-notices"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageNotices />
                </ProtectedRoute>
              }
            />
            <Route
              path="manage-gallery"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageGallery />
                </ProtectedRoute>
              }
            />
            <Route
              path="manage-announcements"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageAnnouncement />
                </ProtectedRoute>
              }
            />
            <Route
              path="manage-faqs"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageFAQs />
                </ProtectedRoute>
              }
            />

            {/* Admin-only — members, dues, payments, seats, events, committee */}
            <Route
              path="manage-members"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <ManageMembers />
                </ProtectedRoute>
              }
            />

            <Route
              path="reports"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <Reports />
                </ProtectedRoute>
              }
            />

            <Route
              path="reports/:reportKey"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ReportPage />
                </ProtectedRoute>
              }
            />

            <Route
              path="manage-events"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageEvents />
                </ProtectedRoute>
              }
            />
            <Route
              path="manage-seats"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageMemberSeats />
                </ProtectedRoute>
              }
            />
            <Route
              path="manage-committee"
              element={
                <ProtectedRoute allowedRoles={["admin", "content_manager"]}>
                  <ManageCommittee />
                </ProtectedRoute>
              }
            />
            <Route
              path="payments"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <ManagePayments />
                </ProtectedRoute>
              }
            />

            <Route
              path="service-requests"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <ManageServiceRequests />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<NotFound />} />

            
          </Route>

          {/* Super Admin — single-purpose: manage staff accounts only. */}
          <Route
            path="/super-admin"
            element={
              <ProtectedRoute allowedRoles={["super_admin"]}>
                <SuperAdminLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<ManageStaff />} />
            <Route path="*" element={<NotFound />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      ) : (
        <div className={`${needsTopMargin ? "mt-[50px]" : ""} min-h-[70vh]`}>
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
              <Routes location={location} key={location.pathname}>
                <Route path="/" element={<Home />} />
                <Route path="/notices" element={<Notices />} />
                <Route path="/notices/:id" element={<NoticeDetail />} />
                <Route path="/gallery" element={<Gallery />} />
                <Route path="/gallery/:id" element={<GalleryDetail />} />
                <Route path="/contact" element={<Contact />} />
                <Route path="/sign-in/*" element={<SignIn />} />
                <Route path="/sign-up/*" element={<SignUp />} />
                <Route path="/create-profile" element={<CreateProfile />} />

                <Route path="/events" element={<Events />} />
                <Route path="/events/:id" element={<EventDetail />} />

                <Route path="/about-us" element={<AboutSociety />} />
                <Route
                  path="/about-us/vision-mission"
                  element={<VisionMission />}
                />
                <Route
                  path="/about-us/achievements"
                  element={<Achievements />}
                />
                <Route
                  path="/about-us/advisory-committee"
                  element={<CommitteeSection category="adviser" />}
                />
                <Route
                  path="/about-us/president"
                  element={<CommitteeSection category="chairman" />}
                />
                <Route
                  path="/about-us/general-secretary"
                  element={<CommitteeSection category="generalSecretary" />}
                />
                <Route
                  path="/about-us/former-president"
                  element={<CommitteeSection category="formerChairman" />}
                />
                <Route
                  path="/about-us/former-secretary"
                  element={
                    <CommitteeSection category="formerGeneralSecretary" />
                  }
                />
                <Route
                  path="/about-us/executive-committee"
                  element={<CommitteeSection category="executiveCommittee" />}
                />
                <Route
                  path="/about-us/member/:id"
                  element={<CommitteeMemberDetail />}
                />
                <Route path="/about-us/rules" element={<RulesRegulations />} />

                <Route path="/our-services" element={<Services />} />
                <Route
                  path="/our-services/guest-house"
                  element={<GuestHouse />}
                />
                <Route
                  path="/our-services/utility-services"
                  element={<UtilityServices />}
                />
                <Route
                  path="/our-services/utility-services/:type"
                  element={<UtilityRequest />}
                />

                <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                <Route path="/terms-of-service" element={<TermsOfService />} />

                <Route path="*" element={<NotFound />} />
              </Routes>
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      {!hideNavbar && <Footer />}
      <ScrollToTopButton />
    </div>
  );
};

export default App;
