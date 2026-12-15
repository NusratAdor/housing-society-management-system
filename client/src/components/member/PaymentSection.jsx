// client/src/components/member/PaymentSection.jsx
//
// CHANGE (this pass): the month range picker now extends 12 months
// beyond the member's real unpaid charges, showing "projected" future
// months (not yet billed — no MonthlyCharge exists for them yet) so a
// member can pay a full year ahead in one range selection, e.g. "August
// this year through July next year."
//
// Real unpaid months keep working exactly as before — selecting them
// populates selectedMonthlyIds and is allocated immediatelay at
// confirmation. Projected future months have no real charge ID yet, so
// selecting them instead adds to advanceAmount (banked credit), reusing
// the existing, already-deployed credit system: as each projected month
// actually arrives, chargeService.js's monthly cron auto-applies the
// banked credit to clear it, with zero new backend logic required here.
//
// The previous manual "add extra for future dues" input is retained as
// a separate free-form top-up (for an amount not tied to a specific
// month count), additive to whatever the picker contributes.
//
// Everything else — Opening-Balance-free summary card, Paid Through
// indicator, credit balance banner, extra charge checkboxes, receipt
// download, i18next usage, ExportControl — is unchanged.
//
// AUDIT Batch 4 (frontend, 2026-12-04):
//   FE-FIX-011  Receipt + statement downloads use downloadBlob (late
//               revoke; immediate revoke broke iOS Safari/Firefox) and
//               API_BASE_URL; one receipt download at a time; the
//               server's error message is shown.
//   FE-FIX-012  If the breakdown cannot be loaded, an error card with
//               "Try again" is shown — never a fake "৳0 outstanding".
//   FE-FIX-013  Back button from the payment gateway (page restored from
//               the browser cache) no longer leaves the Pay button stuck
//               on "paying"; dues are re-fetched.
//   FE-FIX-014  Only an https gateway URL from the server is followed.
//   FE-FIX-015  Money always "৳125,000" (same as PDF); month names follow
//               the UI language, not the phone's locale. The extra-charge
//               total is the server's totalExtraDue (no client sum).

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-hot-toast";
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Receipt,
  Loader2,
  Wallet,
  Clock,
  Info,
  Download,
  FileText,
  Sheet,
  CalendarRange,
  Smartphone,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { useAppContext } from "../../context/AppContext";
import {
  formatDate,
  getDhakaDateInputValue,
  getDhakaDateMonthsAgo,
} from "../../utils/formatDate";
import { formatAmount } from "../../utils/formatMoney";
import { downloadBlob, filenameFromResponse } from "../../utils/downLoadFile";
import { API_BASE_URL } from "../../utils/axiosInstance";
import { getApiErrorMessage } from "../../utils/apiError";
import { getLocale } from "../../utils/locale";
import ReportPaymentModal from "./ReportPaymentModal";

// The server waits up to 15 s for the payment gateway, then answers.
// The browser must wait longer than that, or it gives up first and shows
// a timeout even when the server is about to reply.
const CREATE_SESSION_TIMEOUT_MS = 30_000;

const PROVIDER_LABELS = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", upay: "Upay" };

// How a payment was made, for the history list ("Online", "bKash", "Bank deposit").
const channelOf = (payment, t) => {
  if (payment.isOpeningCredit) return t("channel.openingCredit");
  if (payment.gateway !== "manual") return t("channel.online");
  if (payment.method === "cash") return t("channel.cash");
  if (payment.method === "bank_transfer") return t("report.method.bank");
  return PROVIDER_LABELS[payment.provider] ?? t("report.method.mobile");
};

// Month name in the UI language (not the phone's locale). Built in UTC so
// the device timezone can never shift it to the previous month.
const monthName = (month, format = "long") =>
  new Intl.DateTimeFormat(getLocale(i18n.resolvedLanguage), {
    month: format,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2000, month - 1, 1)));

// Reads the JSON { message } a failed download endpoint returns.
const downloadErrorMessage = async (response, fallback) => {
  const body = await response.json().catch(() => ({}));
  if (response.status >= 500) return fallback;
  return typeof body.message === "string" && body.message ? body.message : fallback;
};

// FE-FIX-014: follow only an https URL (the SSLCommerz checkout page).
const redirectToGateway = (url) => {
  try {
    if (new URL(url).protocol === "https:") {
      window.location.assign(url);
      return true;
    }
  } catch {
    /* invalid URL */
  }
  return false;
};

const Skeleton = ({ className }) => (
  <div className={`animate-pulse bg-gray-100 rounded ${className}`} />
);

const SummaryCardSkeleton = () => (
  <div className="rounded-2xl border border-gray-200 p-5">
    <div className="flex items-center justify-between">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-24" />
        <Skeleton className="h-3 w-40" />
      </div>
      <Skeleton className="h-8 w-16" />
    </div>
  </div>
);

const STATUS_STYLES = {
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  pending: "bg-amber-50  text-amber-700   border-amber-200",
  failed: "bg-red-50    text-red-700     border-red-200",
  rejected: "bg-red-50    text-red-700     border-red-200",
};

const StatusBadge = ({ status }) => (
  <span
    className={`inline-block px-2 py-0.5 text-[11px] font-semibold
    rounded-full border ${STATUS_STYLES[status] || "bg-gray-100 text-gray-500"}`}
  >
    {status.charAt(0).toUpperCase() + status.slice(1)}
  </span>
);

// ─── ExportControl ────────────────────────────────────────────────────────────

// ─── ExportControl ────────────────────────────────────────────────────────────
// Positioning is measured, not guessed: after the panel mounts, its real
// rendered height is read via offsetHeight and used to decide whether it
// fits below the button or must flip above it. This stays correct
// regardless of content length, translation differences, or font size —
// a fixed height estimate was tried first and proved unreliable exactly
// because real content can exceed any guessed number.

