// client/src/components/admin/CommitteeRulesManager.jsx
//
// Manage Committee → "Rules & Regulations" card. Rules are per section
// (society bye-laws, membership, Executive Committee, Advisory Committee),
// NOT per person, so they live in their own card below the people list.
// Shown publicly on /about-us/rules and at the bottom of the matching
// committee page. PDF only (checked again by the server).

import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Edit, ExternalLink, FileText, Loader2, ScrollText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppContext } from "../../context/AppContext";
import { getApiErrorMessage, logApiError } from "../../utils/apiError";
import { formatDate } from "../../utils/formatDate";
import { isAllowedLink } from "../../utils/safeLink";
import { RULE_CATEGORIES, RULE_CATEGORY_ADMIN_LABELS } from "../../utils/ruleCategories";
import { formatFileSize } from "../member/MemberDocumentsSection";
import ConfirmActionDialog from "./ConfirmActionDialog";

const MAX_BYTES = 10 * 1024 * 1024;
const EMPTY_FORM = { _id: null, category: "general", title: "", description: "", order: 0 };

const inputClass =
  "w-full px-3 py-2 text-sm border border-gray-200 rounded-md outline-none " +
  "focus:ring-2 focus:ring-[var(--color-primary)]/20 focus:border-[var(--color-primary)] bg-white";

