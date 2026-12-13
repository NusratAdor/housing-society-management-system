// client/src/components/member/OverviewCard.jsx
//
// REDESIGN v3 (dashboard review):
//   - Payments moved to the top as the main card (amount due, next due,
//     last payment, one button). It was a strip at the bottom plus a
//     "Payment Status" card repeating it.
//   - The 4-card stat strip removed: "New Notices" and "Notifications"
//     repeated the lists below (and Notifications did nothing on click),
//     "Payment Status" repeated the payment card. Pending questions now
//     show as one row, only when there is something waiting.
//   - Member ID / plot / designation panel removed from the greeting:
//     the sidebar already shows name + ID, the Profile page shows the rest.
//
// REDESIGN v2 — fixes from review:
//
//   1. Max-width container — content constrained to max-w-6xl, centered
//      with horizontal padding. Prevents ugly full-bleed stretch on wide
//      monitors. Same pattern used by Linear, Stripe, Notion dashboards.
//
//   2. Hero card member info panel — shows Member ID, Plot, Designation
//      only. "Member since" removed — lives exclusively in sidebar footer.
//      No duplication between hero card and sidebar.
//
//   3. Section header icons — changed from Bell (same as action bell in
//      top bar) to FileText for notices, Activity for notifications.
//      Avoids visual confusion between decorative section icons and the
//      actionable notification bell.
//
//   4. Gallery removed from stat strip — gallery count is not actionable.
//      Replaced with a Gallery quick-link card that navigates to /gallery.
//      Stat strip now: New Notices | Notifications | Payment Status | Questions
//
//   5. Skeleton colors fixed — visible gray on white background.

import React, { useEffect, useCallback, useState } from "react";
import { motion }        from "framer-motion";
import {
  AlertCircle, ArrowRight, Bell, CreditCard,
  HelpCircle, ChevronRight, FileText, Activity,
} from "lucide-react";
import { Link }          from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAppContext } from "../../context/AppContext";
import { formatDate }    from "../../utils/formatDate";
import { formatTaka }    from "../../utils/formatMoney";
import { getLocale }     from "../../utils/locale";
import i18n              from "../../i18n";

import { cloudinaryImage, IMG } from "../../utils/cloudinary";
// "December 2026" in the UI language; UTC so the device timezone cannot
// shift the month (FE-FIX-015).
const formatMonthYear = (month, year) =>
  `${new Intl.DateTimeFormat(getLocale(i18n.resolvedLanguage), {
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2000, month - 1, 1)))} ${year}`;

// ─── Skeleton ─────────────────────────────────────────────────────────────────

