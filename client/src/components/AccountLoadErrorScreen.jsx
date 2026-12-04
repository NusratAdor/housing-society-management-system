// client/src/components/AccountLoadErrorScreen.jsx
// FE-FIX-002: shown when /me failed (not 404). Retrying only re-reads the
// profile, so it is always safe. Used by ProtectedRoute and CreateProfile.

import { useTranslation } from "react-i18next";

export default function AccountLoadErrorScreen({ onRetry }) {
  const { t } = useTranslation("common");
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full text-center bg-white border border-gray-200 rounded-xl p-8 shadow-sm">
        <h2 className="font-playfair text-lg font-semibold text-gray-800 mb-2">
          {t("accountLoadError.title")}
        </h2>
        <p className="text-sm text-gray-500 mb-6">
          {t("accountLoadError.message")}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
        >
          {t("actions.tryAgain")}
        </button>
      </div>
    </div>
  );
}
