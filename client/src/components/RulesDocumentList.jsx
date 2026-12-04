// client/src/components/RulesDocumentList.jsx
//
// Public list of rules & regulations PDFs (one section). Used by the
// Rules & Regulations page and at the bottom of committee pages.
// Titles/descriptions are staff-typed content: shown as typed, never translated.

import React from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, FileText } from "lucide-react";
import { formatDate } from "../utils/formatDate";
import { isAllowedLink } from "../utils/safeLink";
import { formatFileSize } from "./member/MemberDocumentsSection";

export default function RulesDocumentList({ documents }) {
  const { t } = useTranslation("about");

  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {documents.map((doc) => {
        const href = isAllowedLink(doc.fileUrl) ? doc.fileUrl : null;
        return (
          <li
            key={doc._id}
            className="flex flex-col rounded-xl border border-gray-100 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
          >
            <div className="flex items-start gap-3">
              <div className="shrink-0 rounded-lg bg-emerald-50 p-2.5 text-emerald-600">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-gray-900 break-words">{doc.title}</h3>
                {doc.description && (
                  <p className="mt-1 text-sm text-gray-600 font-outfit whitespace-pre-line break-words">
                    {doc.description}
                  </p>
                )}
                <p className="mt-2 text-xs text-gray-400">
                  PDF · {formatFileSize(doc.fileSize)} · {t("rules.updated")} {formatDate(doc.updatedAt)}
                </p>
              </div>
            </div>

            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center justify-center gap-2 self-start rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
              >
                <ExternalLink className="h-4 w-4" />
                {t("rules.view")}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
