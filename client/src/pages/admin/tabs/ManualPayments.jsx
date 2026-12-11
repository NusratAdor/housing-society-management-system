// client/src/pages/admin/tabs/ManualPayments.jsx
//
// B7 — "Reported Payments": bKash / Nagad / bank / cash payments that a
// member reported or the office recorded, waiting for an admin to check
// them against the real statement. Nothing touches the member's dues
// until Approve, and Approve uses the SAME server path as gateway payments
// (PUT /api/payments/:id/confirm), so receipts, credit and audit are
// identical.
//
// The checklist before Approve is a habit, not security: the server still
// re-validates everything and refuses double use of a TrxID.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Paperclip,
  Plus,
  Building2,
  ChevronLeft,
  ChevronRight,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAppContext } from "../../../context/AppContext";
import { formatAmount, formatTaka } from "../../../utils/formatMoney";
import { formatDate, DATE_TIME } from "../../../utils/formatDate";
import { getApiErrorMessage } from "../../../utils/apiError";
import ProofViewerDialog from "./ProofViewerDialog";
import RecordPaymentDialog from "./RecordPaymentDialog";

const PROVIDER_LABELS = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", upay: "Upay", cash: "Cash" };

const channelText = (p) => {
  if (p.method === "cash") return "Cash";
  // The server stores bank names lower-case (so duplicate checks ignore case).
  if (p.method === "bank_transfer") {
    const bank = String(p.provider ?? "").replace(/\b\w/g, (c) => c.toUpperCase());
    return `Bank · ${bank}`.trim();
  }
  return PROVIDER_LABELS[p.provider] ?? p.provider ?? "Mobile banking";
};

const contentsText = (p) => {
  const parts = [];
  if (p.monthCount) parts.push(`${p.monthCount} monthly due${p.monthCount > 1 ? "s" : ""}`);
  if (p.extraCount) parts.push(`${p.extraCount} extra charge${p.extraCount > 1 ? "s" : ""}`);
  if (p.advanceAmount) parts.push(`${formatTaka(p.advanceAmount)} to credit`);
  return parts.join(" · ") || "—";
};

// What the checker confirms before approving, per channel. These are the
// standard reconciliation checks (who paid, how much, when, which reference,
// into which account) plus the channel's own risk: MFS transfers can be
// reversed, bank cheques can bounce until cleared, cash must be counted.
// UX only — the server still re-validates the payment on approval.
const localMobile = (e164) => (e164?.startsWith("+880") ? `0${e164.slice(4)}` : e164);

const checklistFor = (p, accounts) => {
  const amount = `৳${formatAmount(p.amount)}`;
  const day = formatDate(p.receivedAt);

  if (p.method === "cash") {
    return [
      `${amount} cash has been received and counted`,
      p.receiptBookNo
        ? `Receipt-book entry ${p.receiptBookNo} is written for ${amount}`
        : `A receipt-book entry is written for ${amount}`,
      `The cash was received on ${day}`,
    ];
  }

  if (p.method === "bank_transfer") {
    const account = accounts?.bank
      ? `${accounts.bank.bankName} account ${accounts.bank.accountNo}`
      : "bank account";
    return [
      `Reference ${p.externalRef} is a credit in the society's ${account} statement`,
      `The credited amount is exactly ${amount}`,
      `It was credited on or after ${day} and has cleared (a cheque counts only after clearing)`,
    ];
  }

  const receiving = accounts?.mfs?.find((a) => a.provider === p.provider);
  const into = receiving ? `${channelText(p)} ${receiving.number}` : `${channelText(p)} account`;
  return [
    `TrxID ${p.externalRef} is in the statement of the society's ${into}`,
    `The amount received is exactly ${amount}`,
    `It came from ${localMobile(p.payerAccount) ?? "the member's number"} on ${day}`,
    "It has not been reversed or refunded",
  ];
};

