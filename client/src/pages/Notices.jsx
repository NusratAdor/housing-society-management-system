// client/src/pages/Notices.jsx
//
// REDESIGNED — hero banner + floating search/filter bar.
//
//   - Hero section: your existing site hero image as background, dark
//     gradient overlay for text legibility (same approach as Hero.jsx's
//     brightness(55%) treatment, done here via a gradient instead so
//     the image stays sharp while text stays readable).
//   - Breadcrumb: a light/white-text variant built INLINE for this page
//     only. The shared Breadcrumb.jsx component is styled for white
//     backgrounds (blue links) and is used correctly elsewhere
//     (NoticeDetail.jsx) — changing it globally would break that page,
//     so this page gets its own light variant instead.
//   - Heading: bold Outfit "Community Notices" with emerald highlight,
//     matching NoticesPreview.jsx's heading style — instead of the old
//     font-playfair serif heading. No pill/badge here — kept minimal
//     per feedback, all content horizontally centered in the hero.
//   - Hero height reduced (260px/300px vs original 360px/420px) so the
//     image/content area doesn't dominate the page.
//   - Active breadcrumb crumb (current page) shown in emerald, distinct
//     from the white/70 "Home" link, so it clearly reads as "you are
//     here" rather than another clickable link.
//   - Search + date range: fully functional client-side filtering by
//     title/summary text and notice date range, in a floating white
//     card that overlaps the bottom edge of the hero (common modern
//     pattern — content concept only, not a copy of any reference
//     design's visual style).
//
// List: "Recent" (last 90 days) + "Archive" (older notices by year, 20 per
// page). Archiving is display-only: notices are never moved or deleted.
// Search and the date range now run on the server over ALL notices.

import React, { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  ArrowRight, ArrowLeft, Archive, ChevronRight, Search, Calendar,
} from "lucide-react";
import { useAppContext } from "../context/AppContext";
import usePageTitle from "../hooks/usePageTitle";
import { useTranslation } from "react-i18next";

const rowVariant = {
  hidden: { opacity: 0, x: -12 },
  visible: (i) => ({
    opacity: 1,
    x: 0,
    transition: { delay: i * 0.06, duration: 0.4, ease: "easeOut" },
  }),
};

// Formats a native <input type="date"> value ("YYYY-MM-DD") into clean
// display text ("11 Jul 2026") — used to replace the browser's raw
// mm/dd/yyyy rendering with something that actually looks intentional.
const formatDisplayDate = (isoDateStr) => {
  if (!isoDateStr) return "";
  const d = new Date(`${isoDateStr}T00:00:00`);
  return d.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });
};

// One notice row (date chip · title · summary). `compact` = archive rows.
const NoticeList = ({ notices, onOpen, empty, compact = false }) => (
  <div className="border-t border-b border-gray-100 divide-y divide-gray-100">
    {notices.map((notice, i) => {
      const d = new Date(notice.date || notice.createdAt);
      const day = d.getDate();
      const month = d.toLocaleDateString(undefined, { month: "short" }).toUpperCase();
      return (
        <motion.button
          key={notice._id}
          type="button"
          custom={i}
          initial="hidden"
          animate="visible"
          variants={rowVariant}
          onClick={() => onOpen(notice._id)}
          className={`w-full flex items-center gap-4 sm:gap-5 ${compact ? "py-4" : "py-6"} px-3 -mx-3
                     text-left rounded-lg group hover:bg-gray-50 transition-colors duration-200`}
        >
          <div className="flex-shrink-0 w-12 sm:w-14 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600">
              {month}
            </p>
            <p className={`${compact ? "text-2xl" : "text-3xl"} font-semibold text-gray-800 leading-tight`}>
              {day}
            </p>
          </div>
          <div className="flex-shrink-0 w-px h-12 bg-gray-200" />
          <div className="flex-1 min-w-0">
            <h3 className={`text-gray-900 font-bold ${compact ? "text-base" : "text-lg"}
                           truncate group-hover:text-emerald-600 transition-colors duration-200`}>
              {notice.title}
            </h3>
            <p className="text-gray-500 text-sm sm:text-base truncate mt-1">{notice.summary}</p>
          </div>
          <ArrowRight size={20} strokeWidth={2}
            className="flex-shrink-0 text-gray-300 group-hover:text-emerald-500
                       group-hover:translate-x-1 transition-all duration-200" />
        </motion.button>
      );
    })}
    {notices.length === 0 && (
      <p className="text-gray-400 font-outfit py-10 text-center">{empty}</p>
    )}
  </div>
);

