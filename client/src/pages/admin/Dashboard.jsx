// client/src/pages/admin/Dashboard.jsx
//
// CHANGE: Recent Activity section added at the bottom.
// Reads from adminOnly notifications already stored by the backend
// whenever members submit questions, request admin access, or pay.
// No new API endpoint needed — GET /api/notifications already exists.
// fetchDashboard already polls every 60s so activity updates automatically.
// All other sections unchanged.

import React, { useEffect, useState, useRef, useCallback } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  Users,
  TrendingUp,
  AlertCircle,
  DollarSign,
  Activity,
  MessageSquare,
  ShieldCheck,
  CreditCard,
  Bell,
  HelpCircle,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "react-hot-toast";
import { useAppContext } from "../../context/AppContext";
import { formatAmount } from "../../utils/formatMoney";

import usePageTitle from "../../hooks/usePageTitle";
import AdminPageHeader from "../../components/admin/AdminPageHeader";
import { formatDate, getDhakaYearMonth } from "../../utils/formatDate";
import { ClipboardList, CheckCircle2, ChevronRight } from "lucide-react";

const MONTH_NAMES = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Maps notification type → icon + color for the activity feed
const ACTIVITY_META = {
  Question: {
    icon: HelpCircle,
    color: "text-amber-500",
    bg: "bg-amber-50",
    label: "New question",
  },
  Payment: {
    icon: CreditCard,
    color: "text-emerald-500",
    bg: "bg-emerald-50",
    label: "Payment received",
  },
  AdminApproved: {
    icon: ShieldCheck,
    color: "text-purple-500",
    bg: "bg-purple-50",
    label: "Admin access request",
  },
  AdminRejected: {
    icon: ShieldCheck,
    color: "text-red-400",
    bg: "bg-red-50",
    label: "Admin request",
  },
  Member: {
    icon: Users,
    color: "text-blue-400",
    bg: "bg-blue-50",
    label: "New member",
  },
  MemberUpdate: {
    icon: Users,
    color: "text-gray-400",
    bg: "bg-gray-100",
    label: "Profile updated",
  },
  Notice: {
    icon: Bell,
    color: "text-blue-400",
    bg: "bg-blue-50",
    label: "Notice published",
  },
  ServiceRequest: {
    icon: ClipboardList,
    color: "text-teal-500",
    bg: "bg-teal-50",
    label: "Service request",
  },
  // FAQ intentionally omitted — admin-self-generated, no signal value
};

// Types to suppress from the activity feed display
const HIDDEN_ACTIVITY_TYPES = new Set(["FAQ"]);

// Dashboard lists are short previews with a fixed number of rows, newest (or
// highest) first, and a "View all" link to the full page — no inner scroll
// areas. New items push the oldest off the bottom; nothing is deleted.
const DASHBOARD_LIST_SIZE = 5;
const ACTIVITY_LIST_SIZE = 8;

const ActivityIcon = ({ type }) => {
  const meta = ACTIVITY_META[type] ?? ACTIVITY_META.Member;
  const Icon = meta.icon;
  return (
    <div
      className={`w-7 h-7 rounded-full flex items-center
      justify-center flex-shrink-0 ${meta.bg}`}
    >
      <Icon className={`h-3.5 w-3.5 ${meta.color}`} />
    </div>
  );
};

// ── Needs your attention ─────────────────────────────────────────────────
// Work waiting for an admin, from live counts (GET /api/admin/attention, loaded
// by the admin Layout). A row disappears when its work is done. This replaces
// the old static "Quick Actions" links, which only repeated the sidebar.
const ATTENTION_ROWS = [
  { key: "gatewayPayments", one: "online payment to confirm", many: "online payments to confirm", path: "/admin/payments", icon: CreditCard },
  { key: "offlinePayments", one: "offline payment report to check", many: "offline payment reports to check", path: "/admin/payments?tab=manual", icon: CreditCard },
  { key: "latePayments", one: "late online payment to settle", many: "late online payments to settle", path: "/admin/payments", icon: AlertCircle },
  { key: "adminRequests", one: "admin access request", many: "admin access requests", path: "/admin/manage-members?view=admin-requests", icon: ShieldCheck },
  { key: "questions", one: "member question to answer", many: "member questions to answer", path: "/admin/manage-faqs", icon: HelpCircle },
  { key: "serviceRequests", one: "new service request", many: "new service requests", path: "/admin/service-requests", icon: ClipboardList },
];

