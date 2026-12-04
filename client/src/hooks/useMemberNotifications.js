// client/src/hooks/useMemberNotifications.js
//
// FE-FIX-017: one implementation of the member notification poll, used by
// the public Navbar and the dashboard TopBar (they had two copies that
// had already drifted apart).
//   - Depends on the Clerk user ID (a string), not the Clerk `user`
//     object: Clerk can hand out a new object for the same user, which
//     re-created the callback and restarted the poll with an extra request.
//   - Polls every 60 s only while the tab is visible, and refreshes once
//     when the member comes back to the tab.

import { useCallback, useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";

const POLL_MS = 60_000;

export default function useMemberNotifications() {
  const { user, memberProfile, axios, getToken } = useAppContext();
  const userId = user?.id;
  const isActiveMember = memberProfile?.status === "active";
  const [notifications, setNotifications] = useState([]);

  const refresh = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get("/api/notifications/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        setNotifications(data.notifications ?? data.payments ?? []);
      }
    } catch {
      /* silent: the bell keeps the last list */
    }
  }, [axios, getToken]);

  useEffect(() => {
    if (!userId || !isActiveMember) {
      setNotifications([]);
      return;
    }

    refresh();

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, isActiveMember, refresh]);

  return { notifications, refresh };
}
