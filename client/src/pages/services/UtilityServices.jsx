import React from "react";
import { Droplets, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import usePageTitle from "../../hooks/usePageTitle";
import { UTILITY_SERVICES } from "../../utils/serviceInfo";
import { ServiceHero, ServiceCard } from "../../components/services/ServiceParts";

const ICONS = { water: Droplets, electrical: Zap };

const UtilityServices = () => {
  const { t } = useTranslation("services");
  const { t: tc } = useTranslation("common");
  usePageTitle(t("utility.pageTitle"));

  return (
    <div className="w-full bg-white min-h-screen">
      <ServiceHero
        crumbs={[
          { label: tc("breadcrumb.home"), to: "/" },
          { label: t("breadcrumb.services"), to: "/our-services" },
          { label: t("breadcrumb.utilityServices") },
        ]}
        title={t("utility.title")}
        highlight={t("utility.highlight")}
        subtitle={t("utility.subtitle")}
      />

      <div className="max-w-4xl mx-auto px-4 md:px-8 mt-10 md:mt-12 pb-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {Object.keys(UTILITY_SERVICES).map((type, i) => (
            <ServiceCard
              key={type}
              index={i}
              to={`/our-services/utility-services/${type}`}
              icon={ICONS[type]}
              title={t(`utility.${type}.cardTitle`)}
              description={t(`utility.${type}.description`)}
              action={t(`utility.${type}.action`)}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default UtilityServices;