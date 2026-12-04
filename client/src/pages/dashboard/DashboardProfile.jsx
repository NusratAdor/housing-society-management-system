// client/src/pages/dashboard/DashboardProfile.jsx
import React from "react";
import { useTranslation } from "react-i18next";
import ProfileSection from "../../components/member/ProfileSection";
import MemberDocumentsSection from "../../components/member/MemberDocumentsSection";
import DashboardPageContainer from "../../components/member/DashboardPageContainer";
import usePageTitle from "../../hooks/usePageTitle";

export default function DashboardProfile() {
  const { t } = useTranslation("dashboard");
  usePageTitle(t("tabs.profile"));

  return (
    <DashboardPageContainer>
      <div className="space-y-6">
        <ProfileSection onActionComplete={() => {}} />
        {/* Optional documents: own card + state, outside the profile form */}
        <MemberDocumentsSection />
      </div>
    </DashboardPageContainer>
  );
}