const Pager = ({ page, totalPages, onChange, t }) =>
  totalPages <= 1 ? null : (
    <div className="flex items-center justify-between gap-3 mt-4 text-sm">
      <button type="button" onClick={() => onChange(page - 1)} disabled={page <= 1}
        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-200
                   text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed">
        <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" /> {t("board.previous")}
      </button>
      <span className="text-gray-500">{t("board.page", { page, total: totalPages })}</span>
      <button type="button" onClick={() => onChange(page + 1)} disabled={page >= totalPages}
        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-200
                   text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed">
        {t("board.next")} <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );

const Notices = () => {
  const { axios, navigate } = useAppContext();
  const { t } = useTranslation("notices");
  const { t: tc } = useTranslation("common");
  usePageTitle(t("title"));

  // Recent (last 90 days) + archive (older, by year): see noticeController.
  // A search or date filter switches to server-side search over ALL notices.
  const [recent, setRecent] = useState([]);
  const [recentDays, setRecentDays] = useState(90);
  const [archive, setArchive] = useState({ years: [], year: null, notices: [], page: 1, totalPages: 1 });
  const [archiveYear, setArchiveYear] = useState(null);
  const [archivePage, setArchivePage] = useState(1);
  const [results, setResults] = useState({ notices: [], page: 1, totalPages: 1, total: 0 });
  const [searchPage, setSearchPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // ── Search / date-range filter state ────────────────────────────────────
  const [search,   setSearch]   = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate,   setToDate]   = useState("");

  // Refs to the actual native date inputs — used to open the picker
  // programmatically via showPicker(), rather than relying on a click
  // "passing through" an invisible overlay input (unreliable across
  // browsers). This is the officially supported way to trigger a
  // native date picker from a custom-styled trigger element.
  const fromDateRef = useRef(null);
  const toDateRef   = useRef(null);

  const openDatePicker = (ref) => {
    if (ref.current?.showPicker) {
      try {
        ref.current.showPicker();
        return;
      } catch {
        // showPicker can throw if called outside a user gesture in
        // some browsers — fall through to focus() below.
      }
    }
    // Fallback for browsers without showPicker support (older Firefox/
    // Safari): focus the field so at least keyboard date entry works.
    ref.current?.focus();
  };

  const hasActiveFilters = Boolean(search.trim() || fromDate || toDate);

  // Recent list: once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get("/api/notices", { params: { scope: "recent" } });
        if (!cancelled && data.success) {
          setRecent(data.notices);
          setRecentDays(data.recentDays ?? 90);
        }
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [axios]);

  // Archive: per year and page.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get("/api/notices", {
          params: { scope: "archive", year: archiveYear ?? undefined, page: archivePage },
        });
        if (!cancelled && data.success) setArchive(data);
      } catch {
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => { cancelled = true; };
  }, [axios, archiveYear, archivePage]);

  // Search: server-side, debounced, over every notice (recent + archive).
  useEffect(() => {
    if (!hasActiveFilters) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.get("/api/notices", {
          params: {
            scope: "search",
            q: search.trim() || undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
            page: searchPage,
          },
        });
        if (!cancelled && data.success) setResults(data);
      } catch {
        if (!cancelled) setLoadError(true);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [axios, hasActiveFilters, search, fromDate, toDate, searchPage]);

  // A new search starts at page 1.
  useEffect(() => { setSearchPage(1); }, [search, fromDate, toDate]);

  const openNotice = (id) => navigate(`/notices/${id}`);

  const clearFilters = () => {
    setSearch("");
    setFromDate("");
    setToDate("");
  };

  return (
    <div className="w-full bg-white min-h-screen">

      {/* ── Hero banner ─────────────────────────────────────────────────── */}
      <div className="relative w-full h-[260px] md:h-[300px] overflow-hidden">
        <div
          className="absolute inset-0 bg-[url('/src/assets/heroImage6.webp')]
                     bg-cover bg-center"
        />
        <div className="absolute inset-0 bg-gradient-to-b
                        from-black/75 via-black/55 to-black/75" />

        <div className="relative z-10 max-w-5xl mx-auto px-4 md:px-8
                        h-full flex flex-col items-center justify-center
                        text-center">

          {/* Light breadcrumb — inline variant, this page only.
              Active crumb (current page) shown in emerald so it reads
              clearly as "you are here", matching the emerald highlight
              used in the heading below.                                 */}
          <nav aria-label={tc("breadcrumb.label")} className="mb-4">
            <ol className="flex items-center justify-center gap-1.5 text-base">
              <li>
                <Link
                  to="/"
                  className="text-white/70 hover:text-white
                             font-outfit font-medium transition-colors"
                >
                  {tc("breadcrumb.home")}
                </Link>
              </li>
              <li className="flex items-center gap-1.5">
                <ChevronRight className="h-4 w-4 text-white/40" strokeWidth={2} />
                <span className="text-emerald-400 font-outfit font-semibold">
                  {t("title")}
                </span>
              </li>
            </ol>
          </nav>

          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="text-4xl md:text-5xl font-bold text-white mb-3"
          >
            {tc("community")} <span className="text-emerald-400">{t("title")}</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-white/70 text-sm md:text-base max-w-lg mx-auto"
          >
            {t("heroSubtitle")}
          </motion.p>
        </div>
      </div>

      {/* ── Floating search / filter bar — overlaps hero bottom edge ────── */}
      <div className="max-w-5xl mx-auto px-4 md:px-8 -mt-8 relative z-20">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100
                        p-3 flex flex-col md:flex-row md:items-center gap-3">

          {/* Search */}
          <div className="flex-1 relative">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2
                        h-4 w-4 text-gray-400"
              strokeWidth={2}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="w-full pl-10 pr-4 py-2.5 text-sm
                        border border-gray-200 rounded-xl bg-gray-50
                        outline-none focus:ring-2 focus:ring-emerald-500/20
                        focus:border-emerald-500 focus:bg-white
                        transition-colors"
            />
          </div>

          {/* Date range — a single bordered control housing both dates.
              Each box has an onClick that calls the native input's
              showPicker() via ref, rather than stretching an invisible
              input over the box to "catch" the click — that overlay
              approach is unreliable across browsers (that's what was
              failing). The real <input type="date"> still holds the
              actual value and fires onChange normally when a date is
              picked; it's just visually hidden (opacity-0, and
              pointer-events-none so it never intercepts clicks itself)
              rather than being the click target.                      */}
          <div className="flex items-center border border-gray-200
                          rounded-xl bg-gray-50 divide-x divide-gray-200
                          overflow-hidden">
            {/* Start date */}
            <div
              onClick={() => openDatePicker(fromDateRef)}
              className="relative flex items-center gap-2 px-3.5 py-2.5
                        w-[150px] cursor-pointer select-none"
            >
              <Calendar className="h-4 w-4 text-gray-400 flex-shrink-0" strokeWidth={2} />
              <span className={`text-sm truncate ${fromDate ? "text-gray-700" : "text-gray-400"}`}>
                {fromDate ? formatDisplayDate(fromDate) : t("filter.startDate")}
              </span>
              <input
                ref={fromDateRef}
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label={t("filter.startDate")}
                tabIndex={-1}
                className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
              />
            </div>

            {/* End date */}
            <div
              onClick={() => openDatePicker(toDateRef)}
              className="relative flex items-center gap-2 px-3.5 py-2.5
                        w-[150px] cursor-pointer select-none"
            >
              <Calendar className="h-4 w-4 text-gray-400 flex-shrink-0" strokeWidth={2} />
              <span className={`text-sm truncate ${toDate ? "text-gray-700" : "text-gray-400"}`}>
                {toDate ? formatDisplayDate(toDate) : t("filter.endDate")}
              </span>
              <input
                ref={toDateRef}
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label={t("filter.endDate")}
                tabIndex={-1}
                className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
              />
            </div>
          </div>

          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="text-sm font-medium text-gray-500 hover:text-emerald-600
                        px-3 py-2.5 rounded-xl hover:bg-gray-50
                        transition-colors whitespace-nowrap"
            >
              {t("filter.clear")}
            </button>
          )}
        </div>
      </div>

      {/* ── Notice list ───────────────────────────────────────────────────── */}
      <div className="max-w-5xl mx-auto px-4 md:px-8 pt-10 pb-20">

        {loading ? (
          <div className="flex justify-center items-center h-[40vh]">
            <div className="animate-spin h-8 w-8 border-2 border-gray-200
                            border-t-emerald-500 rounded-full" />
          </div>
        ) : loadError && recent.length === 0 && archive.notices.length === 0 ? (
          <p className="text-gray-500 py-14 text-center">{t("board.loadFailed")}</p>
        ) : hasActiveFilters ? (
          <section aria-label={t("searchPlaceholder")}>
            <p className="text-sm text-gray-400 font-outfit mb-4">
              {t("board.results", { count: results.total })}
            </p>
            <NoticeList notices={results.notices} onOpen={openNotice}
              empty={t("board.noResults")} />
            <Pager page={results.page} totalPages={results.totalPages}
              onChange={setSearchPage} t={t} />
          </section>
        ) : (
          <>
            {/* ── Recent ── */}
            <section aria-labelledby="recent-notices">
              <div className="mb-3">
                <h2 id="recent-notices" className="text-xl font-bold text-gray-900">
                  {t("board.recentTitle")}
                </h2>
                <p className="text-sm text-gray-500">
                  {t("board.recentHint", { days: recentDays })}
                </p>
              </div>
              <NoticeList notices={recent} onOpen={openNotice}
                empty={t("board.recentEmpty", { days: recentDays })} />
            </section>

            {/* ── Archive: older notices, by year ── */}
            <section aria-labelledby="archive-notices" className="mt-12">
              <div className="mb-3 flex items-center gap-2">
                <Archive className="h-5 w-5 text-gray-400" strokeWidth={2} aria-hidden="true" />
                <div>
                  <h2 id="archive-notices" className="text-xl font-bold text-gray-900">
                    {t("board.archiveTitle")}
                  </h2>
                  <p className="text-sm text-gray-500">{t("board.archiveHint")}</p>
                </div>
              </div>

              {archive.years.length === 0 ? (
                <p className="text-gray-400 font-outfit py-8 text-center">
                  {t("board.archiveEmpty")}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 mb-4" role="tablist">
                    {archive.years.map(({ year, count }) => {
                      const active = year === archive.year;
                      return (
                        <button
                          key={year}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => { setArchiveYear(year); setArchivePage(1); }}
                          className={`px-3 py-1.5 rounded-lg text-sm font-medium border
                            transition-colors ${active
                              ? "bg-emerald-50 border-emerald-500 text-emerald-700"
                              : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                        >
                          {year} <span className="text-xs opacity-70">({count})</span>
                        </button>
                      );
                    })}
                  </div>
                  <NoticeList notices={archive.notices} onOpen={openNotice}
                    empty={t("board.archiveEmpty")} compact />
                  <Pager page={archive.page} totalPages={archive.totalPages}
                    onChange={setArchivePage} t={t} />
                </>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
};

export default Notices;