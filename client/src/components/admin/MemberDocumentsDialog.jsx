// client/src/components/admin/MemberDocumentsDialog.jsx
//
// Admin, read-only: a member's optional documents (deed etc.).
// Loads only when opened (no extra request per table row). Files are private;
// download goes through the admin endpoint, which checks the admin role.

import React, { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { Download, FileText, Loader2, X } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { downloadBlob } from "../../utils/downLoadFile";
import { formatDate } from "../../utils/formatDate";
import { logApiError } from "../../utils/apiError";
import { formatFileSize } from "../member/MemberDocumentsSection";

export default function MemberDocumentsDialog({ member, onClose }) {
  const { axios, getToken } = useAppContext();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(false);
      try {
        const token = await getToken();
        const { data } = await axios.get(`/api/admin/members/${member._id}/documents`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!cancelled) setDocuments(data.documents || []);
      } catch (err) {
        logApiError("Member documents", err);
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [axios, getToken, member._id]);

  // Close on Escape
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleDownload = async (doc) => {
    if (downloadingId) return;
    setDownloadingId(doc._id);
    try {
      const token = await getToken();
      const { data } = await axios.get(
        `/api/admin/members/${member._id}/documents/${doc._id}/file`,
        { headers: { Authorization: `Bearer ${token}` }, responseType: "blob" },
      );
      downloadBlob(data, doc.originalName || `${doc.title}.pdf`);
    } catch (err) {
      logApiError("Member document download", err);
      toast.error("Could not download the document");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-6">
      <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="member-documents-title"
        className="relative w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id="member-documents-title" className="text-lg font-semibold text-slate-900">
              Documents
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {member.name} · Membership No. {member.membershipNo}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5 sm:p-6">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          ) : error ? (
            <p className="rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
              Could not load documents. Close and try again.
            </p>
          ) : documents.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">
              This member has not uploaded any documents.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {documents.map((doc) => (
                <li key={doc._id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="rounded-lg bg-red-50 p-2 text-red-600">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{doc.title}</p>
                      <p className="truncate text-xs text-slate-500">
                        {doc.originalName} · {formatFileSize(doc.fileSize)} · {formatDate(doc.createdAt)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownload(doc)}
                    disabled={downloadingId !== null}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    {downloadingId === doc._id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    Download
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
