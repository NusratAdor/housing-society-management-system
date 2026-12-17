// client/src/pages/admin/tabs/FeeHistory.jsx
// Every fee change, newest first. Status (current / scheduled / past) and
// whether a change can be cancelled come from the server (Dhaka calendar),
// not the device clock. Only a scheduled change can be cancelled.

import React, { useState, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import { toast } from "react-hot-toast";
import { History, TrendingUp, TrendingDown, Minus, X } from "lucide-react";
import { useAppContext } from "../../../context/AppContext";
import ConfirmActionDialog from "../../../components/admin/ConfirmActionDialog";
import { formatAmount } from "../../../utils/formatMoney";
import { formatDate } from "../../../utils/formatDate";
import { getApiErrorMessage } from "../../../utils/apiError";

const monthLabel = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default function FeeHistory() {
  const { axios, getToken } = useAppContext();

  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const fetchHistory = useCallback(async () => {
    try {
      setLoading(true);
      const token = await getToken();
      const { data } = await axios.get("/api/settings/fee-history", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) setHistory(data.history);
    } catch {
      toast.error("Failed to load fee history");
    } finally {
      setLoading(false);
    }
  }, [axios, getToken]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const closeCancel = () => {
    if (cancelling) return;
    setCancelTarget(null);
    setCancelReason("");
  };

  const confirmCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      const token = await getToken();
      const { data } = await axios.delete(`/api/settings/fee-history/${cancelTarget._id}`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { reason: cancelReason.trim() },
      });
      toast.success(data.message || "Scheduled fee change cancelled");
      setCancelTarget(null);
      setCancelReason("");
      fetchHistory();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Could not cancel the fee change"));
      fetchHistory(); // it may have started meanwhile
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="mt-6 space-y-3 max-w-xl">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-xl bg-gray-100 animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="mt-6 max-w-xl">
      <div className="flex items-center gap-2 mb-5">
        <History className="h-4 w-4 text-[var(--color-primary)]" />
        <div>
          <h3 className="font-playfair text-base font-semibold text-gray-800">
            Fee Change History
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            A fee that has started is permanent: charges keep the fee of their
            month. A scheduled change can be cancelled until its month starts.
          </p>
        </div>
      </div>

      {history.length === 0 ? (
        <div
          className="text-center py-12 text-gray-400 border border-dashed
          border-gray-200 rounded-xl"
        >
          <History className="h-8 w-8 mx-auto mb-2 text-gray-200" />
          <p>No fee changes recorded yet</p>
        </div>
      ) : (
        <div className="space-y-3">
          {history.map((record, idx) => {
            const isCurrent = record.status === "current";
            const isScheduled = record.status === "scheduled";
            const prevAmount = history[idx + 1]?.amount;
            const diff = prevAmount ? record.amount - prevAmount : null;
            const TrendIcon =
              diff === null
                ? null
                : diff > 0
                  ? TrendingUp
                  : diff < 0
                    ? TrendingDown
                    : Minus;

            return (
              <motion.div
                key={record._id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                className={`p-4 rounded-xl border ${
                  isCurrent
                    ? "border-[var(--color-primary)] bg-blue-50"
                    : "border-gray-200 bg-white"
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`p-2 rounded-lg flex-shrink-0 ${
                      isCurrent ? "bg-blue-100" : "bg-gray-100"
                    }`}
                  >
                    {TrendIcon ? (
                      <TrendIcon
                        className={`h-4 w-4 ${
                          isCurrent
                            ? "text-blue-600"
                            : diff > 0
                              ? "text-red-500"
                              : "text-emerald-500"
                        }`}
                      />
                    ) : (
                      <History className="h-4 w-4 text-gray-500" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-lg font-bold font-playfair ${
                          isCurrent ? "text-blue-800" : "text-gray-800"
                        }`}
                      >
                        ৳{formatAmount(record.amount)}
                      </span>
                      {isCurrent && (
                        <span
                          className="text-[10px] bg-blue-600 text-white
                          px-2 py-0.5 rounded-full font-semibold"
                        >
                          CURRENT
                        </span>
                      )}

                      {isScheduled && (
                        <span className="text-[10px] bg-amber-500 text-white px-2 py-0.5 rounded-full font-semibold">
                          SCHEDULED
                        </span>
                      )}

                      {diff !== null && (
                        <span
                          className={`text-xs font-medium ${
                            diff > 0 ? "text-red-500" : "text-emerald-600"
                          }`}
                        >
                          {diff > 0 ? `+৳${diff}` : `-৳${Math.abs(diff)}`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Effective from:{" "}
                      <span className="font-medium text-gray-700">
                        {monthLabel(record.effectiveFrom)}
                      </span>
                    </p>
                    {record.reason && (
                      <p className="text-xs text-gray-400 mt-0.5 italic">
                        "{record.reason}"
                      </p>
                    )}
                    <p className="text-[11px] text-gray-400 mt-1">
                      Set on {formatDate(record.createdAt)}
                    </p>
                  </div>
                  {record.cancellable && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(record)}
                      className="flex-shrink-0 inline-flex items-center gap-1 rounded-lg border
                        border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600
                        hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" /> Cancel
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      <ConfirmActionDialog
        open={Boolean(cancelTarget)}
        title="Cancel this scheduled fee change?"
        description={
          cancelTarget && (
            <>
              <p>
                <strong>৳{formatAmount(cancelTarget.amount)}</strong> from{" "}
                <strong>{monthLabel(cancelTarget.effectiveFrom)}</strong> will not start.
                The fee before it stays in force. Members are notified.
              </p>
              <label htmlFor="cancel-reason" className="block text-xs font-medium text-gray-500 mt-3 mb-1">
                Reason <span className="text-gray-400 font-normal">(optional, kept in the audit log)</span>
              </label>
              <input
                id="cancel-reason"
                type="text"
                maxLength={500}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Entered by mistake"
                className="w-full p-2 border border-gray-300 rounded-lg text-sm
                  focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]"
              />
            </>
          )
        }
        confirmLabel="Cancel fee change"
        busy={cancelling}
        onConfirm={confirmCancel}
        onCancel={closeCancel}
      />
    </div>
  );
}
