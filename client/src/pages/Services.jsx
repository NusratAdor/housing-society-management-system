import React from "react";
import { BedDouble, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import usePageTitle from "../hooks/usePageTitle";
import { GUEST_HOUSE_RATE } from "../utils/serviceInfo";
import { ServiceHero, ServiceCard } from "../components/services/ServiceParts";

const Services = () => {
  const { t } = useTranslation("services");
  const { t: tc } = useTranslation("common");
  usePageTitle(t("overview.pageTitle"));

  return (
    <div className="w-full bg-white min-h-screen">
      <ServiceHero
        crumbs={[{ label: tc("breadcrumb.home"), to: "/" }, { label: t("breadcrumb.services") }]}
        title={t("overview.title")}
        highlight={t("overview.highlight")}
        subtitle={t("overview.subtitle")}
      />

      <div className="max-w-4xl mx-auto px-4 md:px-8 mt-10 md:mt-12 pb-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <ServiceCard
            index={0}
            to="/our-services/guest-house"
            icon={BedDouble}
            title={t("overview.guestHouse.title")}
            description={t("overview.guestHouse.description")}
            detail={t("overview.guestHouse.detail")}
            action={t("overview.guestHouse.action")}
          />
          <ServiceCard
            index={1}
            to="/our-services/utility-services"
            icon={Wrench}
            title={t("overview.utility.title")}
            description={t("overview.utility.description")}
            action={t("overview.utility.action")}
          />
        </div>
      </div>
    </div>
  );
};

export default Services;
