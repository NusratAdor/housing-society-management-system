// client/src/pages/AboutSociety.jsx
//
// CHANGE: replaced placeholder Story/Mission/Vision blurbs with the
// Society's real founding history, provided by the client. Restructured
// from three short boxes into a full narrative article — the real
// content has natural section breaks (Foundation Years, Growth,
// Safeguarding the Vision, Leadership, etc.) that a short-blurb layout
// couldn't accommodate. Each section reuses the same heading style
// already established elsewhere on this page (icon + bold heading),
// and the closing passage is styled as a pull-quote, matching the
// emerald-accent callout pattern already used across the site.

import React from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ChevronRight, Building2, Landmark, TrendingUp,
  ShieldCheck, Users, HeartHandshake, Compass,
} from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import usePageTitle from "../hooks/usePageTitle";

// Text lives in i18n/locales/<lng>/about.json → society.sections.<id>.
const SECTIONS = [
  { id: "beginning", icon: Landmark },
  { id: "foundation", icon: Building2 },
  { id: "growth", icon: TrendingUp },
  { id: "safeguarding", icon: ShieldCheck },
  { id: "leadership", icon: Users },
  { id: "moreThanHousing", icon: Compass },
  { id: "legacy", icon: HeartHandshake },
];

const AboutSociety = () => {
  const { t } = useTranslation("about");
  const { t: tc } = useTranslation("common");
  usePageTitle(t("society.pageTitle"));

  return (
    <div className="w-full bg-white min-h-screen">

      {/* Hero */}
      <div className="relative w-full overflow-hidden">
        <div className="absolute inset-0 bg-[url('/src/assets/heroImage6.webp')] bg-cover bg-center" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/55 to-black/75" />

        <div className="relative z-10 max-w-3xl mx-auto px-4 md:px-8 py-16 md:py-20 flex flex-col items-center text-center">
          <nav aria-label={tc("breadcrumb.label")} className="mb-5">
            <ol className="flex items-center justify-center gap-1.5 text-base">
              <li>
                <Link to="/" className="text-white/70 hover:text-white font-outfit font-medium transition-colors">
                  {tc("breadcrumb.home")}
                </Link>
              </li>
              <li className="flex items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-white/40" strokeWidth={2} />
                <span className="text-emerald-400 font-outfit font-medium">{t("society.breadcrumb")}</span>
              </li>
            </ol>
          </nav>

          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/15 text-white border border-white/25 mb-5">
            {t("society.established")}
          </span>

          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-3xl md:text-4xl font-bold text-white leading-tight"
          >
            <Trans
              t={t}
              i18nKey="society.heroTitle"
              components={{ hl: <span className="text-emerald-400" /> }}
            />
          </motion.h1>

          <p className="mt-3 text-white/70 font-outfit text-sm italic">
            {t("society.tagline")}
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-3xl mx-auto px-4 md:px-8 mt-10 md:mt-12 pb-20">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="relative bg-white border border-gray-100 rounded-2xl shadow-lg overflow-hidden"
        >
          <div className="h-1" style={{ backgroundColor: "#84A98C" }} />

          <div className="p-6 md:p-10 space-y-10">
            {SECTIONS.map(({ id, icon: Icon }) => (
              <section key={id}>
                <h2 className="font-bold text-xl text-gray-900 mb-3 flex items-center gap-2">
                  <Icon className="h-5 w-5 text-emerald-600 flex-shrink-0" />
                  {t(`society.sections.${id}.heading`)}
                </h2>
                <div className="space-y-3">
                  {t(`society.sections.${id}.paragraphs`, { returnObjects: true }).map((p, i) => (
                    <p key={i} className="text-gray-700 font-outfit leading-relaxed">
                      {p}
                    </p>
                  ))}
                </div>
              </section>
            ))}

            {/* Looking Ahead — pull-quote style, matching the emerald
                accent callout pattern used elsewhere on the site */}
            <section>
              <h2 className="font-bold text-xl text-gray-900 mb-3 flex items-center gap-2">
                <Compass className="h-5 w-5 text-emerald-600 flex-shrink-0" />
                {t("society.lookingAhead.heading")}
              </h2>
              <div className="space-y-3 mb-5">
                <p className="text-gray-700 font-outfit leading-relaxed">
                  {t("society.lookingAhead.paragraphs.0")}
                </p>
                <p className="text-gray-700 font-outfit leading-relaxed">
                  {t("society.lookingAhead.paragraphs.1")}
                </p>
              </div>

              <div className="bg-emerald-50 border-l-4 border-emerald-500 rounded-r-xl px-5 py-4">
                <p className="text-emerald-900 font-outfit leading-relaxed italic">
                  {t("society.lookingAhead.quote")}
                </p>
                <p className="text-emerald-700 font-outfit text-sm mt-3">
                  {t("society.lookingAhead.closing")}
                </p>
              </div>
            </section>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default AboutSociety;