const ExportControl = ({ t }) => {
  const { getToken } = useAppContext();
  const [open, setOpen] = useState(false);
  // null until the panel has been measured and positioned for THIS open —
  // used both to decide top/right and to gate visibility so the panel
  // never flashes at a stale or wrong position before it's placed.
  const [dropdownPos, setDropdownPos] = useState(null);
  const [startDate, setStartDate] = useState(() => getDhakaDateMonthsAgo(3));
  const [endDate, setEndDate] = useState(getDhakaDateInputValue);
  const [downloading, setDownloading] = useState(null);

  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const handleOpen = () => {
    // Force a fresh measurement every time it's reopened — the button's
    // position on screen may have changed (scroll, resize) since the
    // last time this was open.
    setDropdownPos(null);
    setOpen((o) => !o);
  };

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !panelRef.current) return;

    const btnRect = btnRef.current.getBoundingClientRect();
    const panelHeight = panelRef.current.offsetHeight;
    const margin = 8;
    const spaceBelow = window.innerHeight - btnRect.bottom;
    const opensUpward = spaceBelow < panelHeight + margin;

    setDropdownPos({
      top: opensUpward
        ? Math.max(btnRect.top - panelHeight - margin, margin)
        : btnRect.bottom + margin,
      right: window.innerWidth - btnRect.right,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target) &&
        btnRef.current &&
        !btnRef.current.contains(e.target)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = () => setOpen(false);
    window.addEventListener("scroll", handler, true);
    return () => window.removeEventListener("scroll", handler, true);
  }, [open]);

  const handleDownload = async (type) => {
    if (downloading) return;
    setDownloading(type);
    try {
      const token = await getToken();
      const query = new URLSearchParams({ startDate, endDate });
      const response = await fetch(
        `${API_BASE_URL}/api/reports/me/${type}?${query}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok) {
        toast.error(
          await downloadErrorMessage(
            response,
            t("toast.exportFailed", { format: type.toUpperCase() }),
          ),
        );
        return;
      }
      const blob = await response.blob();
      downloadBlob(
        blob,
        filenameFromResponse(
          response,
          `payment-history-${startDate}-${endDate}.${type}`,
        ),
      );
      setOpen(false);
    } catch {
      toast.error(t("toast.downloadFailed"));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="relative flex-shrink-0">
      <button
        ref={btnRef}
        onClick={handleOpen}
        className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold
          text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50
          hover:border-gray-300 transition-colors whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5" />
        {t("export.trigger")}
        <ChevronDown
          className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: dropdownPos ? 1 : 0, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.13 }}
            style={{
              position: "fixed",
              // Kept off-screen until the real height has been measured
              // and a correct position computed — this is what prevents
              // any flash at the wrong location.
              top: dropdownPos?.top ?? -9999,
              right: dropdownPos?.right ?? 0,
              zIndex: 9999,
            }}
            className="w-72 bg-white border border-gray-200 rounded-xl shadow-xl p-4"
          >
            <p
              className="text-[11px] font-semibold text-gray-400 uppercase
              tracking-wide mb-3 flex items-center gap-1.5"
            >
              <CalendarRange className="h-3 w-3" />
              {t("export.period")}
            </p>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">
                  {t("export.from")}
                </label>
                <input
                  type="date"
                  value={startDate}
                  max={endDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full p-1.5 border border-gray-200 rounded-lg
                    text-xs focus:outline-none focus:ring-2
                    focus:ring-[var(--color-primary)]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">
                  {t("export.to")}
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  max={getDhakaDateInputValue()}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full p-1.5 border border-gray-200 rounded-lg
                    text-xs focus:outline-none focus:ring-2
                    focus:ring-[var(--color-primary)]"
                />
              </div>
            </div>
            <div className="flex gap-2">
              {["pdf", "csv"].map((type) => (
                <button
                  key={type}
                  onClick={() => handleDownload(type)}
                  disabled={!!downloading}
                  className="flex-1 flex items-center justify-center gap-1.5
                    py-2 text-xs font-semibold text-gray-700 border border-gray-200
                    rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
                >
                  {downloading === type ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : type === "pdf" ? (
                    <FileText className="h-3.5 w-3.5" />
                  ) : (
                    <Sheet className="h-3.5 w-3.5" />
                  )}
                  {type.toUpperCase()}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ─── Main component ───────────────────────────────────────────────────────────

export default function PaymentSection({ onPaymentSuccess }) {
  const { axios, getToken } = useAppContext();

  const { t } = useTranslation("payment");

  const [breakdown, setBreakdown] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedMonthlyIds, setSelectedMonthlyIds] = useState([]);
  // Number of PROJECTED (not-yet-billed) future months currently
  // included in the picker's selected range. Kept separate from
  // selectedMonthlyIds because projected months have no real charge ID.
  const [selectedFutureCount, setSelectedFutureCount] = useState(0);

  const [selectedExtraIds, setSelectedExtraIds] = useState([]);

  const [loadingData, setLoadingData] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [paying, setPaying] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expandedPayment, setExpandedPayment] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState(null);
  // B6: null = closed; otherwise what the report covers.
  const [reportTarget, setReportTarget] = useState(null);
  // Cancel an unfinished online session: "idle" → "confirm" → "busy".
  const [cancelStep, setCancelStep] = useState("idle");

  const fetchBreakdown = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/payments/me/breakdown", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        setBreakdown(data);
        setLoadError(false);
        setSelectedMonthlyIds([]);
        setSelectedFutureCount(0);
        setSelectedExtraIds([]);
      } else {
        setLoadError(true);
      }
    } catch (err) {
      setLoadError(true);
      toast.error(getApiErrorMessage(err, i18n.t("payment:toast.loadFailed")));
    } finally {
      setLoadingData(false);
    }
  }, [axios, getToken]);

  const fetchHistory = useCallback(async () => {
    if (loadingHistory) return;
    setLoadingHistory(true);
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/payments/me/history", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) setHistory(data.history);
    } catch (err) {
      toast.error(getApiErrorMessage(err, i18n.t("payment:toast.historyFailed")));
    } finally {
      setLoadingHistory(false);
    }
  }, [axios, getToken, loadingHistory]);

  useEffect(() => {
    fetchBreakdown();
  }, [fetchBreakdown]);

  // FE-FIX-013: coming BACK from the gateway can restore this page from
  // the browser's back/forward cache with paying=true and old dues.
  useEffect(() => {
    const onPageShow = (event) => {
      if (event.persisted) {
        setPaying(false);
        fetchBreakdown();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [fetchBreakdown]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("payment_status");
    if (!status) return;
    window.history.replaceState({}, "", window.location.pathname);
    if (status === "VALID") {
      toast.success(t("toast.paymentReceived"));
      fetchBreakdown();
      onPaymentSuccess?.();
    } else if (status === "FAILED") {
      toast.error(t("toast.paymentFailed"));
    } else if (status === "CANCEL") {
      toast(t("toast.paymentCancelled"), { icon: "ℹ️" });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const realMonths = useMemo(
    () =>
      (breakdown?.unpaidMonthlyCharges ?? []).map((c) => ({
        id: String(c._id),
        month: c.month,
        year: c.year,
        amount: c.amount,
      })),
    [breakdown],
  );
  const realMonthCount = realMonths.length;

  // Prepay options come from the backend, priced at each month's real fee.
  const prepay = breakdown?.prepay ?? { coveredThrough: null, options: [], limit: null };

  // Up to 60 options: grouped by year (<optgroup>) so the native list stays
  // easy to scan; the browser/phone picker scrolls it. `value` stays the
  // option's position + 1, exactly as before.
  const prepayGroups = useMemo(() => {
    const groups = [];
    prepay.options.forEach((o, i) => {
      const last = groups.at(-1);
      if (last?.year === o.year) last.items.push({ o, value: i + 1 });
      else groups.push({ year: o.year, items: [{ o, value: i + 1 }] });
    });
    return groups;
  }, [prepay.options]);

  // Prepay ahead is only meaningful once nothing real is left unpaid —
  // paying ahead while a real month is still due would silently violate
  // the FIFO order every other part of the system enforces.
  const allRealMonthsSelected =
    realMonthCount === 0 ||
    realMonths.every((month) => selectedMonthlyIds.includes(month.id));

  // ── Month range picker ───────────────────────────────────────────────────
  // Two-click range selection over the combined (real + projected) list.
  // Real months populate selectedMonthlyIds as before. Projected months
  // populate selectedFutureCount, which is converted to an advanceAmount
  // contribution (count × currentFee) at payment time — routing through
  // the existing, already-deployed credit system with no backend change.
  // Single-click, FIFO cumulative selection over REAL unpaid months only —
  // clicking a month selects it and every unpaid month before it. Clicking
  // the currently-furthest-selected month again shrinks the selection back
  // by one. Always deterministic — no anchor state, nothing to reset.
  const handleRealMonthClick = useCallback(
    (index) => {
      const isFurthestSelected =
        selectedMonthlyIds.length === index + 1 &&
        selectedMonthlyIds[index] === realMonths[index].id;

      const next = realMonths
        .slice(0, isFurthestSelected ? index : index + 1)
        .map((m) => m.id);
      setSelectedMonthlyIds(next);

      // Prepay requires every real unpaid month to be covered first.
      if (next.length < realMonthCount) setSelectedFutureCount(0);
    },
    [selectedMonthlyIds, realMonths, realMonthCount],
  );

  // Prepay-ahead selection — a single value from the dropdown, not clicks.
  const handlePrepayMonthsChange = useCallback((e) => {
    setSelectedFutureCount(Number(e.target.value));
  }, []);

  const handleExtraToggle = useCallback((chargeId) => {
    setSelectedExtraIds((prev) =>
      prev.includes(chargeId)
        ? prev.filter((id) => id !== chargeId)
        : [...prev, chargeId],
    );
  }, []);

  const handleReceiptDownload = async (paymentId) => {
    if (downloadingReceipt) return;
    setDownloadingReceipt(paymentId);
    try {
      const token = await getToken();
      const response = await fetch(
        `${API_BASE_URL}/api/reports/me/receipt/${encodeURIComponent(paymentId)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok) {
        toast.error(
          await downloadErrorMessage(response, t("toast.receiptFailed")),
        );
        return;
      }
      const blob = await response.blob();
      downloadBlob(blob, filenameFromResponse(response, `receipt-${paymentId}.pdf`));
    } catch {
      toast.error(t("toast.receiptConnection"));
    } finally {
      setDownloadingReceipt(null);
    }
  };

  const selectedMonthlyTotal = useMemo(() => {
    if (!breakdown) return 0;
    return breakdown.unpaidMonthlyCharges
      .filter((c) => selectedMonthlyIds.includes(String(c._id)))
      .reduce((sum, c) => sum + c.amount, 0);
  }, [breakdown, selectedMonthlyIds]);

  const projectedFutureTotal =
    selectedFutureCount > 0
      ? (prepay.options[selectedFutureCount - 1]?.cost ?? 0)
      : 0;

  const selectedExtraTotal = useMemo(() => {
    if (!breakdown) return 0;
    return breakdown.unpaidExtraCharges
      .filter((c) => selectedExtraIds.includes(String(c._id)))
      .reduce((sum, c) => sum + c.amount, 0);
  }, [breakdown, selectedExtraIds]);

  const chargesSelectedTotal = selectedMonthlyTotal + selectedExtraTotal;
  const totalAdvanceAmount = projectedFutureTotal;
  const selectedTotal = chargesSelectedTotal + totalAdvanceAmount;

  const hasSelection =
    selectedMonthlyIds.length > 0 ||
    selectedExtraIds.length > 0 ||
    totalAdvanceAmount > 0;

  const handlePay = async () => {
    if (!hasSelection) {
      toast.error(t("toast.selectSomething"));
      return;
    }
    setPaying(true);
    try {
      const token = await getToken();

      const { data } = await axios.post(
        "/api/payments/create",
        {
          selectedMonthlyIds,
          selectedExtraIds,
          advanceAmount: totalAdvanceAmount,
        },
        { headers: { Authorization: `Bearer ${token}` }, timeout: CREATE_SESSION_TIMEOUT_MS },
      );
      if (data.success && data.url && redirectToGateway(data.url)) {
        return; // leaving for the gateway; keep the button disabled
      }
      toast.error(data.message || t("toast.startFailed"));
      setPaying(false);
    } catch (e) {
      toast.error(getApiErrorMessage(e, t("toast.payFailed")));
      setPaying(false);
    }
  };

  const unpaidExtra = breakdown?.unpaidExtraCharges ?? [];
  const last12 = breakdown?.last12Months ?? [];
  const currentFee = breakdown?.currentFee ?? 0;
  const totalDue = breakdown?.totalDue ?? 0;
  const totalMonthlyDue = breakdown?.totalMonthlyDue ?? 0;
  const totalExtraDue = breakdown?.totalExtraDue ?? 0;
  const isPaid = breakdown?.paymentStatus === "Paid";
  const lastPayment = breakdown?.lastPayment ?? null;
  const nextDueMonth = breakdown?.nextDueMonth ?? null;
  const paidThroughMonth = breakdown?.paidThroughMonth ?? null;
  const pendingPayment = breakdown?.pendingPayment ?? null;
  const manualSubmission = breakdown?.manualSubmission ?? null;
  const lastRejectedManual = breakdown?.lastRejectedManual ?? null;
  const paymentInFlight =
    !!pendingPayment ||
    !!breakdown?.awaitingConfirmationPayment ||
    !!manualSubmission;

  // B6: which ways to pay are open right now (server decides).
  const channels = breakdown?.paymentChannels ?? null;
  const onlineEnabled = channels?.online ?? true;
  const canReport = (channels?.mfs?.length ?? 0) > 0 || !!channels?.bank;
  // "bKash / Nagad / Bank deposit" — only what the society actually published.
  const offlineChannelNames = [
    ...(channels?.mfs ?? []).map((a) => PROVIDER_LABELS[a.provider] ?? a.provider),
    ...(channels?.bank ? [t("report.method.bank")] : []),
  ].join(" / ");
  const creditBalance = breakdown?.creditBalance ?? 0;
  const unpaidMonthCount = realMonthCount;
  const remainingAfterSelection = totalDue - chargesSelectedTotal;

  const oldestUnpaid = breakdown?.unpaidMonthlyCharges?.[0] ?? null;
  const creditShortfall = breakdown?.creditShortfall ?? 0;

  const shortfall = breakdown?.shortfall ?? null;
  const advanceLock = breakdown?.advanceLock ?? { locked: false, reason: null };

  const cancelOnlineSession = async () => {
    if (!pendingPayment) return;
    setCancelStep("busy");
    try {
      const token = await getToken();
      // The server asks the payment gateway first (it may timeout ~10 s).
      const { data } = await axios.post(
        `/api/payments/me/sessions/${pendingPayment.paymentId}/cancel`,
        {},
        { headers: { Authorization: `Bearer ${token}` }, timeout: 30_000 },
      );
      if (data.result === "PAID") toast.success(t("pending.foundPaid"), { duration: 6000 });
      else toast.success(t("pending.cancelled"));
      fetchBreakdown();
    } catch (e) {
      const unavailable = e?.response?.data?.code === "GATEWAY_CHECK_UNAVAILABLE";
      toast.error(unavailable ? t("pending.unavailable") : t("pending.cancelFailed"), { duration: 6000 });
      fetchBreakdown();
    } finally {
      setCancelStep("idle");
    }
  };

  const openReportForSelection = () => {
    if (!hasSelection) {
      toast.error(t("toast.selectSomething"));
      return;
    }
    setReportTarget({
      amount: selectedTotal,
      selection: {
        selectedMonthlyIds,
        selectedExtraIds,
        advanceAmount: totalAdvanceAmount,
      },
    });
  };

  const handleTopUp = async () => {
    if (creditShortfall <= 0) return;
    if (!onlineEnabled) {
      if (!canReport) return;
      setReportTarget({
        amount: creditShortfall,
        selection: {
          selectedMonthlyIds: [],
          selectedExtraIds: [],
          advanceAmount: creditShortfall,
        },
      });
      return;
    }
    setPaying(true);
    try {
      const token = await getToken();
      const { data } = await axios.post(
        "/api/payments/create",
        {
          selectedMonthlyIds: [],
          selectedExtraIds: [],
          advanceAmount: creditShortfall,
        },
        { headers: { Authorization: `Bearer ${token}` }, timeout: CREATE_SESSION_TIMEOUT_MS },
      );
      if (data.success && data.url && redirectToGateway(data.url)) {
        return; // leaving for the gateway; keep the button disabled
      }
      toast.error(data.message || t("toast.startFailed"));
      setPaying(false);
    } catch (e) {
      toast.error(getApiErrorMessage(e, t("toast.payFailed")));
      setPaying(false);
    }
  };

  const dueDescription = (() => {
    const mc = unpaidMonthCount;
    const ec = unpaidExtra.length;
    if (mc > 0 && ec > 0) {
      return t("summary.descBoth", {
        count: mc,
        monthCount: mc,
        chargeCount: ec,
      });
    }
    if (mc > 0) return t("summary.descMonthly", { count: mc });
    return t("summary.descExtra", { count: ec });
  })();

  // FE-FIX-012: never show amounts we could not load.
  if (!loadingData && (!breakdown || loadError)) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 font-outfit">
        <div className="flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold text-sm text-red-800">
              {t("loadError.title")}
            </p>
            <p className="text-xs text-red-600 mt-0.5">
              {t("loadError.message")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoadingData(true);
              fetchBreakdown();
            }}
            className="px-3 py-1.5 text-xs font-semibold text-red-700 border
              border-red-300 rounded-lg hover:bg-red-100 flex-shrink-0"
          >
            {t("loadError.retry")}
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4 font-outfit">
      {/* ── Summary card ──────────────────────────────────────────────── */}
      {loadingData ? (
        <SummaryCardSkeleton />
      ) : isPaid ? (
        <div className="rounded-2xl border bg-emerald-50 border-emerald-200 p-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-100 flex-shrink-0">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            </div>
            <div>
              <p className="font-semibold text-sm text-emerald-800">
                {t("summary.allClear")}
              </p>
              <p className="text-xs text-emerald-600 mt-0.5">
                {t("summary.allClearSub")}
              </p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-[11px] text-emerald-500 uppercase tracking-wide">
                {t("summary.monthlyFee")}
              </p>
              <p className="text-xl font-bold text-emerald-700 font-playfair">
                ৳{formatAmount(currentFee)}
              </p>
            </div>
          </div>
          {paidThroughMonth && (
            <p className="text-xs text-emerald-600 mt-3 pt-3 border-t border-emerald-100">
              {t("paidThrough")}{" "}
              <span className="font-semibold">{paidThroughMonth.label}</span>
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
          <div className="bg-amber-50 p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-amber-100 flex-shrink-0 mt-0.5">
                  <AlertCircle className="h-5 w-5 text-amber-600" />
                </div>
                <div>
                  <p className="font-semibold text-sm text-gray-800">
                    {t("summary.outstanding")}
                  </p>
                  <p className="text-2xl font-bold text-gray-900 font-playfair leading-tight mt-0.5">
                    ৳{formatAmount(totalDue)}
                  </p>
                  <p className="text-xs text-gray-500 mt-1 max-w-xs leading-relaxed">
                    {dueDescription}
                  </p>
                  {shortfall && (
                    <p className="text-xs font-semibold text-indigo-700 mt-1 max-w-xs leading-relaxed">
                      {t("summary.netAfterCredit", {
                        credit: formatAmount(creditBalance),
                        net: formatAmount(Math.max(0, totalDue - creditBalance)),
                      })}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  {t("summary.monthlyFee")}
                </p>
                <p className="text-xl font-bold text-gray-700 font-playfair">
                  ৳{formatAmount(currentFee)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-x divide-gray-100 border-t border-gray-100">
            <div className="p-3.5 text-center">
              <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                {t("summary.monthlyDues")}
              </p>
              <p className="text-sm font-bold text-gray-800 mt-0.5">
                ৳{formatAmount(totalMonthlyDue)}
              </p>
            </div>
            <div className="p-3.5 text-center">
              <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                {t("summary.extraCharges")}
              </p>
              <p className="text-sm font-bold text-gray-800 mt-0.5">
                ৳{formatAmount(totalExtraDue)}
              </p>
            </div>
          </div>

          {(nextDueMonth || lastPayment || paidThroughMonth) && (
            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3
              border-t border-gray-100 bg-gray-50/60"
            >
              {paidThroughMonth && (
                <div>
                  <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                    {t("paidThroughLabel")}
                  </p>
                  <p className="text-xs font-semibold text-gray-700 mt-0.5">
                    {paidThroughMonth.label}
                  </p>
                </div>
              )}
              {nextDueMonth && (
                <div>
                  <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                    {t("summary.nextDue")}
                  </p>
                  <p className="text-xs font-semibold text-gray-700 mt-0.5">
                    {monthName(nextDueMonth.month, "short")}{" "}
                    {nextDueMonth.year}
                  </p>
                </div>
              )}
              {lastPayment && (
                <div>
                  <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                    {t("summary.lastPayment")}
                  </p>
                  <p className="text-xs font-semibold text-gray-700 mt-0.5">
                    ৳{formatAmount(lastPayment.amount)} ·{" "}
                    {formatDate(lastPayment.paidAt, {
                      day: "numeric",
                      month: "short",
                    })}
                  </p>
                </div>
              )}
              {lastPayment?.receiptNumber && (
                <div>
                  <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                    {t("summary.receipt")}
                  </p>
                  <p className="text-[11px] font-mono font-semibold text-gray-600 mt-0.5">
                    {lastPayment.receiptNumber}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Credit balance banner ────────────────────────────────────── */}
      {!loadingData && creditBalance > 0 && (
        <div
          className="relative flex items-center gap-3 p-4 pl-5 bg-white
    border border-gray-200 rounded-xl overflow-hidden"
        >
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-indigo-500" />
          <div className="p-2 bg-indigo-50 rounded-lg flex-shrink-0">
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="text-sm">
            <p className="font-semibold text-gray-800">
              {t("credit.available")}{" "}
              <span className="text-indigo-600">
                ৳{formatAmount(creditBalance)}
              </span>
            </p>
            <p className="text-gray-500 text-xs mt-0.5">
              {shortfall
                ? t("credit.waitingForShortfall", {
                    month: monthName(shortfall.month),
                    year: shortfall.year,
                    amount: formatAmount(shortfall.amount),
                  })
                : t("credit.autoApplied")}
            </p>
          </div>
        </div>
      )}

      {/* ── Credit top-up ──────────────────────────────────────────── */}
      {!loadingData && shortfall && (
        <div
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 p-4
          bg-indigo-50 border border-indigo-200 rounded-xl"
        >
          <div className="text-sm">
            <p className="font-semibold text-indigo-900">
              {t("topUp.title", {
                month: monthName(shortfall.month),
                year: shortfall.year,
                amount: formatAmount(shortfall.amount),
              })}
            </p>
            <p className="text-xs text-indigo-700 mt-0.5">
              {t("topUp.body", {
                fee: formatAmount(shortfall.feeAmount),
                credit: formatAmount(shortfall.creditBalance),
              })}
            </p>
          </div>
          <button
            onClick={handleTopUp}
            disabled={paying || paymentInFlight || (!onlineEnabled && !canReport)}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 text-white
              text-xs font-semibold rounded-lg hover:bg-indigo-700
              disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0 self-start sm:self-auto"
          >
            {paying ? (
              <Loader2 className="animate-spin h-3.5 w-3.5" />
            ) : (
              t(onlineEnabled ? "topUp.button" : "topUp.reportButton", {
                amount: formatAmount(creditShortfall),
              })
            )}
          </button>
        </div>
      )}

      {/* ── Pending payment warning ────────────────────────────────────── */}
      {!loadingData && pendingPayment && (
        <div
          className="flex items-start gap-3 p-4 bg-amber-50 border
          border-amber-200 rounded-xl"
        >
          <Info className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm min-w-0 flex-1">
            <p className="font-semibold text-amber-800">{t("pending.title")}</p>
            <p className="text-amber-600 text-xs mt-0.5">
              {t("pending.body", {
                amount: formatAmount(pendingPayment.amount),
              })}
            </p>
            {cancelStep === "idle" ? (
              <button
                type="button"
                onClick={() => setCancelStep("confirm")}
                className="mt-2 text-xs font-semibold text-amber-800 underline underline-offset-2"
              >
                {t("pending.cancel")}
              </button>
            ) : (
              <div className="mt-2 p-3 bg-white border border-amber-200 rounded-lg">
                <p className="text-xs text-gray-700">{t("pending.cancelConfirm")}</p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <button
                    type="button"
                    onClick={cancelOnlineSession}
                    disabled={cancelStep === "busy"}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white
                      bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-50"
                  >
                    {cancelStep === "busy" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {cancelStep === "busy" ? t("pending.checking") : t("pending.cancelYes")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelStep("idle")}
                    disabled={cancelStep === "busy"}
                    className="px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50"
                  >
                    {t("pending.cancelNo")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── B6: reported payment waiting for the office ───────────────── */}
      {!loadingData && manualSubmission && (
        <div
          className="flex items-start gap-3 p-4 bg-blue-50 border
          border-blue-200 rounded-xl"
        >
          <Clock className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm min-w-0">
            <p className="font-semibold text-blue-800">
              {t("reported.title")}
            </p>
            <p className="text-blue-700 text-xs mt-0.5">
              {t("reported.body", {
                amount: formatAmount(manualSubmission.amount),
              })}
            </p>
            {manualSubmission.externalRef && (
              <p className="text-blue-600 text-xs mt-1 break-all">
                {t("reported.ref", { ref: manualSubmission.externalRef })}
              </p>
            )}
          </div>
        </div>
      )}

      {/* ── B6: last report the office could not accept ────────────────── */}
      {!loadingData && lastRejectedManual && (
        <div
          className="flex items-start gap-3 p-4 bg-red-50 border
          border-red-200 rounded-xl"
        >
          <XCircle className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm min-w-0">
            <p className="font-semibold text-red-800">
              {t("reportRejected.title", {
                amount: formatAmount(lastRejectedManual.amount),
              })}
            </p>
            <p className="text-red-700 text-xs mt-0.5 break-words">
              {t("reportRejected.reason", { reason: lastRejectedManual.reason })}
            </p>
            <p className="text-red-600 text-xs mt-1">
              {t("reportRejected.next")}
            </p>
          </div>
        </div>
      )}

      {!loadingData && breakdown?.awaitingConfirmationPayment && (
        <div
          className="flex items-start gap-3 p-4 bg-blue-50 border
          border-blue-200 rounded-xl"
        >
          <Info className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-blue-800">
              {t("awaiting.title")}
            </p>
            <p className="text-blue-600 text-xs mt-0.5">
              {t("awaiting.body", {
                amount: formatAmount(breakdown.awaitingConfirmationPayment.amount),
              })}
            </p>
          </div>
        </div>
      )}

      {/* ── 12-month history strip ─────────────────────────────────────── */}
      <div>
        <p
          className="text-[11px] font-semibold text-gray-400 uppercase
  tracking-widest mb-2"
        >
          {t("historyStripTitle")}
        </p>
        <div
          className="flex gap-1.5 overflow-x-auto pb-1"
          style={{ scrollbarWidth: "none" }}
        >
          {loadingData ? (
            Array.from({ length: 12 }).map((_, i) => (
              <Skeleton
                key={i}
                className="flex-shrink-0 w-12 h-10 rounded-lg"
              />
            ))
          ) : last12.length > 0 ? (
            last12.map(({ month, year, status }) => (
              <div
                key={`${month}-${year}`}
                title={`${monthName(month)} ${year} — ${status}`}
                className={`relative flex-shrink-0 flex flex-col items-center px-2.5 py-1.5
    rounded-lg text-xs font-semibold border cursor-default
    select-none min-w-[44px]
    ${
      status === "Paid"
        ? "bg-white border-gray-200 text-gray-700"
        : "bg-gray-50 border-gray-200 text-gray-400"
    }`}
              >
                {status === "Paid" && (
                  <span
                    className="absolute top-1.5 right-1.5 w-1.5 h-1.5
      rounded-full bg-emerald-500"
                  />
                )}
                <span>
                  {monthName(month, "short")}
                </span>
                <span className="text-[8px] opacity-60 font-normal">
                  {String(year).slice(2)}
                </span>
              </div>
            ))
          ) : (
            <p className="text-xs text-gray-400">—</p>
          )}
        </div>
      </div>

      {/* ── Monthly dues range picker — real unpaid months + projected
          future months (up to a year ahead), in one combined range
          selection. ──────────────────────────────────────────────────── */}
      {/* ── Monthly dues — real unpaid months (click to select through) ── */}
      <div className="border border-gray-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3">
          <div className="p-1.5 bg-blue-50 rounded-lg">
            <Wallet className="h-4 w-4 text-blue-600" />
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">
              {t("monthly.title")}
            </p>
            <p className="text-xs text-gray-400">
              {t("monthlySubtitle")}
            </p>
          </div>
        </div>

        <div className="p-5">
          {loadingData && (
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-9 w-28 rounded-xl" />
              ))}
            </div>
          )}

          {!loadingData && realMonthCount === 0 && (
            <div className="flex items-center gap-3 py-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-500 flex-shrink-0" />
              <p className="text-sm text-emerald-700 font-medium">
                {t("monthly.allPaid")}
              </p>
            </div>
          )}

          {!loadingData && realMonthCount > 0 && (
            <>
              {/* Many unpaid months (e.g. 138 from 2015): one tap selects
                  them all, and the list scrolls inside a fixed-height box
                  instead of pushing the page down. Same FIFO rule. */}
              {realMonthCount > 1 && !shortfall && (
                <div className="flex items-center justify-between gap-3 mb-3">
                  <p className="text-xs text-gray-500">
                    {t("monthly.unpaidCount", { count: realMonthCount })}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      allRealMonthsSelected
                        ? setSelectedMonthlyIds([])
                        : handleRealMonthClick(realMonthCount - 1)
                    }
                    disabled={paymentInFlight}
                    className="text-xs font-semibold text-[var(--color-primary)] hover:underline disabled:opacity-50"
                  >
                    {allRealMonthsSelected ? t("monthly.clearSelection") : t("monthly.selectAll")}
                  </button>
                </div>
              )}
              <div
                className={`flex flex-wrap gap-2 mb-4 ${
                  realMonthCount > 12
                    ? "max-h-64 overflow-y-auto overscroll-contain p-2 -m-2 rounded-xl border border-gray-100"
                    : ""
                }`}
              >
                {realMonths.map((m, idx) => {
                  const isSelected = selectedMonthlyIds.includes(m.id);
                  // While credit is short of the oldest month, that month is
                  // settled only by the top-up above (credit is used first);
                  // the backend enforces the same rule.
                  const lockedByShortfall = !!shortfall;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleRealMonthClick(idx)}
                      disabled={lockedByShortfall}
                      title={`${monthName(m.month)} ${m.year} — ৳${formatAmount(m.amount)}`}
                      className={`relative flex flex-col items-center px-4 py-2
                  rounded-xl text-xs font-semibold border
                  transition-all duration-150
                  ${
                    lockedByShortfall
                      ? "bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed"
                      : isSelected
                        ? "bg-[var(--color-primary)] border-[var(--color-primary)] text-white shadow-sm scale-105"
                        : "bg-white border-gray-200 text-gray-600 hover:border-blue-300 hover:bg-blue-50"
                  }`}
                    >
                      <span>
                        {monthName(m.month, "short")}{" "}
                        {m.year}
                      </span>
                      <span
                        className={`text-[11px] mt-0.5 font-normal ${
                          isSelected ? "text-white/80" : "text-gray-400"
                        }`}
                      >
                        ৳{formatAmount(m.amount)}
                      </span>
                      {lockedByShortfall && idx === 0 && (
                        <span className="text-[11px] mt-0.5 font-medium text-indigo-600">
                          {t("monthly.shortfallChip", {
                            credit: formatAmount(shortfall.creditBalance),
                          })}
                        </span>
                      )}
                      {isSelected && (
                        <span
                          className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5
                    bg-emerald-400 rounded-full flex items-center justify-center"
                        >
                          <span className="text-[7px] text-white font-bold">
                            ✓
                          </span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {shortfall && (
                <p className="text-xs text-indigo-700 mb-4">
                  {t(onlineEnabled ? "monthly.shortfallLocked" : "monthly.shortfallLockedReport", {
                    amount: formatAmount(shortfall.amount),
                    month: monthName(shortfall.month),
                    year: shortfall.year,
                  })}
                </p>
              )}

              {selectedMonthlyIds.length > 0 && (
                <p className="text-xs text-gray-500 mb-4">
                  {t("monthly.selectedSummary", {
                    count: selectedMonthlyIds.length,
                    amount: formatAmount(selectedMonthlyTotal),
                  })}
                </p>
              )}
            </>
          )}

          {/* ── Prepay ahead — a single dropdown, not a chip grid. Estimated
        amount shown live, right next to the selection. ─────────────── */}
          {/* ── Prepay ahead — a single dropdown. Each option shows the total
    cost of prepaying through that point, so the member sees the real
    commitment before picking, not after. ────────────────────────── */}
          <div className="pt-4 border-t border-gray-100">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="text-xs font-medium text-gray-600">
                {t("prepay.label")}{" "}
                <span className="text-gray-400 font-normal">
                  {t("prepay.hint")}
                </span>
              </label>
              <select
                value={selectedFutureCount}
                onChange={handlePrepayMonthsChange}
                disabled={
                  !allRealMonthsSelected ||
                  advanceLock.locked ||
                  paymentInFlight ||
                  prepay.options.length === 0
                }
                className="w-full sm:w-auto px-3 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-300 bg-white sm:min-w-[260px] disabled:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed"
              >
                <option value={0}>{t("prepay.none")}</option>
                {prepayGroups.map((group) => (
                  <optgroup key={group.year} label={String(group.year)}>
                    {group.items.map(({ o, value }) => (
                      <option key={`${o.year}-${o.month}`} value={value}>
                        {t("prepay.option", {
                          month: monthName(o.month, "short"),
                          year: o.year,
                          count: value,
                          amount: formatAmount(o.cost),
                        })}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {creditBalance > 0 &&
              prepay.options.length > 0 &&
              prepay.options[0].cost < prepay.options[0].fee && (
                <p className="text-[11px] text-gray-500 mt-2">
                  {t("prepay.creditFirst", {
                    credit: formatAmount(prepay.options[0].fee - prepay.options[0].cost),
                    month: monthName(prepay.options[0].month),
                    year: prepay.options[0].year,
                    fee: formatAmount(prepay.options[0].fee),
                    amount: formatAmount(prepay.options[0].cost),
                  })}
                </p>
              )}

            {prepay.coveredThrough && (
              <p className="text-[11px] text-gray-400 mt-2">
                {t("prepay.covered", {
                  month: monthName(prepay.coveredThrough.month),
                  year: prepay.coveredThrough.year,
                })}
              </p>
            )}

            {breakdown?.upcomingFeeChange && (
              <p className="text-[11px] text-amber-600 mt-2">
                {t("prepay.feeChange", {
                  fee: formatAmount(breakdown.upcomingFeeChange.fee),
                  month: monthName(breakdown.upcomingFeeChange.month),
                  year: breakdown.upcomingFeeChange.year,
                })}
              </p>
            )}

            {prepay.options.length === 0 && !loadingData && prepay.limit && (
              <p className="text-[11px] text-gray-500 mt-2">
                {t("prepay.maxReached", {
                  month: monthName(prepay.limit.month),
                  year: prepay.limit.year,
                })}
              </p>
            )}
            {!allRealMonthsSelected && (
              <p className="text-[11px] text-gray-400 mt-2">
                {advanceLock.locked
                  ? advanceLock.reason
                  : t("prepay.locked")}
              </p>
            )}
            {allRealMonthsSelected && selectedFutureCount > 0 && (
              <p className="text-xs text-emerald-700 mt-2">
                {t("prepay.willAdd", { amount: formatAmount(projectedFutureTotal) })}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ── Extra / additional charges ────────────────────────────────── */}
      {!loadingData && unpaidExtra.length > 0 && (
        <div className="border border-amber-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 bg-amber-50 flex items-center gap-3">
            <div className="p-1.5 bg-amber-100 rounded-lg">
              <AlertCircle className="h-4 w-4 text-amber-600" />
            </div>
            <div>
              <p className="text-sm font-semibold text-amber-900">
                {t("extra.title")}
              </p>
              <p className="text-xs text-amber-600">
                {t("extra.pending", {
                  count: unpaidExtra.length,
                  total: formatAmount(totalExtraDue),
                })}
              </p>
            </div>
          </div>

          <div className="divide-y divide-gray-100">
            {unpaidExtra.map((charge) => {
              const cid = String(charge._id);
              const isSelected = selectedExtraIds.includes(cid);
              return (
                <label
                  key={cid}
                  className="flex items-start gap-4 px-5 py-4 bg-white
                    hover:bg-amber-50/40 transition-colors cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => handleExtraToggle(cid)}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300
                      accent-amber-500 cursor-pointer flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">
                      {charge.label}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      {charge.purpose}
                    </p>
                    {charge.dueDate && (
                      <p
                        className="text-[11px] text-red-400 flex items-center
                        gap-1 mt-1"
                      >
                        <Clock className="h-3 w-3" />
                        {t("extra.dueBy", {
                          date: formatDate(charge.dueDate, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          }),
                        })}
                      </p>
                    )}
                  </div>
                  <span
                    className={`text-sm font-bold flex-shrink-0 mt-0.5 ${
                      isSelected ? "text-amber-600" : "text-gray-800"
                    }`}
                  >
                    ৳{formatAmount(charge.amount)}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Pay now — always available, so a member can add an advance
          top-up at any time even with nothing else selected. ────────── */}
      {!loadingData && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl border p-5 transition-all duration-200
            ${
              hasSelection
                ? "border-[var(--color-primary)] bg-blue-50"
                : "border-gray-200 bg-gray-50"
            }`}
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                {hasSelection ? t("pay.totalSelected") : t("pay.selectAbove")}
              </p>
              <p
                className={`text-3xl font-bold font-playfair leading-none mt-1
                ${hasSelection ? "text-gray-900" : "text-gray-300"}`}
              >
                {hasSelection ? `৳${formatAmount(selectedTotal)}` : "—"}
              </p>

              {hasSelection && (
                <div className="mt-1.5 space-y-0.5">
                  {selectedMonthlyIds.length > 0 && (
                    <p className="text-xs text-gray-500">
                      {t("pay.monthLine", {
                        count: selectedMonthlyIds.length,
                        amount: formatAmount(selectedMonthlyTotal),
                      })}
                    </p>
                  )}
                  {selectedExtraIds.length > 0 && (
                    <p className="text-xs text-gray-500">
                      {t("pay.extraLine", {
                        count: selectedExtraIds.length,
                        amount: formatAmount(selectedExtraTotal),
                      })}
                    </p>
                  )}
                  {totalAdvanceAmount > 0 && (
                    <p className="text-xs text-emerald-700">
                      {t("pay.addedToCredit", {
                        amount: formatAmount(totalAdvanceAmount),
                      })}
                    </p>
                  )}
                  {remainingAfterSelection > 0 && (
                    <p className="text-xs text-orange-500 font-medium">
                      {t("pay.remaining", {
                        amount: formatAmount(remainingAfterSelection),
                      })}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col items-end gap-2 flex-shrink-0">
              {onlineEnabled ? (
                <button
                  onClick={handlePay}
                  disabled={!hasSelection || paying || paymentInFlight}
                  className="flex items-center gap-2 px-6 py-3
                    bg-[var(--color-primary)] text-white text-sm font-semibold
                    rounded-xl shadow-sm hover:bg-blue-700 active:scale-95
                    transition-all disabled:opacity-40 disabled:cursor-not-allowed
                    disabled:active:scale-100"
                >
                  {paying ? (
                    <>
                      <Loader2 className="animate-spin h-4 w-4" />{" "}
                      {t("pay.processing")}
                    </>
                  ) : (
                    <>
                      <CreditCard className="h-4 w-4" /> {t("pay.payNow")}
                    </>
                  )}
                </button>
              ) : (
                <button
                  onClick={openReportForSelection}
                  disabled={!hasSelection || paymentInFlight || !canReport}
                  className="flex items-center gap-2 px-5 py-3
                    bg-[var(--color-primary)] text-white text-sm font-semibold
                    rounded-xl shadow-sm hover:bg-blue-700 active:scale-95
                    transition-all disabled:opacity-40 disabled:cursor-not-allowed
                    disabled:active:scale-100"
                >
                  <Smartphone className="h-4 w-4" /> {t("report.open")}
                </button>
              )}
            </div>
          </div>

          {/* Gateway live: offline payment stays available, as its own
              clearly separated option (not a small link under Pay Now). */}
          {onlineEnabled && canReport && (
            <div className="mt-5">
              <div className="flex items-center gap-3 mb-3" aria-hidden="true">
                <span className="h-px flex-1 bg-gray-200" />
                <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest">
                  {t("offline.divider")}
                </span>
                <span className="h-px flex-1 bg-gray-200" />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="p-2 rounded-lg bg-white border border-gray-200 flex-shrink-0">
                    <Smartphone className="h-4 w-4 text-gray-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-800">
                      {t("offline.title", { channels: offlineChannelNames })}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">{t("offline.body")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openReportForSelection}
                  disabled={!hasSelection || paying || paymentInFlight}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold
                    text-gray-800 bg-white border border-gray-300 rounded-xl hover:bg-gray-50
                    disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
                >
                  {t("offline.button")}
                </button>
              </div>
            </div>
          )}

          {!onlineEnabled && (
            <p className="text-xs text-gray-500 mt-3">
              {canReport ? t("report.onlinePaused") : t("report.noChannels")}
            </p>
          )}
        </motion.div>
      )}

      {/* ── Transaction history + export ──────────────────────────────── */}
      <div className="border border-gray-200 rounded-2xl">
        <div
          className="flex items-center justify-between px-5 py-4 bg-white
          border-b border-gray-100 gap-3 rounded-t-2xl"
        >
          <button
            className="flex items-center gap-2.5 flex-1 text-left min-w-0"
            onClick={() => {
              const opening = !historyOpen;
              setHistoryOpen(opening);
              if (opening && history.length === 0) fetchHistory();
            }}
          >
            <div className="p-1.5 bg-gray-100 rounded-lg flex-shrink-0">
              <Receipt className="h-4 w-4 text-gray-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800">
                {t("history.title")}
              </p>
              <p className="text-xs text-gray-400">
                {historyOpen && loadingHistory
                  ? t("history.loading")
                  : history.length > 0
                    ? t("history.records", { count: history.length })
                    : t("history.clickToLoad")}
              </p>
            </div>
            {historyOpen ? (
              <ChevronUp className="h-4 w-4 text-gray-400 flex-shrink-0 ml-auto" />
            ) : (
              <ChevronDown className="h-4 w-4 text-gray-400 flex-shrink-0 ml-auto" />
            )}
          </button>

          <ExportControl t={t} />
        </div>

        <AnimatePresence initial={false}>
          {historyOpen && (
            <motion.div
              key="history"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-gray-100 rounded-b-2xl"
            >
              {loadingHistory ? (
                <div className="p-6 space-y-3">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-14 w-full rounded-lg" />
                  ))}
                </div>
              ) : history.length === 0 ? (
                <p className="text-center text-sm text-gray-400 py-8">
                  {t("history.clickToLoad")}
                </p>
              ) : (
                <div className="divide-y divide-gray-50">
                  {history.map((payment) => (
                    <div key={payment._id}>
                      <button
                        className="w-full flex items-center justify-between
                          px-5 py-3.5 hover:bg-gray-50 transition-colors text-left"
                        onClick={() =>
                          setExpandedPayment(
                            expandedPayment === payment._id
                              ? null
                              : payment._id,
                          )
                        }
                      >
                        <div className="flex items-center gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-gray-800">
                                ৳{formatAmount(payment.amount)}
                              </span>
                              <StatusBadge status={payment.status} />
                            </div>
                            <p className="text-xs text-gray-400 mt-0.5">
                              {formatDate(payment.paidAt ?? payment.createdAt, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                              <span className="ml-2">· {channelOf(payment, t)}</span>
                              {payment.receiptNumber && (
                                <span className="ml-2 font-mono">
                                  {payment.receiptNumber}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        {expandedPayment === payment._id ? (
                          <ChevronUp className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />
                        )}
                      </button>

                      <AnimatePresence initial={false}>
                        {expandedPayment === payment._id && (
                          <motion.div
                            key="breakdown"
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.15 }}
                            className="overflow-hidden bg-gray-50 border-t border-gray-100"
                          >
                            {payment.breakdown &&
                            payment.breakdown.length > 0 ? (
                              <div className="px-5 py-3 space-y-2">
                                <p
                                  className="text-[11px] font-semibold text-gray-400
                                  uppercase tracking-wide mb-2"
                                >
                                  {t("history.covered")}
                                </p>
                                {payment.breakdown.map((alloc, i) => (
                                  <div
                                    key={i}
                                    className="flex items-center justify-between
                                      text-xs text-gray-600"
                                  >
                                    <span>
                                      {alloc.type === "monthly"
                                        ? `${monthName(alloc.month)} ${alloc.year} — ${t("history.monthlyDues")}`
                                        : alloc.label}
                                      {alloc.type === "extra" &&
                                        alloc.purpose && (
                                          <span className="text-gray-400 ml-1">
                                            ({alloc.purpose})
                                          </span>
                                        )}
                                    </span>
                                    <span className="font-semibold text-gray-800 ml-4 flex-shrink-0">
                                      ৳{formatAmount(alloc.amount)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="px-5 py-3 text-xs text-gray-400">
                                {t("history.noBreakdown")}
                              </p>
                            )}

                            {payment.status === "completed" &&
                              payment.receiptNumber && (
                                <div className="px-5 py-3 border-t border-gray-100">
                                  <button
                                    onClick={() =>
                                      handleReceiptDownload(payment._id)
                                    }
                                    disabled={!!downloadingReceipt}
                                    className="flex items-center gap-1.5 text-xs
                                    font-semibold text-[var(--color-primary)]
                                    hover:underline disabled:opacity-50 disabled:no-underline"
                                  >
                                    {downloadingReceipt === payment._id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Download className="h-3.5 w-3.5" />
                                    )}
                                    {t("history.downloadReceipt", {
                                      id: payment.receiptNumber,
                                    })}
                                  </button>
                                </div>
                              )}

                            {payment.rejectedReason && (
                              <p className="px-5 pb-3 text-xs text-red-400">
                                {t("history.rejectionReason")}{" "}
                                {payment.rejectedReason}
                              </p>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ReportPaymentModal
        open={!!reportTarget}
        onClose={() => setReportTarget(null)}
        amount={reportTarget?.amount ?? 0}
        selection={reportTarget?.selection ?? {}}
        channels={channels}
        onSubmitted={fetchBreakdown}
      />
    </div>
  );
}