export default function ManualPayments({ onCountChange }) {
  const { axios, getToken } = useAppContext();

  const [payments, setPayments] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [accounts, setAccounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Ref, not state, inside fetchList: the 30 s poll must reload the page
  // the admin is on without re-creating the poller on every page change.
  const pageRef = useRef(1);

  const [approveTarget, setApproveTarget] = useState(null);
  const [checked, setChecked] = useState([]);
  const [approving, setApproving] = useState(false);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const [proofId, setProofId] = useState(null);
  const [recordOpen, setRecordOpen] = useState(false);

  const fetchList = useCallback(
    async ({ silent = false, toPage } = {}) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const token = await getToken();
        const { data } = await axios.get("/api/payments/manual/pending", {
          headers: { Authorization: `Bearer ${token}` },
          params: { page: toPage ?? pageRef.current },
        });
        if (data.success) {
          setPayments(data.payments);
          setPage(data.page);
          pageRef.current = data.page;
          setTotalPages(data.totalPages);
          setTotal(data.total);
          setAccounts(data.accounts ?? null);
          onCountChange?.(data.total);
        }
      } catch {
        if (!silent) toast.error("Failed to load reported payments");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [axios, getToken, onCountChange],
  );

  useEffect(() => {
    fetchList();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") fetchList({ silent: true });
    }, 30_000);
    return () => clearInterval(interval);
  }, [fetchList]);

  const checklist = useMemo(
    () => (approveTarget ? checklistFor(approveTarget, accounts) : []),
    [approveTarget, accounts],
  );
  const allChecked = checklist.length > 0 && checked.length === checklist.length;

  const openApprove = (p) => {
    setApproveTarget(p);
    setChecked([]);
  };

  const toggleCheck = (i) =>
    setChecked((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));

  const handleApprove = async () => {
    if (!approveTarget || !allChecked) return;
    setApproving(true);
    try {
      const token = await getToken();
      const { data } = await axios.put(
        `/api/payments/${approveTarget._id}/confirm`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (data.success) {
        toast.success(data.message || "Payment approved");
        if (!data.emailSent && !data.alreadyProcessed) {
          toast("Receipt email could not be queued — you may want to tell the member.", {
            icon: "⚠️",
            duration: 6000,
          });
        }
        setApproveTarget(null);
      } else {
        toast.error(data.message || "Failed to approve payment");
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Error approving payment"));
    } finally {
      setApproving(false);
      fetchList({ silent: true });
    }
  };

  const handleReject = async () => {
    const reason = rejectReason.trim();
    if (!rejectTarget || !reason) return;
    setRejecting(true);
    try {
      const token = await getToken();
      const { data } = await axios.put(
        `/api/payments/${rejectTarget._id}/reject`,
        { rejectedReason: reason },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (data.success) {
        toast.success("Payment rejected — the member can see the reason");
        setRejectTarget(null);
      } else {
        toast.error(data.message || "Failed to reject payment");
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Error rejecting payment"));
    } finally {
      setRejecting(false);
      fetchList({ silent: true });
    }
  };

  if (loading) {
    return (
      <div className="mt-6 space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-xl bg-gray-100 animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="mt-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div>
          <h3 className="font-playfair text-base font-semibold text-gray-800">Reported Payments</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            {total} payment{total !== 1 ? "s" : ""} waiting to be checked · oldest first
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchList({ silent: true })}
            disabled={refreshing}
            className="gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setRecordOpen(true)} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Record payment
          </Button>
        </div>
      </div>

      <div className="flex items-start gap-3 p-4 bg-blue-50 border border-blue-200 rounded-xl mb-4 text-sm text-blue-800">
        <Info className="h-4 w-4 flex-shrink-0 mt-0.5 text-blue-600" />
        <p>
          Check each payment in the real bKash / bank statement or cash book before approving.
          Approving marks the dues paid, issues a receipt and notifies the member. Reject with a
          clear reason if the TrxID or amount does not match.
        </p>
      </div>

      {payments.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <CheckCircle2 className="h-10 w-10 mx-auto mb-3 text-gray-200" />
          <p className="font-medium">Nothing waiting</p>
          <p className="text-sm mt-1">All reported payments have been checked</p>
        </div>
      ) : (
        <div className="space-y-3">
          {payments.map((p) => (
            <div
              key={p._id}
              className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-4
                border border-blue-200 rounded-xl bg-blue-50/30"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-gray-800">{p.member?.name || "Unknown"}</p>
                  <span className="text-xs text-gray-400 font-mono">{p.member?.membershipNo}</span>
                  {p.recordedByRole === "admin" && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-600 bg-gray-100 rounded px-1.5 py-0.5">
                      <Building2 className="h-3 w-3" /> Recorded by office
                    </span>
                  )}
                </div>
                <p className="text-sm text-gray-800">
                  <span className="font-semibold">৳{formatAmount(p.amount)}</span>
                  <span className="text-gray-500"> · {channelText(p)}</span>
                </p>
                <p className="text-xs text-gray-600">{contentsText(p)}</p>
                <p className="text-xs text-gray-500 break-all">
                  {(p.externalRef || p.receiptBookNo) && (
                    <>
                      {p.receiptBookNo ? "Receipt book" : "Ref"}{" "}
                      <span className="font-mono text-gray-700">{p.externalRef ?? p.receiptBookNo}</span>
                    </>
                  )}
                  {p.payerAccount && <> · from {localMobile(p.payerAccount)}</>}
                </p>
                <p className="text-[11px] text-gray-400">
                  Sent {formatDate(p.receivedAt)} · reported {formatDate(p.createdAt, DATE_TIME)}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap md:flex-nowrap md:flex-shrink-0">
                {p.hasProof && (
                  <Button variant="outline" size="sm" onClick={() => setProofId(p._id)} className="gap-1.5">
                    <Paperclip className="h-3.5 w-3.5" /> Proof
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRejectTarget(p);
                    setRejectReason("");
                  }}
                  className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-400 gap-1.5"
                >
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </Button>
                <Button
                  size="sm"
                  onClick={() => openApprove(p)}
                  className="bg-emerald-600 hover:bg-emerald-700 gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-5">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || refreshing}
            onClick={() => fetchList({ silent: true, toPage: page - 1 })}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-xs text-gray-500">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || refreshing}
            onClick={() => fetchList({ silent: true, toPage: page + 1 })}
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Approve with checklist */}
      <AlertDialog open={!!approveTarget} onOpenChange={(open) => !open && !approving && setApproveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approve ৳{formatAmount(approveTarget?.amount)}?</AlertDialogTitle>
            <AlertDialogDescription>
              {approveTarget?.member?.name} · {approveTarget && channelText(approveTarget)}. Tick each
              item after you have checked it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="px-6 pb-2 space-y-2">
            {checklist.map((item, i) => (
              <label key={item} className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked.includes(i)}
                  onChange={() => toggleCheck(i)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600 flex-shrink-0"
                />
                <span className="break-words">{item}</span>
              </label>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleApprove();
              }}
              disabled={approving || !allChecked}
              className="bg-emerald-600 hover:bg-emerald-700 gap-1.5"
            >
              {approving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Approve
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reject */}
      <AlertDialog open={!!rejectTarget} onOpenChange={(open) => !open && !rejecting && setRejectTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject reported payment</AlertDialogTitle>
            <AlertDialogDescription>
              Reject ৳{formatAmount(rejectTarget?.amount)} from <strong>{rejectTarget?.member?.name}</strong>?
              The member sees your reason and can report again with the correct details.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="px-6 pb-2">
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              maxLength={500}
              placeholder="e.g. TrxID not found in the bKash statement"
              className="w-full p-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
              rows={3}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rejecting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleReject();
              }}
              disabled={rejecting || !rejectReason.trim()}
              className="bg-red-600 hover:bg-red-700 gap-1.5"
            >
              {rejecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Reject
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ProofViewerDialog paymentId={proofId} onClose={() => setProofId(null)} />

      <RecordPaymentDialog
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        onRecorded={() => fetchList({ silent: true })}
      />
    </div>
  );
}
