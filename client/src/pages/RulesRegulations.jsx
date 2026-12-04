// client/src/pages/RulesRegulations.jsx
//
// Public "Rules & Regulations" page (About menu). Shows the PDFs admins
// upload in Manage Committee, grouped by section: society bye-laws,
// membership rules, Executive Committee, Advisory Committee. A section with
// no documents is not shown. Same hero/breadcrumb pattern as CommitteeSection.

import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight, ScrollText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppContext } from "../context/AppContext";
import usePageTitle from "../hooks/usePageTitle";
import RulesDocumentList from "../components/RulesDocumentList";
import { RULE_CATEGORIES } from "../utils/ruleCategories";

export default function RulesRegulations() {
  const { axios } = useAppContext();
  const { t } = useTranslation("about");
  const { t: tc } = useTranslation("common");
  const { t: tn } = useTranslation("navbar");
  const title = tn("aboutMenu.rules");
  usePageTitle(title);

  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { data } = await axios.get("/api/committee-documents");
        if (!cancelled) setDocuments(data.documents || []);
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [axios]);

  const sections = RULE_CATEGORIES
    .map((key) => ({ key, items: documents.filter((d) => d.category === key) }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="w-full bg-white min-h-screen">
      {/* Hero */}
      <div className="relative w-full overflow-hidden">
        <div className="absolute inset-0 bg-[url('/src/assets/heroImage6.webp')] bg-cover bg-center" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/55 to-black/75" />

        <div className="relative z-10 max-w-4xl mx-auto px-4 md:px-8 py-16 md:py-20 flex flex-col items-center text-center">
          <nav aria-label={tc("breadcrumb.label")} className="mb-5">
            <ol className="flex items-center justify-center gap-1.5 text-base flex-wrap">
              <li>
                <Link to="/" className="text-white/70 hover:text-white font-outfit font-medium transition-colors">
                  {tc("breadcrumb.home")}
                </Link>
              </li>
              <li className="flex items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-white/40" strokeWidth={2} />
                <Link to="/about-us" className="text-white/70 hover:text-white font-outfit font-medium transition-colors">
                  {tc("breadcrumb.aboutUs")}
                </Link>
              </li>
              <li className="flex items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-white/40" strokeWidth={2} />
                <span className="text-emerald-400 font-outfit font-medium">{title}</span>
              </li>
            </ol>
          </nav>

          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-3xl md:text-4xl font-bold text-white leading-tight"
          >
            {title}
          </motion.h1>
          <p className="mt-3 max-w-2xl text-white/80 font-outfit">{t("rules.intro")}</p>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-5xl mx-auto px-4 md:px-8 mt-10 md:mt-12 pb-20">
        {loading ? (
          <div className="flex justify-center items-center h-48">
            <div className="animate-spin h-8 w-8 border-2 border-gray-200 border-t-emerald-500 rounded-full" />
          </div>
        ) : error ? (
          <p className="py-16 text-center text-gray-500 font-outfit">{t("rules.loadError")}</p>
        ) : sections.length === 0 ? (
          <div className="py-16 text-center">
            <ScrollText className="h-10 w-10 text-gray-200 mx-auto mb-3" />
            <p className="text-gray-400 font-outfit">{t("rules.empty")}</p>
          </div>
        ) : (
          <div className="space-y-12">
            {sections.map((section) => (
              <section key={section.key} aria-labelledby={`rules-${section.key}`}>
                <div className="mb-5 flex items-center gap-3">
                  <span className="h-6 w-1 rounded-full bg-emerald-500" />
                  <h2 id={`rules-${section.key}`} className="text-xl md:text-2xl font-bold text-gray-900">
                    {t(`rules.categories.${section.key}`)}
                  </h2>
                </div>
                <RulesDocumentList documents={section.items} />
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