const OverviewSkeleton = () => (
  <div className="max-w-6xl mx-auto px-4 md:px-6 py-6 space-y-4">
    <div className="rounded-2xl bg-slate-200 h-44 animate-pulse" />
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[1,2,3,4].map(i => (
        <div key={i} className="h-24 bg-gray-200 rounded-2xl animate-pulse" />
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
      <div className="lg:col-span-3 h-72 bg-gray-200 rounded-2xl animate-pulse" />
      <div className="lg:col-span-2 h-72 bg-gray-200 rounded-2xl animate-pulse" />
    </div>
    <div className="h-24 bg-gray-200 rounded-2xl animate-pulse" />
  </div>
);

// ─── Building SVG ─────────────────────────────────────────────────────────────

// Fill changed from white to a soft slate tone so the illustration is
// visible as a subtle watermark against the new light hero background.
const BuildingIllustration = () => (
  <svg viewBox="0 0 200 160" className="h-full w-auto opacity-[0.4]"
    fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="30" y="40" width="80" height="120" rx="2" fill="#CBD5E1" />
    <polygon points="20,42 110,42 70,10 60,10" fill="#CBD5E1" opacity="0.7" />
    {[40,60,80,96].map((x,i) => (
      <rect key={`r1${i}`} x={x} y="55" width="12" height="14" rx="1" fill="#64748B" opacity="0.4" />
    ))}
    {[40,60,80,96].map((x,i) => (
      <rect key={`r2${i}`} x={x} y="80" width="12" height="14" rx="1" fill="#64748B" opacity="0.4" />
    ))}
    {[40,60,80,96].map((x,i) => (
      <rect key={`r3${i}`} x={x} y="105" width="12" height="14" rx="1" fill="#64748B" opacity="0.4" />
    ))}
    <rect x="60" y="130" width="20" height="30" rx="2" fill="#64748B" opacity="0.5" />
    <rect x="130" y="70" width="50" height="90" rx="2" fill="#CBD5E1" opacity="0.6" />
    {[138,155].map((x,i) => (
      <rect key={`s1${i}`} x={x} y="85" width="10" height="12" rx="1" fill="#64748B" opacity="0.3" />
    ))}
    {[138,155].map((x,i) => (
      <rect key={`s2${i}`} x={x} y="108" width="10" height="12" rx="1" fill="#64748B" opacity="0.3" />
    ))}
    <line x1="0" y1="160" x2="200" y2="160" stroke="#94A3B8" strokeWidth="2" opacity="0.4" />
    <circle cx="15" cy="130" r="12" fill="#CBD5E1" opacity="0.4" />
    <rect x="13" y="140" width="4" height="20" fill="#CBD5E1" opacity="0.3" />
  </svg>
);

// ─── Greeting ─────────────────────────────────────────────────────────────────

// Greeting by the member's own clock (it is about their time of day).
const getGreeting = (t) => {
  const h = new Date().getHours();
  if (h < 12) return t("card.greeting.morning");
  if (h < 17) return t("card.greeting.afternoon");
  return t("card.greeting.evening");
};

// ─── Notification type meta ───────────────────────────────────────────────────

function notifMeta(n) {
  const c = (n.content ?? "").toLowerCase();
  if (c.includes("payment") || c.includes("receipt"))
    return { Icon: CreditCard, color: "text-emerald-600", bg: "bg-emerald-50" };
  if (c.includes("question") || c.includes("answer"))
    return { Icon: HelpCircle, color: "text-amber-600",   bg: "bg-amber-50"   };
  if (c.includes("notice"))
    return { Icon: FileText,   color: "text-blue-600",    bg: "bg-blue-50"    };
  return   { Icon: Bell,       color: "text-gray-500",    bg: "bg-gray-100"   };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function OverviewCard({
  onGoToPayment,
  onGoToNotices,
  onGoToFAQs,
  memberProfile,
  breakdown,
  loadingBreakdown,
  breakdownError = false,
  joinDate,
}) {
  const { axios, getToken } = useAppContext();
  const { t } = useTranslation("overview");

  const [notices,             setNotices]             = useState([]);
  const [loadingNotices,      setLoadingNotices]      = useState(true);
  const [memberNotifications, setMemberNotifications] = useState([]);
  const [loadingNotifs,       setLoadingNotifs]       = useState(true);
  const [pendingQCount,       setPendingQCount]       = useState(0);

  const fetchNotices = useCallback(async () => {
    try {
      const { data } = await axios.get("/api/notices", { params: { limit: 3 } });
      if (data.success) setNotices((data.notices ?? []).slice(0, 3));
    } catch { /* empty state */ }
    finally { setLoadingNotices(false); }
  }, [axios]);

  const fetchNotifications = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/notifications/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        setMemberNotifications((data.notifications ?? data.payments ?? []).slice(0, 5));
      }
    } catch { /* empty state */ }
    finally { setLoadingNotifs(false); }
  }, [axios, getToken]);

  const fetchPendingQuestions = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/faqs/pending/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        setPendingQCount((data.questions ?? data.pending ?? []).length);
      }
    } catch { /* silent */ }
  }, [axios, getToken]);

  useEffect(() => {
    fetchNotices();
    fetchNotifications();
    fetchPendingQuestions();
  }, [fetchNotices, fetchNotifications, fetchPendingQuestions]);

  // Derived values
  const firstName          = memberProfile?.name?.split(" ")[0] ?? t("card.fallbackName");
  const totalDue           = breakdown?.totalDue      ?? 0;
  const isPaid             = breakdown?.paymentStatus === "Paid";
  const plots              = Array.isArray(memberProfile?.plots) ? memberProfile.plots : [];
  const lastPayment        = breakdown?.lastPayment   ?? null;
  const nextDue            = breakdown?.nextDueMonth  ?? null;


  if (loadingBreakdown) return <OverviewSkeleton />;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0  }}
      transition={{ duration: 0.25 }}
      // MAX-WIDTH CONTAINER — this is the key fix for full-bleed stretch
      className="max-w-6xl mx-auto px-4 md:px-6 py-6 space-y-4"
    >

      {/* ── 1. Hero greeting — warm gradient, complements the navy sidebar ── */}
{/* ── 1. Hero greeting — navy, matches sidebar exactly via bg-sidebar token.
       Gold appears only as a soft glow + thin top line, not a full wash. ── */}
{/* ── 1. Hero greeting — soft, soothing light gradient.
       Sidebar remains the ONLY dark anchor on the page; hero, topbar,
       and content all stay light so they read as one calm zone rather
       than competing with the sidebar for "dark and important." ── */}