const NeedsAttention = ({ counts }) => {
  const rows = counts ? ATTENTION_ROWS.filter((row) => counts[row.key] > 0) : [];

  return (
    <>
      <h3 className="text-base font-semibold text-gray-800 mb-4">
        Needs your attention
      </h3>
      {!counts ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg bg-gray-50 p-4">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-gray-800">All caught up</p>
            <p className="mt-0.5 text-xs text-gray-500">
              Nothing is waiting for you right now.
            </p>
          </div>
        </div>
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {rows.map(({ key, one, many, path, icon: Icon }) => {
            const n = counts[key];
            return (
              <li key={key}>
                <Link
                  to={path}
                  className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm text-gray-700 transition-colors hover:bg-gray-50"
                >
                  <Icon className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold tabular-nums text-gray-900">{n}</span>{" "}
                    {n === 1 ? one : many}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
};

const Dashboard = () => {
  const { axios, getToken } = useAppContext();
  // Live "waiting" counts, loaded once by the admin Layout (also used for the
  // sidebar badges), so this page makes no extra request for them.
  const { attention } = useOutletContext() ?? {};
  usePageTitle("Admin Dashboard");

  const [dashData, setDashData] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const isFirstLoad = useRef(true);

  // Fetch main dashboard metrics
  const fetchDashboard = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true);
        const token = await getToken();
        const { data } = await axios.get("/api/admin/dashboard", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (data.success) setDashData(data);
      } catch (error) {
        console.error("Admin dashboard fetch error:", error.message);
        if (!silent) toast.error("Failed to load dashboard data");
      } finally {
        setLoading(false);
        isFirstLoad.current = false;
      }
    },
    [axios, getToken],
  );

  // Fetch admin activity feed separately — lightweight, frequent
  const fetchActivity = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/notifications", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) setActivity(data.notifications ?? []);
    } catch {
      // Silent
    }
  }, [axios, getToken]);

  useEffect(() => {
    fetchDashboard(false);
    fetchActivity();
    // FE-FIX-024: poll only while the tab is visible (as the other pages do).
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchDashboard(true);
      fetchActivity();
    }, 60_000);
    return () => clearInterval(interval);
  }, [fetchDashboard, fetchActivity]);

  if (loading || !dashData) {
    return (
      <div className="flex justify-center items-center h-[60vh]">
        <div
          className="animate-spin h-8 w-8 border-2 border-gray-400
          border-t-transparent rounded-full"
        />
      </div>
    );
  }

  const { metrics, trend, outstanding, chargeAnalytics, recentPayments } =
    dashData;

  const statCards = [
    {
      name: "Total Members",
      value: metrics.totalMembers,
      sub: `${metrics.membersPaid} fully paid`,
      icon: <Users className="h-5 w-5" />,
      path: "/admin/manage-members",
      color: "bg-blue-50 border-blue-200",
      text: "text-blue-700",
    },
    {
      name: "This Month",
      value: `৳${formatAmount(metrics.thisMonthCollection)}`,
      sub: `৳${formatAmount(metrics.todayCollection)} today`,
      icon: <DollarSign className="h-5 w-5" />,
      path: "/admin/payments",
      color: "bg-emerald-50 border-emerald-200",
      text: "text-emerald-700",
    },
    {
      name: "Outstanding",
      value: `৳${formatAmount(metrics.totalOutstanding)}`,
      sub: `${metrics.membersWithDues} members with dues`,
      icon: <AlertCircle className="h-5 w-5" />,
      path: "/admin/payments",
      color: "bg-red-50 border-red-200",
      text: "text-red-700",
    },
  ];

  return (
    <div className="w-full bg-white">
      <div>
        <AdminPageHeader
          title="Dashboard"
          description="Collections, dues and recent activity at a glance."
        />

        {/* ── Stat cards — unchanged ─────────────────────────────────── */}
        {/* Pending payments moved to "Needs your attention" (with the other
            waiting work), so the cards keep to money and members. */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 lg:gap-5 mb-8">
          {statCards.map((card, i) => (
            <motion.div
              key={card.name}
              initial={isFirstLoad.current ? { opacity: 0, y: 20 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08 }}
            >
              <Link
                to={card.path}
                className={`flex items-start gap-4 p-5 border rounded-xl
                  hover:shadow-md transition-all duration-200 ${card.color}`}
              >
                <div
                  className={`p-2 rounded-lg bg-white shadow-sm ${card.text}`}
                >
                  {card.icon}
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                    {card.name}
                  </p>
                  <p className={`text-xl font-bold mt-0.5 ${card.text}`}>
                    {card.value}
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5">{card.sub}</p>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>

        {/* ── Trend + Needs your attention ──────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
          <motion.div
            initial={isFirstLoad.current ? { opacity: 0, y: 12 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="lg:col-span-2 bg-white border border-gray-100 rounded-xl p-6 shadow-sm flex flex-col"
          >
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-slate-50 border border-slate-100 rounded-lg">
                  <TrendingUp className="h-4 w-4 text-slate-700" />
                </div>
                <div>
                  <h3 className="font-playfair text-base font-semibold text-gray-900 tracking-tight">
                    Collection Trend
                  </h3>
                  <p className="text-xs text-gray-400">
                    12-month transaction volume
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-5 text-xs font-medium text-gray-500">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-800" />
                  <span>
                    This Month:{" "}
                    <strong className="text-slate-900 font-semibold">
                      ৳{formatAmount(metrics.thisMonthCollection)}
                    </strong>
                  </span>
                </div>
                <div className="h-3 w-[1px] bg-gray-200" />
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
                  <span>
                    All Time:{" "}
                    <strong className="text-slate-900 font-semibold">
                      ৳{formatAmount(metrics.totalCollection)}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Chart */}
            {trend.length > 0 ? (
              (() => {
                const maxCollected = Math.max(
                  ...trend.map((t) => t.collected),
                  1,
                );
                const { month: currentMonth, year: currentYear } =
                  getDhakaYearMonth();

                // Three Y-axis grid lines at 25%, 50%, 75% of max
                const gridLines = [0.75, 0.5, 0.25];

                return (
                  <div className="flex flex-col flex-1">
                    <div className="relative flex gap-2 items-end h-44">
                      {/* Y-axis grid lines — purely visual, no layout impact */}
                      <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-0">
                        {gridLines.map((fraction) => (
                          <div
                            key={fraction}
                            className="w-full border-t border-dashed border-gray-100"
                            style={{ marginTop: `${(1 - fraction) * 100}%` }}
                          />
                        ))}
                      </div>

                      {trend.map((point, idx) => {
                        const heightPct = Math.round(
                          (point.collected / maxCollected) * 100,
                        );
                        const hasData = point.collected > 0;
                        const isThisMonth =
                          point.month === currentMonth &&
                          point.year === currentYear;

                        return (
                          <div
                            key={`${point.year}-${point.month}`}
                            className="flex-1 flex flex-col items-center justify-end h-full group relative"
                          >
                            {/* Tooltip — fixed width, won't clip */}
                            {hasData && (
                              <div
                                className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2
                    bg-gray-900 text-white text-[10px] font-medium px-2.5 py-1.5
                    rounded-lg shadow-lg opacity-0 group-hover:opacity-100
                    transition-opacity duration-150 whitespace-nowrap pointer-events-none z-30"
                              >
                                <span className="block text-gray-400 text-[9px] mb-0.5">
                                  {MONTH_NAMES[point.month]} {point.year}
                                </span>
                                ৳{formatAmount(point.collected)}
                              </div>
                            )}

                            {/* Bar */}
                            <div
                              className="w-full flex flex-col justify-end"
                              style={{ height: "100%" }}
                            >
                              <motion.div
                                initial={{ scaleY: 0, originY: 1 }}
                                animate={{ scaleY: 1 }}
                                transition={{
                                  delay: 0.15 + idx * 0.04,
                                  duration: 0.45,
                                  ease: [0.33, 1, 0.68, 1],
                                }}
                                style={{
                                  height: hasData
                                    ? `${Math.max(heightPct, 4)}%`
                                    : "2px",
                                  transformOrigin: "bottom",
                                }}
                                className={`w-full rounded-t-[3px] transition-colors duration-150
                      ${
                        isThisMonth
                          ? "bg-slate-800 group-hover:bg-slate-700"
                          : hasData
                            ? "bg-slate-300 group-hover:bg-slate-400"
                            : "bg-gray-100"
                      }`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Month labels — outside chart area, clean baseline */}
                    <div className="flex gap-2 mt-2.5">
                      {trend.map((point) => {
                        const isThisMonth =
                          point.month === currentMonth &&
                          point.year === currentYear;
                        return (
                          <div
                            key={`label-${point.year}-${point.month}`}
                            className="flex-1 text-center"
                          >
                            <span
                              className={`text-[10px] font-medium transition-colors
                  ${
                    isThisMonth
                      ? "text-slate-800 font-semibold"
                      : "text-gray-400"
                  }`}
                            >
                              {MONTH_NAMES[point.month]}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            ) : (
              <div
                className="flex-1 flex items-center justify-center text-gray-400
      text-xs font-medium bg-gray-50 rounded-xl border border-dashed border-gray-200 h-44"
              >
                No payment history found
              </div>
            )}
          </motion.div>

          <motion.div
            initial={isFirstLoad.current ? { opacity: 0, y: 16 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            // Phones: shown above the chart, since it is the part to act on.
            className="order-first lg:order-none bg-white border border-gray-200 rounded-xl p-5 sm:p-6 shadow-sm"
          >
            <NeedsAttention counts={attention} />
          </motion.div>
        </div>

        {/* ── Outstanding + Recent Payments — unchanged ──────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <motion.div
            initial={isFirstLoad.current ? { opacity: 0, y: 16 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 }}
            className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-playfair text-base font-semibold text-gray-800">
                Highest Outstanding
              </h3>
              {/* Full list = the Outstanding Dues report (every member with
                  dues, highest first, with PDF / CSV). */}
              <Link
                to="/admin/reports/outstanding"
                className="text-xs font-semibold text-[var(--color-primary)] hover:underline"
              >
                View all
              </Link>
            </div>
            {outstanding.members.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">
                All members are paid up 🎉
              </p>
            ) : (
              <div className="space-y-3">
                {outstanding.members.slice(0, DASHBOARD_LIST_SIZE).map((item) => (
                  <div
                    key={item.memberId}
                    className="flex items-center justify-between py-2
                      border-b border-gray-50 last:border-0"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-800">
                        {item.member?.name || "Unknown"}
                      </p>
                      <p className="text-xs text-gray-400">
                        {item.member?.membershipNo || "—"}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-red-600">
                      ৳{formatAmount(item.totalDue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>

          <motion.div
            initial={isFirstLoad.current ? { opacity: 0, y: 16 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
            className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-playfair text-base font-semibold text-gray-800">
                Recent Payments
              </h3>
              {/* Full list = the Collection report (all payments for a
                  period, with PDF / CSV). */}
              <Link
                to="/admin/reports/collection"
                className="text-xs font-semibold text-[var(--color-primary)] hover:underline"
              >
                View all
              </Link>
            </div>
            {recentPayments.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">
                No payments yet
              </p>
            ) : (
              <div className="space-y-3">
                {recentPayments.slice(0, DASHBOARD_LIST_SIZE).map((payment) => (
                  <div
                    key={payment._id}
                    className="flex items-center justify-between py-2
                      border-b border-gray-50 last:border-0"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-800">
                        {payment.member?.name || "Unknown"}
                      </p>
                      <p className="text-xs text-gray-400">
                        {payment.receiptNumber} · {formatDate(payment.paidAt)}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-emerald-600">
                      ৳{formatAmount(payment.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        </div>

        {/* ── Extra charge analytics — unchanged ─────────────────────── */}
        {chargeAnalytics.length > 0 && (
          <motion.div
            initial={isFirstLoad.current ? { opacity: 0, y: 16 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45 }}
            className="mb-6 bg-white border border-gray-200 rounded-xl
              p-6 shadow-sm"
          >
            <h3 className="font-playfair text-base font-semibold text-gray-800 mb-4">
              Extra Charge Analytics
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left min-w-[480px]">
                <thead className="text-xs uppercase text-gray-400 bg-gray-50">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Charge Type</th>
                    <th className="px-4 py-2 font-semibold text-right">
                      Total Charged
                    </th>
                    <th className="px-4 py-2 font-semibold text-right">
                      Collected
                    </th>
                    <th className="px-4 py-2 font-semibold text-right">
                      Outstanding
                    </th>
                    <th className="px-4 py-2 font-semibold text-center">
                      Rate
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {chargeAnalytics.map((item) => (
                    <tr key={item.label} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-800">
                        {item.label}
                        <span className="ml-2 text-xs text-gray-400">
                          ({item.countTotal} members)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-gray-700">
                        ৳{formatAmount(item.totalCharged)}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-600 font-medium">
                        ৳{formatAmount(item.totalPaid)}
                      </td>
                      <td className="px-4 py-3 text-right text-red-500">
                        ৳{formatAmount(item.totalUnpaid)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 text-xs
                          font-semibold rounded-full ${
                            item.collectionRate >= 80
                              ? "bg-emerald-100 text-emerald-700"
                              : item.collectionRate >= 50
                                ? "bg-amber-100 text-amber-700"
                                : "bg-red-100 text-red-600"
                          }`}
                        >
                          {item.collectionRate}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}

        {/* ── Recent Activity — NEW ──────────────────────────────────── */}
        <motion.div
          initial={isFirstLoad.current ? { opacity: 0, y: 16 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm"
        >
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[var(--color-primary)]" />
              <h3 className="font-playfair text-base font-semibold text-gray-800">
                Recent Activity
              </h3>
            </div>
            <span className="text-xs text-gray-400">Latest {ACTIVITY_LIST_SIZE}</span>
          </div>

          {(() => {
            // Filter out admin-self-generated types before rendering
            // Newest first, a fixed number of rows (no inner scrollbar).
            // Older items drop off the bottom as new ones arrive; the
            // records themselves stay on their own pages.
            const visibleActivity = activity
              .filter((item) => !HIDDEN_ACTIVITY_TYPES.has(item.type) && ACTIVITY_META[item.type])
              .slice(0, ACTIVITY_LIST_SIZE);

            if (visibleActivity.length === 0) {
              return (
                <div className="flex flex-col items-center justify-center py-10">
                  <Activity className="h-8 w-8 text-gray-200 mb-3" />
                  <p className="text-sm text-gray-400">No recent activity</p>
                  <p className="text-xs text-gray-300 mt-1">
                    Member actions will appear here
                  </p>
                </div>
              );
            }

            return (
              <div className="space-y-0">
                {visibleActivity.map((item, index) => {
                  const meta = ACTIVITY_META[item.type];
                  // If type is unknown (future types), skip gracefully
                  if (!meta) return null;
                  const Icon = meta.icon;

                  return (
                    <motion.div
                      key={item._id}
                      initial={
                        isFirstLoad.current ? { opacity: 0, x: -8 } : false
                      }
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.5 + index * 0.04 }}
                      className="flex items-start gap-3 py-3 border-b
                border-gray-50 last:border-0"
                    >
                      {/* Type icon */}
                      <div
                        className={`w-7 h-7 rounded-full flex items-center
                justify-center flex-shrink-0 mt-0.5 ${meta.bg}`}
                      >
                        <Icon className={`h-3.5 w-3.5 ${meta.color}`} />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-700 leading-relaxed">
                          {item.content}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span
                            className={`text-[10px] font-semibold ${meta.color}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[10px] text-gray-300">·</span>
                          <span className="text-[11px] text-gray-400">
                            {formatDate(item.createdAt)}
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            );
          })()}
        </motion.div>
      </div>
    </div>
  );
};

export default Dashboard;
