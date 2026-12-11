// client/src/pages/admin/tabs/ReconcilePayments.jsx
//
// "Needs attention" (top of Verified Payments): online money that SSLCommerz
// confirmed AFTER the session was closed (expired after 60 min, or cancelled
// by the member), while the member had another payment in progress.
// The money is real but not in the ledger yet.
//
// One action: "Move to Verified". After that it is an ordinary verified
// payment — Confirm gives receipt + email (months already paid become
// credit), or Reject with a reason if it was refunded.
// Renders nothing when there is nothing to do.

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { AlertTriangle, ArrowRight, Loader2 } from "lucide-react";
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
import { formatAmount } from "../../../utils/formatMoney";
import { formatDate, DATE_TIME } from "../../../utils/formatDate";
import { getApiErrorMessage } from "../../../utils/apiError";

export default function ReconcilePayments({ onMoved, onCountChange }) {
  const { axios, getToken } = useAppContext();
  const [payments, setPayments] = useState([]);
  const [target, setTarget] = useState(null);
  const [moving, setMoving] = useState(false);

  const fetchList = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/payments/reconcile", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        setPayments(data.payments);
        onCountChange?.(data.payments.length);
      }
    } catch {
      // Quiet: the main list below still works; the next poll retries.
    }
  }, [axios, getToken, onCountChange]);

  useEffect(() => {
    fetchList();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") fetchList();
    }, 60_000);
    return () => clearInterval(interval);
  }, [fetchList]);

  const handleMove = async () => {
    if (!target) return;
    setMoving(true);
    try {
      const token = await getToken();
      const { data } = await axios.put(
        `/api/payments/${target._id}/reconcile`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      toast.success(data.message || "Moved to Verified Payments");
      setTarget(null);
      onMoved?.();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Could not move this payment"));
    } finally {
      setMoving(false);
      fetchList();
    }
  };

  if (payments.length === 0) return null;

  return (
    <section className="mb-6 border border-amber-300 rounded-xl bg-amber-50/60 p-4">
      <div className="flex items-start gap-3 mb-3">
        <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-semibold text-amber-900">
            Needs attention · {payments.length} online payment{payments.length > 1 ? "s" : ""} received late
          </p>
          <p className="text-amber-800 text-xs mt-0.5">
            The gateway confirmed this money after the online session was closed, while the
            member had another payment in progress. It is received but not in the ledger yet.
            First approve or reject the member&apos;s other payment, then move this one to Verified.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {payments.map((p) => (
          <div
            key={p._id}
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3
              p-3 bg-white border border-amber-200 rounded-lg"
          >
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-gray-800">
                {p.member?.name || "Unknown"}{" "}
                <span className="text-xs text-gray-400 font-mono font-normal">{p.member?.membershipNo}</span>
              </p>
              <p className="text-gray-700">
                <span className="font-semibold">৳{formatAmount(p.amount)}</span>
                <span className="text-gray-500"> · online · {p.transactionId}</span>
              </p>
              <p className="text-[11px] text-gray-400">
                Gateway confirmed {formatDate(p.verifiedAt, DATE_TIME)}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setTarget(p)} className="gap-1.5 flex-shrink-0">
              Move to Verified <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>

      <AlertDialog open={!!target} onOpenChange={(open) => !open && !moving && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move ৳{formatAmount(target?.amount)} to Verified?</AlertDialogTitle>
            <AlertDialogDescription>
              It will appear in Verified Payments for <strong>{target?.member?.name}</strong>. There,
              Confirm adds it to the member&apos;s account with a receipt (months already paid become
              credit), or Reject it with a reason if you refunded it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={moving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleMove();
              }}
              disabled={moving}
              className="gap-1.5"
            >
              {moving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Move to Verified
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
