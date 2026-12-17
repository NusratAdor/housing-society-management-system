// client/src/components/member/ReportPaymentModal.jsx
//
// B6 — a member reports a payment they already sent by bKash / Nagad /
// Rocket / Upay or by bank deposit. Nothing here is trusted: the server
// re-checks the selection, the amount, the TrxID format, the file type and
// the duplicate reference. The checks below only give fast, friendly errors.
//
// The amount is NOT editable. It is exactly what the member selected on the
// payment page, so the report always matches real dues.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import {
  X,
  Loader2,
  Copy,
  Check,
  Paperclip,
  Smartphone,
  Landmark,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppContext } from "../../context/AppContext";
import { formatAmount } from "../../utils/formatMoney";
import { getDhakaDateInputValue } from "../../utils/formatDate";
import { getApiErrorMessage } from "../../utils/apiError";
import { normalizeBdMobile, formatBdMobile } from "../../utils/phoneUtils";
import { prepareImageUpload, validateImageFile } from "../../utils/prepareImageUpload";

const PROVIDER_LABELS = {
  bkash: "bKash",
  nagad: "Nagad",
  rocket: "Rocket",
  upay: "Upay",
};

// Same limits and patterns as the backend (manualPaymentService); the
// server re-checks everything, these only give an early, friendly message.
const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const TRX_PATTERN = /^[A-Z0-9]{6,20}$/;
const BANK_REF_PATTERN = /^[A-Z0-9][A-Z0-9\-/ ]{2,39}$/;
// An upload on a slow mobile connection needs longer than the 15 s default.
const UPLOAD_TIMEOUT_MS = 60_000;

const inputClass =
  "w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm bg-white " +
  "focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400";

// Small "copy" button so the member does not mistype the society number.
const CopyValue = ({ value, label }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be blocked (old browser, http). The value is visible anyway.
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={label}
      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium
        text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50 flex-shrink-0"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
};

