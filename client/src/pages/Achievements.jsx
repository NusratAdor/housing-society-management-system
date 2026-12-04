// client/src/pages/Achievements.jsx
//
// NEW — About Us subpage for society achievements/milestones/awards.
// Placed under About Us (not the homepage) because achievements are a
// permanent record of institutional credibility — unlike Notices or
// Events, they aren't time-sensitive content that needs to rotate or
// stay "fresh." They belong alongside Our Story, Vision & Mission, and
// the Committee pages: things that answer "who is this society and
// why should I trust it," not "what's happening right now."
//
// Same hero + breadcrumb structure as CommitteeSection.jsx /
// CommitteeMemberDetail.jsx for consistency across every About Us
// page. Dummy content below — replace with the society's real
// awards/milestones.

import React from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight, Award, Trophy, ShieldCheck, Users2, Leaf, BadgeCheck } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import usePageTitle from "../hooks/usePageTitle";

// Title/description: i18n/locales/<lng>/about.json → achievements.items.<id>.
// Dummy content (see header) — replace with the society's real awards.
const ACHIEVEMENTS = [
  { id: "bestManaged", year: "2023", icon: Trophy },
  { id: "member500", year: "2022", icon: Users2 },
  { id: "iso9001", year: "2021", icon: BadgeCheck },
  { id: "greenCommunity", year: "2020", icon: Leaf },
  { id: "zeroIncident", year: "2019", icon: ShieldCheck },
  { id: "financialTransparency", year: "2018", icon: Award },
];

const Achievements = () => {
  const { t } = useTranslation("about");
  const { t: tc } = useTranslation("common");
  usePageTitle(t("achievements.pageTitle"));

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
                <span className="text-emerald-400 font-outfit font-medium">{t("achievements.breadcrumb")}</span>
              </li>
            </ol>
          </nav>

          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-3xl md:text-4xl font-bold text-white leading-tight"
          >
            <Trans
              t={t}
              i18nKey="achievements.heroTitle"
              components={{ hl: <span className="text-emerald-400" /> }}
            />
          </motion.h1>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto px-4 md:px-8 mt-10 md:mt-12 pb-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {ACHIEVEMENTS.map((item, i) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.06, duration: 0.4 }}
                className="relative bg-white border border-gray-100 rounded-xl shadow-sm hover:shadow-md
                          transition-shadow duration-300 p-6"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="w-11 h-11 rounded-full bg-emerald-50 flex items-center justify-center">
                    <Icon className="h-5 w-5 text-emerald-600" strokeWidth={2} />
                  </div>
                  <span className="text-xs font-semibold text-gray-400 tracking-wide">{item.year}</span>
                </div>
                <h3 className="font-bold text-gray-900 mb-2">{t(`achievements.items.${item.id}.title`)}</h3>
                <p className="text-gray-500 text-sm font-outfit leading-relaxed">{t(`achievements.items.${item.id}.description`)}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Achievements;