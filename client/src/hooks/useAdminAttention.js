// client/src/hooks/useAdminAttention.js
//
// Counts of work waiting for the signed-in admin (or Content Manager):
// payments to check, admin access requests, member questions and service
// requests. Used for the sidebar badges and the dashboard "Needs your
// attention" list.
//
// The counts come from the records themselves, so they drop to zero only
// when the work is done (nothing to "mark as read"). They refresh:
//   - when the admin opens another page,
//   - right after any change the admin makes (approve, answer, mark done…),
//   - every 60 seconds while the tab is visible.

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAppContext } from "../context/AppContext";

const POLL_MS = 60_000;

// Sidebar path -> how many items wait on that page.
export const attentionByPath = (counts) => {
  if (!counts) return {};
  return {
    "/admin/payments":
      (counts.gatewayPayments || 0) + (counts.offlinePayments || 0) + (counts.latePayments || 0),
    "/admin/manage-members": counts.adminRequests || 0,
    "/admin/manage-faqs": counts.questions || 0,
    "/admin/service-requests": counts.serviceRequests || 0,
  };
};

const useAdminAttention = () => {
  const { axios, getToken, isContentManager } = useAppContext();
  const { pathname } = useLocation();
  const [counts, setCounts] = useState(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const token = await getToken();
      const headers = { Authorization: `Bearer ${token}` };

      if (isContentManager) {
        // A Content Manager only handles questions (same list the FAQ page uses).
        const { data } = await axios.get("/api/faqs/pending", { headers });
        if (data.success) setCounts({ questions: data.pending?.length || 0 });
      } else {
        const { data } = await axios.get("/api/admin/attention", { headers });
        if (data.success) setCounts(data);
      }
    } catch {
      // Badges are a convenience: keep the last counts if this fails.
    } finally {
      busy.current = false;
    }
  }, [axios, getToken, isContentManager]);

  // Opening a page.
  useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  // Every minute while the tab is visible, and when the admin comes back to it.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  // Right after the admin changes something (any successful POST/PUT/PATCH/
  // DELETE), so a badge does not stay up for a minute after the work is done.
  useEffect(() => {
    let timer;
    const id = axios.interceptors.response.use((response) => {
      const method = response.config?.method?.toLowerCase();
      if (method && method !== "get") {
        clearTimeout(timer);
        timer = setTimeout(refresh, 300);
      }
      return response;
    });
    return () => {
      clearTimeout(timer);
      axios.interceptors.response.eject(id);
    };
  }, [axios, refresh]);

  return { counts, refresh };
};

export default useAdminAttention;
