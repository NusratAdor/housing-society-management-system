// client/src/utils/safeLink.js
//
// Staff-typed links (announcements) may only be an in-site path
// ("/notices", not "//other-site") or an http(s)/mailto/tel URL.
// Used by AnnouncementBar (what is rendered as a link) and
// ManageAnnouncement (what may be saved), so both follow one rule.

export const isAllowedLink = (value) => {
  const link = typeof value === "string" ? value.trim() : "";
  if (!link) return false;
  const isInternal = link.startsWith("/") && !link.startsWith("//");
  return isInternal || /^(https?:|mailto:|tel:)/i.test(link);
};
