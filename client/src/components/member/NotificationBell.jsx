// client/src/components/member/NotificationBell.jsx
//
// CHANGE (this pass): read state comes from the server (n.isRead) instead of a
// per-session "seen" set that reset on reload. Items are marked read on click
// or with "Mark all as read". Layout: message, date, "New" pill, action link.
// Props, panel positioning and outside-click behavior are unchanged.
//
// Adjust ACTION_LINKS to your real routes.

import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppContext } from "../../context/AppContext";
import { formatDate, getDhakaDateInputValue } from "../../utils/formatDate";

// Label = common:notifications.actions.<type>
const ACTION_LINKS = {
  Payment: { to: "/dashboard/payment" },
  Notice: { to: "/notices" },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const SMALL_SCREEN = 640; // Tailwind "sm

const relativeDay = (value, t) => {
  const day = getDhakaDateInputValue(new Date(value));
  if (day === getDhakaDateInputValue()) return t("notifications.today");
  if (day === getDhakaDateInputValue(new Date(Date.now() - DAY_MS)))
    return t("notifications.yesterday");
  return formatDate(value);
};

const NotificationBell = ({
  notifications = [],
  onOpenChange,
  iconClassName = "text-gray-600",
  hoverBgClassName = "hover:bg-gray-100",
  useFixedPanel = false,
  onMarkedRead,
}) => {
  const { axios, getToken } = useAppContext();
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  // Ids marked read in this session, shown immediately; the server is the
  // source of truth on the next fetch.
  const [readNow, setReadNow] = useState(() => new Set());
  // Fixed-position panel coordinates. Phones (< 640 px) always get a panel
  // centred with equal 12 px margins; wider screens align it under the bell.
  const [panelPos, setPanelPos] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  const isUnread = useCallback(
    (n) => n.isRead !== true && !readNow.has(n._id),
    [readNow],
  );

  const unreadCount = useMemo(
    () => notifications.filter(isUnread).length,
    [notifications, isUnread],
  );

  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target) &&
        btnRef.current &&
        !btnRef.current.contains(e.target)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const markRead = useCallback(
    async (ids, url) => {
      setReadNow((prev) => new Set([...prev, ...ids]));
      try {
        const token = await getToken();
        await axios.patch(url, null, {
          headers: { Authorization: `Bearer ${token}` },
        });
        
        onMarkedRead?.();
      } catch {
        // Roll back so the item stays unread and the member can try again.
        setReadNow((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
      }
    },
    [axios, getToken, onMarkedRead],
  );

  const handleItemClick = (n) => {
    if (isUnread(n)) markRead([n._id], `/api/notifications/me/${n._id}/read`);
  };

  const handleMarkAll = () => {
    markRead(
      notifications.filter(isUnread).map((n) => n._id),
      "/api/notifications/me/read-all",
    );
  };

  // Why: anchoring a 320–384 px panel to the bell's right edge pushed it off
  // the LEFT side of phones (the bell is not the last icon in the bar).
  const computePanelPos = useCallback(() => {
    if (!btnRef.current) return null;
    const rect = btnRef.current.getBoundingClientRect();
    const top = Math.round(rect.bottom + 8);
    if (window.innerWidth < SMALL_SCREEN) return { top, left: 12, right: 12 };
    if (!useFixedPanel) return null; // desktop, in-flow dropdown
    return { top, right: Math.max(Math.round(window.innerWidth - rect.right) - 8, 12) };
  }, [useFixedPanel]);

  // Keep it in place on rotate / resize while open.
  useEffect(() => {
    if (!open) return undefined;
    const onResize = () => setPanelPos(computePanelPos());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, computePanelPos]);

  const handleToggle = () => {
    const next = !open;
    if (next) setPanelPos(computePanelPos());
    setOpen(next);
    onOpenChange?.(next);
  };

  const panelStyle = panelPos ? { position: "fixed", ...panelPos } : {};

  const panelBaseClass = panelPos
    ? panelPos.left !== undefined
      ? "" // phone: width comes from left/right margins
      : "w-[28rem] max-w-[calc(100vw-24px)]"
    : "absolute right-0 mt-2 w-80 sm:w-96";

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={handleToggle}
        aria-label={
          unreadCount > 0
            ? t("notifications.buttonLabelUnread", { count: unreadCount })
            : t("notifications.buttonLabel")
        }
        className={`relative p-2 rounded-full ${hoverBgClassName}
          transition-colors focus:outline-none`}
      >
        <Bell className={`h-5 w-5 ${iconClassName}`} />
        {unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 flex items-center
            justify-center min-w-[18px] h-[18px] px-1 rounded-full
            bg-red-500 text-white text-[10px] font-bold leading-none"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            style={panelStyle}
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className={`${panelBaseClass} max-h-[min(28rem,calc(100dvh-5rem))] bg-white border
              border-gray-200 rounded-lg shadow-xl overflow-hidden z-50
              flex flex-col`}
          >
            <div
              className="flex items-center justify-between px-4 py-3
              border-b border-gray-100 flex-shrink-0"
            >
              <p className="text-sm font-semibold text-gray-800">
                {t("notifications.title")}
              </p>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAll}
                    className="text-xs font-medium text-gray-500 hover:text-gray-800
                      transition-colors"
                  >
                    {t("notifications.markAllRead")}
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  aria-label={t("notifications.close")}
                  className="text-gray-400 hover:text-gray-600 transition-colors
                    p-1 rounded-full hover:bg-gray-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto flex-1">
              {notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                  <Bell className="h-8 w-8 text-gray-200 mb-3" />
                  <p className="text-sm text-gray-400">{t("notifications.emptyTitle")}</p>
                  <p className="text-xs text-gray-300 mt-1">
                    {t("notifications.emptyText")}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {notifications.map((n) => {
                    const unread = isUnread(n);
                    const action = ACTION_LINKS[n.type];

                    return (
                      <li
                        key={n._id}
                        onClick={() => handleItemClick(n)}
                        className="px-4 py-3.5 hover:bg-gray-50 transition-colors cursor-default"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p
                            className={`text-sm leading-relaxed ${
                              unread ? "text-gray-800" : "text-gray-500"
                            }`}
                          >
                            {n.content}
                          </p>
                          {unread && (
                            <span
                              className="flex-shrink-0 px-2 py-0.5 rounded-full
                              bg-emerald-50 text-emerald-700 text-[10px] font-semibold"
                            >
                              {t("notifications.new")}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between mt-2">
                          <span className="text-[11px] text-gray-400">
                            {relativeDay(n.createdAt, t)}
                          </span>
                          {action && (
                            <Link
                              to={action.to}
                              onClick={() => setOpen(false)}
                              className="text-xs font-semibold text-gray-600
                                hover:text-gray-900 hover:underline"
                            >
                              {t(`notifications.actions.${n.type}`)}
                            </Link>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default NotificationBell;