<div className="relative rounded-2xl overflow-hidden
  bg-[var(--dashboard-accent-soft)]
  border border-blue-100">

  {/* Thin gold accent line — same motif as the sidebar's top accent bar.
      This is the one deliberate visual echo tying hero + sidebar
      together as "the same design system," without matching their
      full background color. */}
  <div className="absolute top-0 left-0 right-0 h-[2px]
    bg-[var(--color-secondary)]" />

  <div className="absolute right-0 top-0 bottom-0 w-40 md:w-56
    flex items-end justify-end pointer-events-none select-none opacity-[0.35]">
    <BuildingIllustration />
  </div>

  <div className="relative z-10 p-5 md:p-7
    flex flex-col sm:flex-row sm:items-start justify-between gap-4">

    {/* Left */}
    <div className="flex-1 min-w-0">
      <p className="text-slate-500 text-sm font-medium mb-1">
        {getGreeting(t)}, {firstName}
      </p>
      <h1 className="text-slate-800 text-xl md:text-2xl font-semibold
        font-playfair leading-tight mb-1">
        {t("card.welcome")}
      </h1>

      <div className="mt-3 inline-flex items-center px-3 py-1.5
        bg-white rounded-full border border-slate-200 shadow-sm">
        <span className="text-slate-600 text-xs">
          {new Date().toLocaleDateString(getLocale(i18n.resolvedLanguage), {
            weekday: "long", day: "numeric",
            month: "long", year: "numeric",
            timeZone: "Asia/Dhaka",
          })}
        </span>
      </div>
    </div>

    {/* Right — membership details. Members open the dashboard to check
        "my number / my plot" often (forms, office visits), so it stays one
        glance away, the way account portals show the account / unit
        number next to the greeting. */}
    <dl className="w-full sm:w-64 shrink-0 rounded-xl border border-slate-200 bg-white/90
      p-4 shadow-sm divide-y divide-slate-100">
      <div className="flex items-baseline justify-between gap-3 pb-2.5">
        <dt className="text-xs text-slate-500">{t("card.memberId")}</dt>
        <dd className="font-mono text-sm font-semibold text-slate-900">
          {memberProfile?.membershipNo ?? "—"}
        </dd>
      </div>
      <div className="flex items-baseline justify-between gap-3 py-2.5">
        <dt className="text-xs text-slate-500">{t("card.plots")}</dt>
        <dd className="text-right text-sm font-semibold text-slate-900">
          {plots.length === 0
            ? "—"
            : plots.map((plot) => (
                <span key={`${plot.plotNo}-${plot.plotSize}`} className="block">
                  {t("card.plotWithSize", { plot: plot.plotNo, size: plot.plotSize })}
                </span>
              ))}
        </dd>
      </div>
      <div className="flex items-baseline justify-between gap-3 pt-2.5">
        <dt className="text-xs text-slate-500">{t("card.designation")}</dt>
        <dd className="min-w-0 truncate text-right text-sm font-semibold text-slate-900">
          {memberProfile?.designation || "—"}
        </dd>
      </div>
    </dl>

  </div>
