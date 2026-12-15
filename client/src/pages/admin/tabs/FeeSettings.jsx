// client/src/pages/admin/tabs/FeeSettings.jsx
// Admin sets the monthly maintenance fee from a chosen month (1st of it).
// Allowed: this month (only before its charges exist) up to 5 years ahead.
// The server enforces every rule; the month limits here are only UX.
// Dev-only manual trigger for testing the cron job.

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
import { toast } from "react-hot-toast";
import { DollarSign, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppContext } from "../../../context/AppContext";
import ConfirmActionDialog from "../../../components/admin/ConfirmActionDialog";
import { formatAmount, formatTaka } from "../../../utils/formatMoney";
import { getApiErrorMessage } from "../../../utils/apiError";
import { getDhakaDateInputValue } from "../../../utils/formatDate";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SCHEDULE_MONTHS = 60; // same 5-year window as the server

const toIndex = ({ year, month }) => year * 12 + (month - 1);
const fromIndex = (index) => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });
const toKey = ({ year, month }) => `${year}-${String(month).padStart(2, "0")}`;

// Current Dhaka month and the allowed window, as month indexes.
const getWindow = () => {
  const [y, m] = getDhakaDateInputValue().split("-").map(Number);
  const first = toIndex({ year: y, month: m });
  return { first, last: first + SCHEDULE_MONTHS };
};

const selectClass =
  "w-full p-2.5 border border-gray-300 rounded-lg text-sm bg-white " +
  "focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]";

