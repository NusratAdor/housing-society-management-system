// client/src/components/member/MemberDocumentsSection.jsx
//
// Optional member documents (deed / দলিল, allotment letter, ...), shown on the
// Profile page below the profile form. Its own card and state: uploading a
// file never touches the profile form, and the form's Save button never
// touches documents.
//
// Files are private: there is no public link. Download goes through
// GET /api/members/me/documents/:id/file (auth checked on the server).
// Limits are enforced by the server (PDF only, 10 MB, 10 documents); the
// checks here only give a faster message.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import {
  Download,
  FileText,
  Loader2,
  Lock,
  Trash2,
  Upload,
} from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { getApiErrorMessage } from "../../utils/apiError";
import { downloadBlob } from "../../utils/downLoadFile";
import { formatDate } from "../../utils/formatDate";

const MAX_BYTES = 10 * 1024 * 1024;
const TITLE_MAX = 120;

export const formatFileSize = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function MemberDocumentsSection() {
  const { t } = useTranslation("profile");
  const { axios, getToken, memberProfile } = useAppContext();
  const fileInputRef = useRef(null);

  const [documents, setDocuments] = useState([]);
  const [limit, setLimit] = useState(10);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState(null); // download/delete in progress

  const isActiveMember = memberProfile?.status === "active";

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/members/me/documents", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDocuments(data.documents || []);
      if (Number.isInteger(data.limit)) setLimit(data.limit);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [axios, getToken]);

  useEffect(() => {
    if (isActiveMember) loadDocuments();
  }, [isActiveMember, loadDocuments]);

  if (!isActiveMember) return null;

  const atLimit = documents.length >= limit;

  const resetForm = () => {
    setTitle("");
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = (event) => {
    const chosen = event.target.files?.[0] || null;
    if (!chosen) return setFile(null);

    if (chosen.type !== "application/pdf") {
      toast.error(t("documents.errors.pdfOnly"));
      event.target.value = "";
      return setFile(null);
    }
    if (chosen.size > MAX_BYTES) {
      toast.error(t("documents.errors.tooLarge"));
      event.target.value = "";
      return setFile(null);
    }

    setFile(chosen);
    // Suggest a title from the file name; the member can change it.
    if (!title.trim()) setTitle(chosen.name.replace(/\.pdf$/i, "").slice(0, TITLE_MAX));
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    if (uploading) return;

    if (!title.trim()) return toast.error(t("documents.errors.titleRequired"));
    if (!file) return toast.error(t("documents.errors.fileRequired"));

    setUploading(true);
    try {
      const token = await getToken();
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("file", file);

      const { data } = await axios.post("/api/members/me/documents", formData, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDocuments((previous) => [data.document, ...previous]);
      resetForm();
      toast.success(t("documents.toast.uploaded"));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("documents.toast.uploadFailed")));
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc) => {
    if (busyId) return;
    setBusyId(doc._id);
    try {
      const token = await getToken();
      const { data } = await axios.get(`/api/members/me/documents/${doc._id}/file`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: "blob",
      });
      downloadBlob(data, doc.originalName || `${doc.title}.pdf`);
    } catch {
      toast.error(t("documents.toast.downloadFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (doc) => {
    if (busyId) return;
    if (!window.confirm(t("documents.confirmDelete", { title: doc.title }))) return;

    setBusyId(doc._id);
    try {
      const token = await getToken();
      await axios.delete(`/api/members/me/documents/${doc._id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDocuments((previous) => previous.filter((d) => d._id !== doc._id));
      toast.success(t("documents.toast.deleted"));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("documents.toast.deleteFailed")));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            {t("documents.title")}{" "}
            <span className="text-sm font-normal text-slate-400">({t("documents.optional")})</span>
          </h3>
          <p className="mt-1 text-sm text-slate-500">{t("documents.description")}</p>
        </div>
        {!loading && !loadError && (
          <span className="shrink-0 text-xs font-medium text-slate-400">
            {t("documents.count", { count: documents.length, limit })}
          </span>
        )}
      </div>

      <p className="mb-5 flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
        {t("documents.privacy")}
      </p>

      {/* Upload */}
      {atLimit ? (
        <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          {t("documents.limitReached", { limit })}
        </p>
      ) : (
        <form onSubmit={handleUpload} className="mb-6 grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <div>
            <label htmlFor="document-title" className="mb-1.5 block text-sm font-medium text-slate-700">
              {t("documents.fields.title")}
            </label>
            <input
              id="document-title"
              type="text"
              value={title}
              maxLength={TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t("documents.placeholders.title")}
              disabled={uploading}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50"
            />
          </div>

          <div>
            <label htmlFor="document-file" className="mb-1.5 block text-sm font-medium text-slate-700">
              {t("documents.fields.file")}
            </label>
            <input
              id="document-file"
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              disabled={uploading}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-emerald-700 hover:file:bg-emerald-100"
            />
            <p className="mt-1 text-xs text-slate-400">{t("documents.hints.file")}</p>
          </div>

          <button
            type="submit"
            disabled={uploading || !file}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 md:mb-5"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading ? t("documents.actions.uploading") : t("documents.actions.upload")}
          </button>
        </form>
      )}

      {/* List */}
      {loading ? (
        <div className="flex justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
          {t("documents.loadError")}{" "}
          <button type="button" onClick={loadDocuments} className="font-semibold underline">
            {t("documents.actions.retry")}
          </button>
        </div>
      ) : documents.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">
          {t("documents.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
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

              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(doc)}
                  disabled={busyId !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {busyId === doc._id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  {t("documents.actions.download")}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(doc)}
                  disabled={busyId !== null}
                  aria-label={t("documents.actions.delete")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("documents.actions.delete")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
