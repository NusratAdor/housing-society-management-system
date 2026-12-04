// client/src/components/RouteFallback.jsx
// Small in-page spinner shown while a lazy page chunk loads (FE-FIX-005).
// Used inside the shells so the sidebar/top bar stay on screen.

import { useTranslation } from "react-i18next";

export default function RouteFallback() {
  const { t } = useTranslation("common");
  return (
    <div className="flex justify-center py-20" role="status" aria-label={t("a11y.loading")}>
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />
    </div>
  );
}