export default function FeeSettings({ onFeeChanged }) {
  const { axios, getToken } = useAppContext();

  // Fixed for the life of the page, so the selects never shift under the admin.
  const window5y = useMemo(getWindow, []);
  const years = useMemo(() => {
    const out = [];
    for (let y = fromIndex(window5y.first).year; y <= fromIndex(window5y.last).year; y += 1) out.push(y);
    return out;
  }, [window5y]);

  const [currentFee,  setCurrentFee]  = useState(null);
  const [amount,      setAmount]      = useState("");
  const [reason,      setReason]      = useState("");
  // Default: next month (safe: this month's charges are usually created already).
  const [effective,   setEffective]   = useState(() => fromIndex(window5y.first + 1));
  const [loading,     setLoading]     = useState(true);
  const [submitting,  setSubmitting]  = useState(false);
  const [triggering,  setTriggering]  = useState(false);
  // FE-FIX-020: a fee change affects every member's future dues — confirm first.
  const [confirmOpen, setConfirmOpen] = useState(false);

  const effectiveIndex = toIndex(effective);
  const isThisMonth = effectiveIndex === window5y.first;
  const effectiveLabel = `${MONTHS[effective.month - 1]} ${effective.year}`;

  const fetchCurrentFee = useCallback(async () => {
    try {
      const { data } = await axios.get("/api/settings/monthly-fee");
      if (data.success) {
        setCurrentFee(data.monthlyFee);
        setAmount(String(data.monthlyFee));
      }
    } catch {
      // First setup: no fee yet. The form still works.
      setCurrentFee(null);
    } finally {
      setLoading(false);
    }
  }, [axios]);

  useEffect(() => { fetchCurrentFee(); }, [fetchCurrentFee]);

  // Changing the year keeps the month when allowed, otherwise the nearest allowed one.
  const changeYear = (year) => {
    const index = Math.min(Math.max(toIndex({ year, month: effective.month }), window5y.first), window5y.last);
    setEffective(fromIndex(index));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1) {
      toast.error("Enter the fee as a whole number of taka");
      return;
    }
    if (effectiveIndex < window5y.first || effectiveIndex > window5y.last) {
      toast.error("Choose a month from this month up to 5 years ahead");
      return;
    }
    setConfirmOpen(true);
  };

  const submitFeeChange = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const token = await getToken();
      const { data } = await axios.put(
        "/api/settings/monthly-fee",
        { amount: Number(amount), reason: reason.trim(), effectiveMonth: toKey(effective) },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) {
        toast.success(data.message);
        fetchCurrentFee();
        setReason("");
        onFeeChanged?.(); // Fee History tab reloads (FE-FIX-021)
      } else {
        toast.error(data.message || "Failed to update fee");
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Error updating fee"));
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  };

  const handleTrigger = async () => {
    setTriggering(true);
    try {
      const token = await getToken();
      const { data } = await axios.post(
        "/api/admin/trigger-monthly-due",
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) {
        toast.success(data.message);
      } else {
        toast.error(data.message);
      }
    } catch (e) {
      toast.error(e.response?.data?.message || "Trigger failed");
    } finally {
      setTriggering(false);
    }
  };

  if (loading) {
    return (
      <div className="mt-6 space-y-4">
        <div className="h-24 rounded-xl bg-gray-100 animate-pulse" />
        <div className="h-48 rounded-xl bg-gray-100 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="mt-6 max-w-xl space-y-6">

      {/* Current fee display */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex items-center gap-4 p-5 bg-emerald-50 border
          border-emerald-200 rounded-xl"
      >
        <div className="p-3 bg-emerald-100 rounded-xl">
          <DollarSign className="h-6 w-6 text-emerald-700" />
        </div>
        <div>
          <p className="text-xs text-emerald-600 font-medium">
            Current Monthly Fee
          </p>
          <p className="text-3xl font-bold text-emerald-800 font-playfair">
            {currentFee === null ? "Not set" : `৳${formatAmount(currentFee)}`}
          </p>
        </div>
      </motion.div>

      {/* Update form */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
        className="bg-white border border-gray-200 rounded-xl p-4 sm:p-6 shadow-sm"
      >
        <h3 className="font-playfair text-base font-semibold text-gray-800 mb-5">
          Change Monthly Fee
        </h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="fee-amount" className="block text-xs font-medium text-gray-500 mb-1.5">
              New Fee Amount (BDT) *
            </label>
            <input
              id="fee-amount"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="w-full p-2.5 border border-gray-300 rounded-lg text-sm
                focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]"
              required
            />
          </div>

          <div>
            <p className="block text-xs font-medium text-gray-500 mb-1.5">
              Effective From * <span className="text-gray-400 font-normal">(starts on the 1st)</span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <select
                aria-label="Month"
                value={effective.month}
                onChange={(e) => setEffective({ year: effective.year, month: Number(e.target.value) })}
                className={selectClass}
              >
                {MONTHS.map((name, i) => {
                  const index = toIndex({ year: effective.year, month: i + 1 });
                  return (
                    <option
                      key={name}
                      value={i + 1}
                      disabled={index < window5y.first || index > window5y.last}
                    >
                      {name}
                    </option>
                  );
                })}
              </select>
              <select
                aria-label="Year"
                value={effective.year}
                onChange={(e) => changeYear(Number(e.target.value))}
                className={selectClass}
              >
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <p className="text-xs text-gray-400 mt-1.5">
              From {effectiveLabel}, every new monthly charge uses this fee.
              Months before it keep their old price.
            </p>
          </div>

          <div>
            <label htmlFor="fee-reason" className="block text-xs font-medium text-gray-500 mb-1.5">
              Reason
              <span className="text-gray-400 font-normal ml-1">(optional)</span>
            </label>
            <input
              id="fee-reason"
              type="text"
              maxLength={500}
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="e.g. Annual revision approved by committee"
              className="w-full p-2.5 border border-gray-300 rounded-lg text-sm
                focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]"
            />
          </div>

          {isThisMonth && (
            <div className="flex items-start gap-2 p-3 bg-amber-50 border
              border-amber-200 rounded-lg text-xs text-amber-700">
              <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
              This month is accepted only before this month's charges are created
              (normally only at first setup). Otherwise choose next month or later.
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting}
            className="w-full gap-2"
          >
            {submitting
              ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</>
              : "Save Fee Change"
            }
          </Button>
        </form>
      </motion.div>

      <ConfirmActionDialog
        open={confirmOpen}
        title="Change the monthly fee?"
        description={
          <>
            <p>
              {currentFee === null ? "New fee" : formatTaka(currentFee)} →{" "}
              <strong>{formatTaka(amount)}</strong>, from <strong>{effectiveLabel}</strong>.
            </p>
            <p className="mt-2">
              Every member's monthly charge from that month uses the new fee.
              Until that month starts, you can cancel it in Fee History.
            </p>
          </>
        }
        confirmLabel="Save fee change"
        busy={submitting}
        onConfirm={submitFeeChange}
        onCancel={() => setConfirmOpen(false)}
      />

      {/* Dev-only trigger */}
      {import.meta.env.DEV && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-gray-50 border border-dashed border-gray-300
            rounded-xl p-5"
        >
          <p className="text-xs font-semibold text-gray-500 uppercase
            tracking-wide mb-1">
            Development Only
          </p>
          <p className="text-sm text-gray-600 mb-3">
            Manually trigger the monthly charge generation for the current month.
            Equivalent to what the cron job runs on the 1st.
          </p>
          <Button
            variant="outline"
            onClick={handleTrigger}
            disabled={triggering}
            className="gap-2 text-sm"
          >
            {triggering
              ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Triggering…</>
              : "Trigger Monthly Dues Now"
            }
          </Button>
        </motion.div>
      )}
    </div>
  );
}
