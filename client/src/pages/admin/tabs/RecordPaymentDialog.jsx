// client/src/pages/admin/tabs/RecordPaymentDialog.jsx
//
// B7 — the office records a payment it received (cash at the desk, or a
// bKash / bank payment a member told them about by phone).
//
// Flow: pick member -> pick what it pays -> "Calculate" (server prices it)
// -> enter how it was received -> Record. The record lands in "Reported
// Payments" as pending; it changes nothing until someone approves it.
// The amount sent to the server is always the server's own preview total.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { X, Loader2, Search, AlertCircle, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppContext } from "../../../context/AppContext";
import { formatAmount } from "../../../utils/formatMoney";
import { getDhakaDateInputValue } from "../../../utils/formatDate";
import { getApiErrorMessage } from "../../../utils/apiError";
import { prepareImageUpload, validateImageFile } from "../../../utils/prepareImageUpload";

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MFS = [
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "rocket", label: "Rocket" },
  { value: "upay", label: "Upay" },
];
const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 60_000;

const inputClass =
  "w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white " +
  "focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400";
const labelClass = "block text-xs font-medium text-gray-600 mb-1";

export default function RecordPaymentDialog({ open, onClose, onRecorded }) {
  const { axios, getToken } = useAppContext();

  const [members, setMembers] = useState([]);
  const [query, setQuery] = useState("");
  const [member, setMember] = useState(null);
  const [breakdown, setBreakdown] = useState(null);
  const [loadingBreakdown, setLoadingBreakdown] = useState(false);

  const [monthCount, setMonthCount] = useState(0);
  const [extraIds, setExtraIds] = useState([]);
  const [advance, setAdvance] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState("");

  const [method, setMethod] = useState("cash");
  const [provider, setProvider] = useState("bkash");
  const [bankName, setBankName] = useState("");
  const [externalRef, setExternalRef] = useState("");
  const [payerAccount, setPayerAccount] = useState("");
  const [receivedAt, setReceivedAt] = useState(getDhakaDateInputValue);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);

  const authHeaders = useCallback(async () => ({ Authorization: `Bearer ${await getToken()}` }), [getToken]);

  // Reset everything each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setMember(null);
    setBreakdown(null);
    setMonthCount(0);
    setExtraIds([]);
    setAdvance("");
    setPreview(null);
    setPreviewError("");
    setMethod("cash");
    setProvider("bkash");
    setBankName("");
    setExternalRef("");
    setPayerAccount("");
    setReceivedAt(getDhakaDateInputValue());
    setFile(null);
    setSaving(false);
  }, [open]);

  // Member list once per open (≈550 rows; searched in the browser).
  useEffect(() => {
    if (!open || members.length > 0) return;
    (async () => {
      try {
        const { data } = await axios.get("/api/admin/members", { headers: await authHeaders() });
        if (data.success) setMembers(data.members.filter((m) => m.status === "active"));
      } catch {
        toast.error("Failed to load members");
      }
    })();
  }, [open, members.length, axios, authHeaders]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return members
      .filter((m) => m.name?.toLowerCase().includes(q) || String(m.membershipNo ?? "").toLowerCase().includes(q))
      .slice(0, 8);
  }, [members, query]);

  const chooseMember = async (m) => {
    setMember(m);
    setQuery("");
    setBreakdown(null);
    setMonthCount(0);
    setExtraIds([]);
    setAdvance("");
    setPreview(null);
    setPreviewError("");
    setLoadingBreakdown(true);
    try {
      const { data } = await axios.get(`/api/payments/manual/member/${m._id}/breakdown`, {
        headers: await authHeaders(),
      });
      if (data.success) setBreakdown(data.breakdown);
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Failed to load the member's dues"));
      setMember(null);
    } finally {
      setLoadingBreakdown(false);
    }
  };

  const unpaidMonths = breakdown?.unpaidMonthlyCharges ?? [];
  const unpaidExtras = breakdown?.unpaidExtraCharges ?? [];
  const inFlight =
    breakdown?.pendingPayment || breakdown?.awaitingConfirmationPayment || breakdown?.manualSubmission;

  // Any change to the selection invalidates the server total.
  const resetPreview = () => {
    setPreview(null);
    setPreviewError("");
  };

  const selection = () => ({
    selectedMonthlyIds: unpaidMonths.slice(0, monthCount).map((c) => String(c._id)),
    selectedExtraIds: extraIds,
    advanceAmount: advance === "" ? 0 : Number(advance),
  });

  const runPreview = async () => {
    const sel = selection();
    if (!sel.selectedMonthlyIds.length && !sel.selectedExtraIds.length && !sel.advanceAmount) {
      setPreviewError("Choose at least one due or enter a credit amount.");
      return;
    }
    if (!Number.isInteger(sel.advanceAmount) || sel.advanceAmount < 0) {
      setPreviewError("Credit amount must be a whole number of taka.");
      return;
    }
    setPreviewing(true);
    setPreviewError("");
    try {
      const { data } = await axios.post(
        "/api/payments/manual/preview",
        { memberId: String(member._id), ...sel },
        { headers: await authHeaders() },
      );
      if (data.success) setPreview({ ...data, selection: sel });
    } catch (e) {
      setPreviewError(getApiErrorMessage(e, "Could not calculate this selection"));
    } finally {
      setPreviewing(false);
    }
  };

  // Same as the member form: shrink screenshots, send PDFs as they are.
  const pickFile = async (event) => {
    const input = event.target;
    const picked = input.files?.[0] ?? null;
    if (!picked) return;
    const refuse = () => {
      toast.error("Proof must be JPG, PNG, WEBP or PDF, up to 5 MB");
      input.value = "";
    };
    if (!PROOF_TYPES.includes(picked.type)) return refuse();
    const ready =
      picked.type === "application/pdf" || validateImageFile(picked)
        ? picked
        : await prepareImageUpload(picked);
    if (ready.size > MAX_PROOF_BYTES) return refuse();
    setFile(ready);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!preview || saving) return;

    setSaving(true);
    try {
      const form = new FormData();
      form.append("memberId", String(member._id));
      form.append("selectedMonthlyIds", JSON.stringify(preview.selection.selectedMonthlyIds));
      form.append("selectedExtraIds", JSON.stringify(preview.selection.selectedExtraIds));
      form.append("advanceAmount", String(preview.selection.advanceAmount));
      form.append("amountSent", String(preview.totalAmount));
      form.append("method", method);
      if (method === "mobile_banking") {
        form.append("provider", provider);
        form.append("payerAccount", payerAccount.trim());
      } else if (method === "bank_transfer") {
        form.append("provider", bankName.trim());
        if (payerAccount.trim()) form.append("payerAccount", payerAccount.trim());
      }
      // Cash: the office's receipt-book number, kept as typed (optional).
      if (method === "cash") {
        if (externalRef.trim()) form.append("receiptBookNo", externalRef.trim());
      } else {
        form.append("externalRef", externalRef.trim().toUpperCase());
      }
      form.append("receivedAt", receivedAt);
      if (file) form.append("proof", file);

      const { data } = await axios.post("/api/payments/manual/record", form, {
        headers: await authHeaders(),
        timeout: UPLOAD_TIMEOUT_MS,
      });
      if (data.success) {
        toast.success("Recorded. Approve it in the list after checking.");
        onRecorded?.();
        onClose();
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Could not record this payment"));
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-start justify-center sm:overflow-y-auto sm:p-6">
      <div className="fixed inset-0 bg-slate-950/50" onClick={() => !saving && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-payment-title"
        className="relative w-full sm:max-w-xl bg-white shadow-2xl rounded-t-2xl sm:rounded-xl
          border border-slate-200 max-h-[92vh] sm:max-h-none flex flex-col font-outfit"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
          <h2 id="record-payment-title" className="text-base font-semibold text-gray-900">
            Record a payment
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. Member */}
          <section>
            <p className={labelClass}>1. Member</p>
            {member ? (
              <div className="flex items-center justify-between gap-3 p-3 border border-gray-200 rounded-lg">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-800 truncate">{member.name}</p>
                  <p className="text-xs text-gray-500 font-mono">{member.membershipNo}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMember(null)}
                  className="text-xs font-medium text-blue-700 hover:underline flex-shrink-0"
                >
                  Change
                </button>
              </div>
            ) : (
              <div>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Name or membership no."
                    className={`${inputClass} pl-9`}
                    autoFocus
                  />
                </div>
                {results.length > 0 && (
                  <ul className="mt-1 border border-gray-200 rounded-lg divide-y divide-gray-100 max-h-60 overflow-y-auto">
                    {results.map((m) => (
                      <li key={m._id}>
                        <button
                          type="button"
                          onClick={() => chooseMember(m)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50"
                        >
                          <span className="text-sm text-gray-800">{m.name}</span>{" "}
                          <span className="text-xs text-gray-400 font-mono">{m.membershipNo}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {loadingBreakdown && <Loader2 className="h-5 w-5 animate-spin text-gray-400 mx-auto" />}

          {member && breakdown && (
            <>
              {inFlight && (
                <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  This member already has a payment waiting. Approve or reject it first.
                </div>
              )}

              {/* 2. What it pays */}
              <section className="space-y-3">
                <p className={labelClass}>2. What this payment clears</p>
                <p className="text-xs text-gray-500">
                  Due ৳{formatAmount(breakdown.totalDue)} · credit ৳{formatAmount(breakdown.creditBalance)}
                </p>

                {unpaidMonths.length > 0 && (
                  <div>
                    <label htmlFor="rec-months" className={labelClass}>
                      Monthly dues (oldest first)
                    </label>
                    <select
                      id="rec-months"
                      value={monthCount}
                      onChange={(e) => {
                        setMonthCount(Number(e.target.value));
                        resetPreview();
                      }}
                      className={inputClass}
                    >
                      <option value={0}>None</option>
                      {unpaidMonths.map((c, i) => {
                        const sum = unpaidMonths.slice(0, i + 1).reduce((s, x) => s + x.amount, 0);
                        const first = unpaidMonths[0];
                        return (
                          <option key={c._id} value={i + 1}>
                            {i === 0
                              ? `${MONTHS[c.month]} ${c.year}`
                              : `${MONTHS[first.month]} ${first.year} – ${MONTHS[c.month]} ${c.year}`}{" "}
                            ({i + 1} · ৳{formatAmount(sum)})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {unpaidExtras.length > 0 && (
                  <div className="space-y-1.5">
                    <p className={labelClass}>Extra charges</p>
                    {unpaidExtras.map((c) => (
                      <label key={c._id} className="flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="checkbox"
                          checked={extraIds.includes(String(c._id))}
                          onChange={() => {
                            const id = String(c._id);
                            setExtraIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
                            resetPreview();
                          }}
                          className="h-4 w-4 accent-blue-600"
                        />
                        <span className="flex-1 min-w-0 truncate">{c.label}</span>
                        <span className="text-xs text-gray-500">৳{formatAmount(c.amount)}</span>
                      </label>
                    ))}
                  </div>
                )}

                <div>
                  <label htmlFor="rec-advance" className={labelClass}>
                    Add to credit (৳, optional)
                  </label>
                  <input
                    id="rec-advance"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={advance}
                    onChange={(e) => {
                      setAdvance(e.target.value);
                      resetPreview();
                    }}
                    className={inputClass}
                  />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={runPreview}
                  disabled={previewing || !!inFlight}
                  className="gap-1.5"
                >
                  {previewing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Calculate total
                </Button>
                {previewError && <p className="text-xs text-red-600">{previewError}</p>}

                {preview && (
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-700 space-y-0.5">
                    {preview.months.map((m) => (
                      <p key={`${m.year}-${m.month}`}>
                        {MONTHS[m.month]} {m.year} — ৳{formatAmount(m.amount)}
                      </p>
                    ))}
                    {preview.extras.map((x, i) => (
                      <p key={`${x.label}-${i}`}>
                        {x.label} — ৳{formatAmount(x.amount)}
                      </p>
                    ))}
                    {preview.advanceAmount > 0 && <p>Credit — ৳{formatAmount(preview.advanceAmount)}</p>}
                    <p className="text-sm font-semibold text-gray-900 pt-1">
                      Total ৳{formatAmount(preview.totalAmount)}
                    </p>
                  </div>
                )}
              </section>

              {/* 3. How it was received */}
              {preview && (
                <section className="space-y-3">
                  <p className={labelClass}>3. How it was received</p>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      ["cash", "Cash"],
                      ["mobile_banking", "Mobile"],
                      ["bank_transfer", "Bank"],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setMethod(value)}
                        aria-pressed={method === value}
                        className={`px-2 py-2 rounded-lg border text-sm font-medium
                          ${method === value
                            ? "border-[var(--color-primary)] bg-blue-50 text-blue-800"
                            : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {method === "mobile_banking" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="rec-provider" className={labelClass}>Service</label>
                        <select id="rec-provider" value={provider} onChange={(e) => setProvider(e.target.value)} className={inputClass}>
                          {MFS.map((m) => (
                            <option key={m.value} value={m.value}>{m.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="rec-payer" className={labelClass}>Sender number</label>
                        <input id="rec-payer" type="tel" inputMode="tel" maxLength={16} value={payerAccount}
                          onChange={(e) => setPayerAccount(e.target.value)} placeholder="01XXXXXXXXX" className={inputClass} />
                      </div>
                    </div>
                  )}

                  {method === "bank_transfer" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="rec-bank" className={labelClass}>Bank name</label>
                        <input id="rec-bank" type="text" maxLength={60} value={bankName}
                          onChange={(e) => setBankName(e.target.value)} className={inputClass} />
                      </div>
                      <div>
                        <label htmlFor="rec-bank-payer" className={labelClass}>Payer account (optional)</label>
                        <input id="rec-bank-payer" type="text" maxLength={40} value={payerAccount}
                          onChange={(e) => setPayerAccount(e.target.value)} className={inputClass} />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="rec-ref" className={labelClass}>
                        {method === "cash" ? "Receipt book no. (optional)" : method === "bank_transfer" ? "Slip / reference" : "TrxID"}
                      </label>
                      <input id="rec-ref" type="text" autoComplete="off" maxLength={method === "bank_transfer" ? 40 : 30}
                        value={externalRef} onChange={(e) => setExternalRef(e.target.value)} className={`${inputClass} ${method === "cash" ? "" : "uppercase"}`} />
                    </div>
                    <div>
                      <label htmlFor="rec-date" className={labelClass}>Date received</label>
                      <input id="rec-date" type="date" value={receivedAt} max={getDhakaDateInputValue()}
                        onChange={(e) => setReceivedAt(e.target.value)} className={inputClass} />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="rec-proof"
                      className="inline-flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg
                        text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      {file ? "Change proof" : "Attach proof (optional)"}
                    </label>
                    <input id="rec-proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={pickFile} className="sr-only" />
                    {file && <span className="text-xs text-gray-600 truncate min-w-0">{file.name}</span>}
                  </div>
                </section>
              )}
            </>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-gray-100">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={!preview || saving || !!inFlight} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {preview ? `Record ৳${formatAmount(preview.totalAmount)}` : "Record"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
