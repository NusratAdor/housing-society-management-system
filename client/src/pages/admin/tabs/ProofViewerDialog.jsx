// client/src/pages/admin/tabs/ProofViewerDialog.jsx
//
// Shows a manual-payment proof (screenshot or slip). The file lives in a
// PRIVATE bucket, so it is fetched with the admin's token as a blob and
// shown from a local object URL. No public link is ever created.

import React, { useEffect, useState } from "react";
import { X, Loader2, Download, AlertCircle } from "lucide-react";
import { useAppContext } from "../../../context/AppContext";

export default function ProofViewerDialog({ paymentId, onClose }) {
  const { axios, getToken } = useAppContext();
  const [state, setState] = useState({ loading: true, url: null, type: null, error: false });

  useEffect(() => {
    if (!paymentId) return undefined;
    let objectUrl = null;
    let cancelled = false;

    (async () => {
      setState({ loading: true, url: null, type: null, error: false });
      try {
        const token = await getToken();
        const response = await axios.get(`/api/payments/manual/${paymentId}/proof`, {
          headers: { Authorization: `Bearer ${token}` },
          responseType: "blob",
        });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(response.data);
        setState({ loading: false, url: objectUrl, type: response.data.type, error: false });
      } catch {
        if (!cancelled) setState({ loading: false, url: null, type: null, error: true });
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl); // free memory, nothing left behind
    };
  }, [paymentId, axios, getToken]);

  useEffect(() => {
    if (!paymentId) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [paymentId, onClose]);

  if (!paymentId) return null;

  const isPdf = state.type === "application/pdf";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <div className="fixed inset-0 bg-slate-950/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Payment proof"
        className="relative w-full max-w-3xl bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-100">
          <p className="text-sm font-semibold text-gray-800">Payment proof</p>
          <div className="flex items-center gap-2">
            {state.url && (
              <a
                href={state.url}
                download={isPdf ? "payment-proof.pdf" : "payment-proof"}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium
                  text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
              >
                <Download className="h-3.5 w-3.5" /> Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-gray-50 flex items-center justify-center min-h-[240px]">
          {state.loading && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
          {state.error && (
            <div className="text-center text-sm text-red-600 p-6">
              <AlertCircle className="h-6 w-6 mx-auto mb-2" />
              Could not load the proof file.
            </div>
          )}
          {state.url && !isPdf && (
            <img src={state.url} alt="Payment proof" className="max-w-full max-h-[80vh] object-contain" />
          )}
          {state.url && isPdf && (
            <>
              {/* Phones often cannot show a PDF inline — the Download button covers that. */}
              <iframe title="Payment proof PDF" src={state.url} className="hidden sm:block w-full h-[75vh]" />
              <p className="sm:hidden text-sm text-gray-600 p-6 text-center">
                PDF proof — use Download to open it.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
