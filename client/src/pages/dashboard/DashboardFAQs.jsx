// client/src/pages/dashboard/DashboardFAQs.jsx
import React from "react";
import { useTranslation } from "react-i18next";
import FAQSection from "../../components/member/FAQSection";
import DashboardPageContainer from "../../components/member/DashboardPageContainer";
import DashboardPageHeader from "../../components/member/DashboardPageHeader";
import usePageTitle from "../../hooks/usePageTitle";

export default function DashboardFAQs() {
  const { t } = useTranslation("dashboard");
  usePageTitle(t("tabs.faqs"));

  return (
    <DashboardPageContainer>
      <DashboardPageHeader title={t("tabs.faqs")} description={t("pageDescriptions.faqs")} />
      <FAQSection />
    </DashboardPageContainer>
  );
}