export default function ReportPaymentModal({
  open,
  onClose,
  amount,
  selection,
  channels,
  onSubmitted,
}) {
  const { t } = useTranslation("payment");
  const { axios, getToken } = useAppContext();

  const mfsAccounts = useMemo(() => channels?.mfs ?? [], [channels]);
  const bank = channels?.bank ?? null;

  const [method, setMethod] = useState("mobile_banking");
  const [provider, setProvider] = useState("");
  const [externalRef, setExternalRef] = useState("");
  const [payerAccount, setPayerAccount] = useState("");
  const [receivedAt, setReceivedAt] = useState(getDhakaDateInputValue);
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [preparingFile, setPreparingFile] = useState(false);
  const fileInputRef = useRef(null);

  // Fresh form every time it opens.
  useEffect(() => {
    if (!open) return;
    const firstMethod = mfsAccounts.length > 0 ? "mobile_banking" : "bank_transfer";
    setMethod(firstMethod);
    setProvider(mfsAccounts[0]?.provider ?? "");
    setExternalRef("");
    setPayerAccount("");
    setReceivedAt(getDhakaDateInputValue());
    setFile(null);
    setErrors({});
    setSubmitting(false);
  }, [open, mfsAccounts]);

  // Escape closes, but never while a submit is running.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && !submitting && onClose();
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  const selectedAccount = mfsAccounts.find((a) => a.provider === provider) ?? null;

  // Screenshots are shrunk in the browser first (same helper as the gallery
  // uploads): a 3 MB phone screenshot becomes ~300 KB, so it uploads fast
  // on mobile data and uses little storage. PDFs are sent as they are.
  const pickFile = async (event) => {
    const input = event.target;
    const picked = input.files?.[0] ?? null;
    if (!picked) return;
    const fail = (key) => {
      setErrors((e) => ({ ...e, file: t(key) }));
      input.value = "";
    };
    if (!PROOF_TYPES.includes(picked.type)) return fail("report.errors.fileType");

    let ready = picked;
    if (picked.type !== "application/pdf") {
      if (validateImageFile(picked)) return fail("report.errors.fileSize");
      setPreparingFile(true);
      ready = await prepareImageUpload(picked);
      setPreparingFile(false);
    }
    if (ready.size > MAX_PROOF_BYTES) return fail("report.errors.fileSize");

    setErrors((e) => ({ ...e, file: undefined }));
    setFile(ready);
  };

  const validate = () => {
    const next = {};
    const ref = externalRef.trim().toUpperCase();
    if (method === "mobile_banking") {
      if (!provider) next.provider = t("report.errors.provider");
      if (!TRX_PATTERN.test(ref.replace(/\s+/g, ""))) next.externalRef = t("report.errors.trx");
      if (!normalizeBdMobile(payerAccount)) next.payerAccount = t("report.errors.mobile");
    } else if (!BANK_REF_PATTERN.test(ref)) {
      next.externalRef = t("report.errors.bankRef");
    }
    if (!receivedAt || receivedAt > getDhakaDateInputValue()) {
      next.receivedAt = t("report.errors.date");
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting || preparingFile || !validate()) return;

    setSubmitting(true);
    try {
      const form = new FormData();
      // Arrays travel as JSON text in multipart; the server parses and checks them.
      form.append("selectedMonthlyIds", JSON.stringify(selection.selectedMonthlyIds ?? []));
      form.append("selectedExtraIds", JSON.stringify(selection.selectedExtraIds ?? []));
      form.append("advanceAmount", String(selection.advanceAmount ?? 0));
      form.append("amountSent", String(amount));
      form.append("method", method);
      // Bank deposits: the server takes the bank from its own config.
      if (method === "mobile_banking") {
        form.append("provider", provider);
        form.append("payerAccount", normalizeBdMobile(payerAccount));
      }
      form.append("externalRef", externalRef.trim().toUpperCase());
      form.append("receivedAt", receivedAt);
      if (file) form.append("proof", file);

      const token = await getToken();
      const { data } = await axios.post("/api/payments/manual", form, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: UPLOAD_TIMEOUT_MS,
      });

      if (data?.success) {
        toast.success(t("report.toast.submitted"));
        onSubmitted?.();
        onClose();
        return;
      }
      toast.error(data?.message || t("report.toast.failed"));
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("report.toast.failed")));
    } finally {
      setSubmitting(false);
    }
  };

  const fieldError = (key) =>
    errors[key] ? <p className="text-xs text-red-600 mt-1">{errors[key]}</p> : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-start justify-center sm:overflow-y-auto sm:p-6">
      <div
        className="fixed inset-0 bg-slate-950/50"
        onClick={() => !submitting && onClose()}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-payment-title"
        className="relative w-full sm:max-w-lg bg-white shadow-2xl font-outfit
          rounded-t-2xl sm:rounded-xl border border-slate-200
          max-h-[92vh] sm:max-h-none flex flex-col"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100">
          <div>
            <h2 id="report-payment-title" className="text-base font-semibold text-gray-900">
              {t("report.title")}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {t("report.amountLine", { amount: formatAmount(amount) })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label={t("report.close")}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Method */}
          <div className="grid grid-cols-2 gap-2">
            {mfsAccounts.length > 0 && (
              <button
                type="button"
                onClick={() => setMethod("mobile_banking")}
                aria-pressed={method === "mobile_banking"}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium
                  ${method === "mobile_banking"
                    ? "border-[var(--color-primary)] bg-blue-50 text-blue-800"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
              >
                <Smartphone className="h-4 w-4" /> {t("report.method.mobile")}
              </button>
            )}
            {bank && (
              <button
                type="button"
                onClick={() => setMethod("bank_transfer")}
                aria-pressed={method === "bank_transfer"}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium
                  ${method === "bank_transfer"
                    ? "border-[var(--color-primary)] bg-blue-50 text-blue-800"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
              >
                <Landmark className="h-4 w-4" /> {t("report.method.bank")}
              </button>
            )}
          </div>

          {/* Where to send */}
          {method === "mobile_banking" ? (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {t("report.fields.provider")}
              </label>
              <div className="flex flex-wrap gap-2">
                {mfsAccounts.map((a) => (
                  <button
                    key={a.provider}
                    type="button"
                    onClick={() => setProvider(a.provider)}
                    aria-pressed={provider === a.provider}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold
                      ${provider === a.provider
                        ? "border-[var(--color-primary)] bg-blue-50 text-blue-800"
                        : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                  >
                    {PROVIDER_LABELS[a.provider] ?? a.provider}
                  </button>
                ))}
              </div>
              {fieldError("provider")}

              {selectedAccount && (
                <div className="mt-3 flex items-center justify-between gap-3 p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <div className="min-w-0">
                    <p className="text-[11px] text-gray-500">
                      {t("report.sendTo", { provider: PROVIDER_LABELS[selectedAccount.provider] })}
                    </p>
                    <p className="text-sm font-semibold text-gray-900 tracking-wide break-all">
                      {formatBdMobile(selectedAccount.number)}
                    </p>
                  </div>
                  <CopyValue value={selectedAccount.number} label={t("report.copy")} />
                </div>
              )}
            </div>
          ) : (
            bank && (
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-sm space-y-1">
                <p className="text-[11px] text-gray-500">{t("report.depositTo")}</p>
                <p className="font-semibold text-gray-900">{bank.bankName}</p>
                {bank.accountName && <p className="text-gray-700">{bank.accountName}</p>}
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-gray-900 tracking-wide break-all">{bank.accountNo}</p>
                  <CopyValue value={bank.accountNo} label={t("report.copy")} />
                </div>
                {bank.branch && <p className="text-xs text-gray-500">{bank.branch}</p>}
              </div>
            )
          )}

          {/* Reference */}
          <div>
            <label htmlFor="report-ref" className="block text-xs font-medium text-gray-600 mb-1">
              {method === "mobile_banking" ? t("report.fields.trx") : t("report.fields.bankRef")}
            </label>
            <input
              id="report-ref"
              type="text"
              value={externalRef}
              onChange={(e) => setExternalRef(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={method === "mobile_banking" ? 20 : 40}
              placeholder={method === "mobile_banking" ? "8N7A2B3C4D" : ""}
              className={`${inputClass} uppercase`}
            />
            {fieldError("externalRef")}
          </div>

          {/* Sender number (MFS only) */}
          {method === "mobile_banking" && (
            <div>
              <label htmlFor="report-mobile" className="block text-xs font-medium text-gray-600 mb-1">
                {t("report.fields.sender")}
              </label>
              <input
                id="report-mobile"
                type="tel"
                inputMode="tel"
                value={payerAccount}
                onChange={(e) => setPayerAccount(e.target.value)}
                autoComplete="tel"
                maxLength={16}
                placeholder="01XXXXXXXXX"
                className={inputClass}
              />
              {fieldError("payerAccount")}
            </div>
          )}

          {/* Date */}
          <div>
            <label htmlFor="report-date" className="block text-xs font-medium text-gray-600 mb-1">
              {t("report.fields.date")}
            </label>
            <input
              id="report-date"
              type="date"
              value={receivedAt}
              max={getDhakaDateInputValue()}
              onChange={(e) => setReceivedAt(e.target.value)}
              className={inputClass}
            />
            {fieldError("receivedAt")}
          </div>

          {/* Proof (optional) */}
          <div>
            <p className="block text-xs font-medium text-gray-600 mb-1">
              {t("report.fields.proof")}{" "}
              <span className="text-gray-400 font-normal">{t("report.optional")}</span>
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={pickFile}
              className="sr-only"
              id="report-proof"
            />
            <div className="flex items-center gap-2">
              <label
                htmlFor="report-proof"
                className="inline-flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg
                  text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                {preparingFile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Paperclip className="h-3.5 w-3.5" />
                )}
                {file ? t("report.changeFile") : t("report.chooseFile")}
              </label>
              {file && (
                <>
                  <span className="text-xs text-gray-600 truncate min-w-0 flex-1">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    aria-label={t("report.removeFile")}
                    className="p-1 text-gray-400 hover:text-gray-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
            <p className="text-[11px] text-gray-400 mt-1">{t("report.fileHint")}</p>
            {fieldError("file")}
          </div>

          <p className="text-xs text-gray-500 bg-amber-50 border border-amber-100 rounded-lg p-3">
            {t("report.note")}
          </p>

          {/* Actions — sticky on phones so the button is always reachable. */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1 pb-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 text-sm font-medium text-gray-600 border border-gray-200
                rounded-lg hover:bg-gray-50 disabled:opacity-40"
            >
              {t("report.cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting || preparingFile}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5
                bg-[var(--color-primary)] text-white text-sm font-semibold rounded-lg
                hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? t("report.submitting") : t("report.submit", { amount: formatAmount(amount) })}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
