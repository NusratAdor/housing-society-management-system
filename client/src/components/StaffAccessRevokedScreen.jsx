// client/src/components/StaffAccessRevokedScreen.jsx
//
// Shown to a signed-in user whose staff access was revoked. They are not a
// member, so they must not be sent to the member registration form.

import React from "react";
import { useClerk } from "@clerk/clerk-react";
import { useTranslation } from "react-i18next";

const StaffAccessRevokedScreen = () => {
  const { signOut } = useClerk();
  const { t } = useTranslation("common");

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md text-center bg-white border border-gray-200 rounded-xl p-8 shadow-sm">
        <h2 className="font-playfair text-lg font-semibold text-gray-800 mb-2">
          {t("staffRevoked.title")}
        </h2>
        <p className="text-sm text-gray-500">
          {t("staffRevoked.message")}
        </p>
        <button
          type="button"
          onClick={() => signOut({ redirectUrl: "/" })}
          className="mt-6 rounded-lg bg-gray-800 px-5 py-2 text-sm font-medium text-white hover:bg-gray-900"
        >
          {t("actions.signOut")}
        </button>
      </div>
    </div>
  );
};

export default StaffAccessRevokedScreen;