export default function CommitteeRulesManager() {
  const { axios, getToken } = useAppContext();
  const fileInputRef = useRef(null);

  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axios.get("/api/committee-documents");
      setDocuments(data.documents || []);
    } catch (error) {
      logApiError("Load committee rules", error);
      toast.error("Could not load rules & regulations");
    } finally {
      setLoading(false);
    }
  }, [axios]);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  const handleFileChange = (event) => {
    const chosen = event.target.files?.[0] || null;
    if (chosen && chosen.type !== "application/pdf") {
      toast.error("Only PDF files are allowed");
      event.target.value = "";
      return setFile(null);
    }
    if (chosen && chosen.size > MAX_BYTES) {
      toast.error("The PDF must be 10 MB or smaller");
      event.target.value = "";
      return setFile(null);
    }
    setFile(chosen);
  };

  const startEdit = (doc) => {
    setForm({
      _id: doc._id,
      category: doc.category,
      title: doc.title,
      description: doc.description || "",
      order: doc.order ?? 0,
    });
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!form.title.trim()) return toast.error("Title is required");
    if (!form._id && !file) return toast.error("Please choose a PDF file");

    setSaving(true);
    try {
      const token = await getToken();
      const payload = new FormData();
      payload.append("category", form.category);
      payload.append("title", form.title.trim());
      payload.append("description", form.description.trim());
      payload.append("order", String(form.order === "" ? 0 : form.order));
      if (file) payload.append("file", file);

      const config = { headers: { Authorization: `Bearer ${token}` } };
      if (form._id) {
        const { data } = await axios.put(`/api/committee-documents/${form._id}`, payload, config);
        setDocuments((previous) => previous.map((d) => (d._id === form._id ? data.document : d)));
        toast.success("Document updated");
      } else {
        const { data } = await axios.post("/api/committee-documents", payload, config);
        setDocuments((previous) => [...previous, data.document]);
        toast.success("Document added");
      }
      resetForm();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Could not save the document"));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const token = await getToken();
      await axios.delete(`/api/committee-documents/${deleteTarget._id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDocuments((previous) => previous.filter((d) => d._id !== deleteTarget._id));
      if (form._id === deleteTarget._id) resetForm();
      toast.success("Document deleted");
      setDeleteTarget(null);
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Could not delete the document"));
    } finally {
      setDeleting(false);
    }
  };

  const grouped = RULE_CATEGORIES.map((key) => ({
    key,
    items: documents
      .filter((d) => d.category === key)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  }));

  return (
    <section className="mt-10 border-t border-gray-100 pt-8">
      <div className="mb-6 flex items-start gap-3">
        <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
          <ScrollText className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-playfair text-xl font-semibold text-gray-900">Rules &amp; Regulations</h2>
          <p className="text-sm text-gray-400 mt-1">
            PDFs for the whole society or a committee (not for individual people). Shown on the
            public "Rules &amp; Regulations" page and on the matching committee page.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form */}
        <div className="bg-white border border-gray-100 rounded-lg p-6 shadow-sm h-fit">
          <h3 className="font-semibold text-gray-800 mb-5">
            {form._id ? `Edit — ${form.title || "document"}` : "Add Document"}
          </h3>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="rule-category" className="block text-xs font-medium text-gray-600 mb-1.5">Section *</label>
              <select id="rule-category" name="category" value={form.category} onChange={handleChange} className={inputClass}>
                {RULE_CATEGORIES.map((key) => (
                  <option key={key} value={key}>{RULE_CATEGORY_ADMIN_LABELS[key]}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rule-title" className="block text-xs font-medium text-gray-600 mb-1.5">Title *</label>
              <input id="rule-title" name="title" value={form.title} onChange={handleChange} maxLength={150}
                placeholder="e.g. Executive Committee Rules 2026" className={inputClass} />
            </div>

            <div>
              <label htmlFor="rule-description" className="block text-xs font-medium text-gray-600 mb-1.5">Short description</label>
              <textarea id="rule-description" name="description" value={form.description} onChange={handleChange}
                rows={3} maxLength={500} placeholder="Optional" className={`${inputClass} resize-none`} />
            </div>

            <div>
              <label htmlFor="rule-order" className="block text-xs font-medium text-gray-600 mb-1.5">Display order</label>
              <input id="rule-order" name="order" type="number" min={0} max={999} value={form.order}
                onChange={handleChange} className={inputClass} />
              <p className="mt-1 text-xs text-gray-400">Lower numbers are shown first.</p>
            </div>

            <div>
              <label htmlFor="rule-file" className="block text-xs font-medium text-gray-600 mb-1.5">
                PDF file {form._id ? "(choose only to replace)" : "*"}
              </label>
              <input id="rule-file" ref={fileInputRef} type="file" accept="application/pdf,.pdf"
                onChange={handleFileChange}
                className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-gray-200" />
              <p className="mt-1 text-xs text-gray-400">PDF only, up to 10 MB.</p>
            </div>

            <div className="flex gap-2 pt-1">
              <Button type="submit" disabled={saving} className="flex-1 gap-2">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? "Saving…" : form._id ? "Update Document" : "Add Document"}
              </Button>
              {form._id && (
                <Button type="button" variant="outline" onClick={resetForm} disabled={saving}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </div>

        {/* List */}
        <div className="lg:col-span-2 space-y-6">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.key}>
                <h4 className="mb-2 text-sm font-semibold text-gray-700">
                  {RULE_CATEGORY_ADMIN_LABELS[group.key]}{" "}
                  <span className="font-normal text-gray-400">({group.items.length})</span>
                </h4>
                {group.items.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-gray-200 px-4 py-3 text-xs text-gray-400">
                    No documents in this section.
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100 bg-white shadow-sm">
                    {group.items.map((doc) => (
                      <li key={doc._id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <FileText className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-gray-900">{doc.title}</p>
                            <p className="truncate text-xs text-gray-400">
                              Order {doc.order ?? 0} · {doc.originalName} · {formatFileSize(doc.fileSize)} · {formatDate(doc.updatedAt)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          {isAllowedLink(doc.fileUrl) && (
                            <a href={doc.fileUrl} target="_blank" rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                              <ExternalLink className="h-3.5 w-3.5" /> View
                            </a>
                          )}
                          <button type="button" onClick={() => startEdit(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                            <Edit className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <ConfirmActionDialog
        open={deleteTarget !== null}
        title="Delete document"
        description={`Delete "${deleteTarget?.title || ""}"? It will be removed from the website. This cannot be undone.`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