</div>

      {/* ── 2. Payments — the one thing a member must act on, so it sits
             right under the greeting (it used to be a strip at the bottom,
             with a second "Payment Status" card repeating it). ── */}
      <section
        aria-labelledby="overview-payments"
        className="rounded-2xl border border-gray-200 bg-white p-5 md:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="overview-payments" className="text-sm font-semibold text-gray-800">
            {t("card.paymentOverview")}
          </h2>
          <button
            type="button"
            onClick={onGoToPayment}
            className="hidden sm:inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold
              rounded-xl bg-[var(--color-primary)] text-white hover:opacity-90 transition-opacity"
          >
            {t("card.viewPaymentDetails")}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-xs text-gray-500">{t("card.dueAmount")}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular-nums ${
              breakdownError ? "text-gray-400" : isPaid ? "text-emerald-600" : "text-amber-700"
            }`}>
              {breakdownError
                ? t("card.dueUnavailable")
                : isPaid
                  ? t("card.dueAllClear")
                  : formatTaka(totalDue)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">{t("card.nextDue")}</dt>
            <dd className="mt-1 text-base font-semibold text-gray-800">
              {nextDue ? formatMonthYear(nextDue.month, nextDue.year) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">{t("card.lastPayment")}</dt>
            <dd className="mt-1 text-base font-semibold text-gray-800">
              {lastPayment ? (
                <>
                  {formatTaka(lastPayment.amount)}
                  <span className="ml-1.5 text-sm font-normal text-gray-500">
                    {formatDate(lastPayment.paidAt)}
                  </span>
                </>
              ) : "—"}
            </dd>
          </div>
        </dl>

        {/* Phones: full-width button under the figures (easy to tap). */}
        <button
          type="button"
          onClick={onGoToPayment}
          className="mt-5 flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold
            rounded-xl bg-[var(--color-primary)] text-white hover:opacity-90 transition-opacity sm:hidden"
        >
          {t("card.viewPaymentDetails")}
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {/* Only shown while the member has a question waiting for an answer. */}
      {pendingQCount > 0 && (
        <button
          type="button"
          onClick={onGoToFAQs}
          className="flex w-full items-center gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-3.5
            text-left text-sm text-gray-700 hover:bg-gray-50 transition-colors"
        >
          <HelpCircle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span className="flex-1">{t("card.questionsWaiting", { count: pendingQCount })}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden="true" />
        </button>
      )}

      {/* ── 3. Notices + notifications ───────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">

        {/* Recent Notices — 3 cols */}
        <div className="lg:col-span-3 bg-white rounded-2xl border
          border-gray-200 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4
            border-b border-gray-100">
            <div className="flex items-center gap-2">
              {/* FileText icon instead of Bell — avoids confusion with action bell */}
              <FileText className="h-4 w-4 text-gray-400" />
              <h3 className="text-sm font-semibold text-gray-800">
                {t("card.recentNotices")}
              </h3>
            </div>
            <button
              onClick={onGoToNotices}
              className="text-xs font-semibold text-[var(--color-primary)]
                hover:underline flex items-center gap-1"
            >
              {t("card.viewAll")} <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {loadingNotices ? (
            <div className="p-5 space-y-3">
              {[1,2,3].map(i => (
                <div key={i} className="flex gap-3 animate-pulse">
                  <div className="w-12 h-12 bg-gray-200 rounded-xl flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-gray-200 rounded w-3/4" />
                    <div className="h-3 bg-gray-200 rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : notices.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <FileText className="h-7 w-7 text-gray-200 mx-auto mb-2" />
              <p className="text-sm text-gray-400">{t("card.noNotices")}</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {notices.map(notice => {
                const isNew = Date.now() - new Date(notice.createdAt).getTime()
                  < 7 * 24 * 60 * 60 * 1000;
                return (
                  <Link
                    key={notice._id}
                    to={`/notices/${notice._id}`}
                    className="flex items-start gap-3.5 px-5 py-4
                      hover:bg-gray-50 transition-colors group"
                  >
                    <div className="w-12 h-12 rounded-xl bg-gray-100
                      flex-shrink-0 overflow-hidden border border-gray-100">
                      {notice.image ? (
                        <img src={cloudinaryImage(notice.image, IMG.thumb)} alt={notice.title}
                          loading="lazy" decoding="async"
                          className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-slate-50">
                          <FileText className="h-5 w-5 text-slate-300" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <p className="text-sm font-semibold text-gray-800 truncate
                          group-hover:text-[var(--color-primary)] transition-colors">
                          {notice.title}
                        </p>
                        {isNew && (
                          <span className="flex-shrink-0 text-[11px] font-bold
                            px-1.5 py-0.5 bg-blue-100 text-blue-700
                            rounded-full uppercase tracking-wide">
                            {t("card.new")}
                          </span>
                        )}
                      </div>
                      {notice.summary && (
                        <p className="text-xs text-gray-500 line-clamp-1">
                          {notice.summary}
                        </p>
                      )}
                      <p className="text-[11px] text-gray-400 mt-1">
                        {formatDate(notice.date || notice.createdAt)}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-gray-300
                      group-hover:text-[var(--color-primary)]
                      flex-shrink-0 mt-1 transition-colors" />
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Latest Notifications — 2 cols */}
        <div className="lg:col-span-2 bg-white rounded-2xl border
          border-gray-200 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4
            border-b border-gray-100">
            <div className="flex items-center gap-2">
  <Bell className="h-4 w-4 text-gray-400" />
  <h3 className="text-sm font-semibold text-gray-800">
    {t("card.latestNotifications")}
  </h3>
</div>
          </div>

          {loadingNotifs ? (
            <div className="p-5 space-y-3">
              {[1,2,3].map(i => (
                <div key={i} className="flex gap-3 animate-pulse">
                  <div className="w-6 h-6 bg-gray-200 rounded-full flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 bg-gray-200 rounded" />
                    <div className="h-2.5 bg-gray-200 rounded w-2/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : memberNotifications.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <Activity className="h-7 w-7 text-gray-200 mx-auto mb-2" />
              <p className="text-sm text-gray-400">{t("card.noNotifications")}</p>
            </div>
          ) : (
            // Latest 5, newest first, no inner scrollbar. The bell holds the
            // longer list and "mark as read".
            <div className="divide-y divide-gray-50">
              {memberNotifications.map(n => {
                const { Icon: NIcon, bg: nBg, color: nColor } = notifMeta(n);
                return (
                  <div key={n._id}
                    className="flex items-start gap-3 px-5 py-3.5
                      hover:bg-gray-50 transition-colors">
                    <div className={`w-6 h-6 rounded-full flex items-center
                      justify-center flex-shrink-0 mt-0.5 ${nBg}`}>
                      <NIcon className={`h-3 w-3 ${nColor}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-xs leading-relaxed line-clamp-2 ${
                        n.isRead === false ? "font-semibold text-gray-900" : "text-gray-700"
                      }`}>
                        {n.content}
                      </p>
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {formatDate(n.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

    </motion.div>
  );
}